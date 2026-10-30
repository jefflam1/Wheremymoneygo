import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { buildProductMatcher, normalizeProductName } from "./productMatching";
import { getBaseCurrency } from "./currency";

export const createReceipt = mutation({
  args: {
    userId: v.id("users"),
    storeName: v.string(),
    storeAddress: v.optional(v.string()),
    date: v.number(),
    subtotal: v.optional(v.number()),
    discount: v.optional(v.number()),
    tax: v.optional(v.number()),
    paidByFriends: v.optional(v.number()),
    total: v.number(),
    imageId: v.optional(v.id("_storage")),
    fileMimeType: v.optional(v.string()),
    paymentMethod: v.optional(v.string()),
    currency: v.optional(v.string()),
    isManualEntry: v.boolean(),
    items: v.array(
      v.object({
        productName: v.string(),
        price: v.number(),
        quantity: v.number(),
        category: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { items, ...receiptData } = args;

    // Create the receipt
    const receiptId = await ctx.db.insert("receipts", {
      ...receiptData,
      createdAt: Date.now(),
    });

    // Create receipt items and track prices
    const matcher = await buildProductMatcher(ctx, args.userId);
    for (const item of items) {
      const productId = await matcher.findOrCreate(
        item.productName,
        item.category
      );

      // Create receipt item
      const receiptItemId = await ctx.db.insert("receiptItems", {
        receiptId,
        userId: args.userId,
        productName: item.productName,
        normalizedName: normalizeProductName(item.productName),
        price: item.price,
        quantity: item.quantity,
        category: item.category,
        productId,
      });

      // Create price history entry
      await ctx.db.insert("priceHistory", {
        productId,
        receiptId,
        receiptItemId,
        storeName: args.storeName,
        price: item.price,
        date: args.date,
        currency: args.currency,
        userId: args.userId,
      });
    }

    return receiptId;
  },
});

export const getReceipts = query({
  args: {
    userId: v.id("users"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 50;
    const receipts = await ctx.db
      .query("receipts")
      .withIndex("by_user_date", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(limit);

    // Get items count for each receipt
    const receiptsWithCounts = await Promise.all(
      receipts.map(async (receipt) => {
        const items = await ctx.db
          .query("receiptItems")
          .withIndex("by_receipt", (q) => q.eq("receiptId", receipt._id))
          .collect();
        return {
          ...receipt,
          itemCount: items.length,
        };
      })
    );

    return receiptsWithCounts;
  },
});

export const getReceiptsWithItems = query({
  args: {
    userId: v.id("users"),
    limit: v.optional(v.number()),
    startDate: v.optional(v.number()),
    endDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const limit = args.limit ?? 200;
    let receipts = await ctx.db
      .query("receipts")
      .withIndex("by_user_date", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(limit);

    if (args.startDate !== undefined && args.endDate !== undefined) {
      receipts = receipts.filter(
        (r) => r.date >= args.startDate! && r.date < args.endDate!
      );
    }

    return await Promise.all(
      receipts.map(async (receipt) => {
        const items = await ctx.db
          .query("receiptItems")
          .withIndex("by_receipt", (q) => q.eq("receiptId", receipt._id))
          .collect();
        return { ...receipt, items };
      })
    );
  },
});

export const getReceiptById = query({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt) return null;

    const items = await ctx.db
      .query("receiptItems")
      .withIndex("by_receipt", (q) => q.eq("receiptId", args.receiptId))
      .collect();

    // Get image URL if exists
    let imageUrl = null;
    if (receipt.imageId) {
      imageUrl = await ctx.storage.getUrl(receipt.imageId);
    }

    return {
      ...receipt,
      imageUrl,
      fileMimeType: receipt.fileMimeType ?? null,
      items,
    };
  },
});

export const updateReceipt = mutation({
  args: {
    receiptId: v.id("receipts"),
    userId: v.id("users"),
    storeName: v.string(),
    storeAddress: v.optional(v.string()),
    date: v.number(),
    subtotal: v.optional(v.number()),
    discount: v.optional(v.number()),
    tax: v.optional(v.number()),
    paidByFriends: v.optional(v.number()),
    total: v.number(),
    paymentMethod: v.optional(v.string()),
    currency: v.optional(v.string()),
    items: v.array(
      v.object({
        productName: v.string(),
        price: v.number(),
        quantity: v.number(),
        category: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const { receiptId, items, userId, ...receiptData } = args;

    const existing = await ctx.db.get(receiptId);
    if (!existing) throw new Error("Receipt not found");

    // Update the receipt
    await ctx.db.patch(receiptId, receiptData);

    // Delete old items and their price history
    const oldItems = await ctx.db
      .query("receiptItems")
      .withIndex("by_receipt", (q) => q.eq("receiptId", receiptId))
      .collect();

    for (const oldItem of oldItems) {
      const priceHistories = await ctx.db
        .query("priceHistory")
        .filter((q) => q.eq(q.field("receiptItemId"), oldItem._id))
        .collect();
      for (const ph of priceHistories) {
        await ctx.db.delete(ph._id);
      }
      await ctx.db.delete(oldItem._id);
    }

    // Re-create items and price history
    const matcher = await buildProductMatcher(ctx, userId);
    for (const item of items) {
      const productId = await matcher.findOrCreate(
        item.productName,
        item.category
      );

      const receiptItemId = await ctx.db.insert("receiptItems", {
        receiptId,
        userId,
        productName: item.productName,
        normalizedName: normalizeProductName(item.productName),
        price: item.price,
        quantity: item.quantity,
        category: item.category,
        productId,
      });

      await ctx.db.insert("priceHistory", {
        productId,
        receiptId,
        receiptItemId,
        storeName: args.storeName,
        price: item.price,
        date: args.date,
        currency: args.currency,
        userId,
      });
    }

    return receiptId;
  },
});

// Sets how much of a receipt friends covered and reduces the stored total to
// match. The total is recomputed from the receipt's base figures (subtotal −
// discount + tax, or the pre-friends total) so calling this repeatedly is
// idempotent and keeps the numbers reconciled.
export const setPaidByFriends = mutation({
  args: {
    receiptId: v.id("receipts"),
    amount: v.number(),
  },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt) throw new Error("Receipt not found");

    const base =
      receipt.subtotal != null
        ? receipt.subtotal - (receipt.discount ?? 0) + (receipt.tax ?? 0)
        : receipt.total + (receipt.paidByFriends ?? 0);

    const amount = Math.max(0, args.amount);
    await ctx.db.patch(args.receiptId, {
      paidByFriends: amount > 0 ? amount : undefined,
      total: Math.max(0, base - amount),
    });
  },
});

export const deleteReceipt = mutation({
  args: { receiptId: v.id("receipts") },
  handler: async (ctx, args) => {
    const receipt = await ctx.db.get(args.receiptId);
    if (!receipt) throw new Error("Receipt not found");

    // Delete related items
    const items = await ctx.db
      .query("receiptItems")
      .withIndex("by_receipt", (q) => q.eq("receiptId", args.receiptId))
      .collect();

    for (const item of items) {
      // Delete price history for this item
      const priceHistories = await ctx.db
        .query("priceHistory")
        .filter((q) => q.eq(q.field("receiptItemId"), item._id))
        .collect();

      for (const ph of priceHistories) {
        await ctx.db.delete(ph._id);
      }

      await ctx.db.delete(item._id);
    }

    // Delete image if exists
    if (receipt.imageId) {
      await ctx.storage.delete(receipt.imageId);
    }

    // Delete receipt
    await ctx.db.delete(args.receiptId);
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const getUserCurrencies = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const base = await getBaseCurrency(ctx, args.userId);
    const receipts = await ctx.db
      .query("receipts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();

    const counts = new Map<string, number>();
    for (const receipt of receipts) {
      const code = receipt.currency ?? base;
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    // The base currency is always offered, even with no receipts in it yet.
    if (!counts.has(base)) counts.set(base, 0);

    return {
      base,
      currencies: Array.from(counts.entries())
        .map(([code, receiptCount]) => ({ code, receiptCount }))
        // Base first, then by how much the user uses them.
        .sort((a, b) =>
          a.code === base ? -1 : b.code === base ? 1 : b.receiptCount - a.receiptCount
        ),
    };
  },
});

// NOTE: unused by the UI. Left as-is; it sums receipt totals across currencies,
// so it needs the same per-currency treatment as stats.ts before being wired up.
export const getReceiptStats = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const receipts = await ctx.db
      .query("receipts")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();

    const now = new Date();
    const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();

    const totalSpent = receipts.reduce((sum, r) => sum + r.total, 0);
    const thisMonthReceipts = receipts.filter((r) => r.date >= thisMonth);
    const lastMonthReceipts = receipts.filter(
      (r) => r.date >= lastMonth && r.date < thisMonth
    );

    const thisMonthTotal = thisMonthReceipts.reduce((sum, r) => sum + r.total, 0);
    const lastMonthTotal = lastMonthReceipts.reduce((sum, r) => sum + r.total, 0);

    // Get spending by store
    const byStore: Record<string, number> = {};
    for (const receipt of receipts) {
      byStore[receipt.storeName] = (byStore[receipt.storeName] ?? 0) + receipt.total;
    }

    const topStores = Object.entries(byStore)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, total]) => ({ name, total }));

    return {
      totalSpent,
      receiptCount: receipts.length,
      thisMonthTotal,
      lastMonthTotal,
      monthlyChange:
        lastMonthTotal > 0
          ? ((thisMonthTotal - lastMonthTotal) / lastMonthTotal) * 100
          : 0,
      topStores,
    };
  },
});
