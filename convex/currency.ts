import { Id } from "./_generated/dataModel";
import { MutationCtx, QueryCtx } from "./_generated/server";

// Mirrors DEFAULT_CURRENCY in lib/currencies.ts. Kept local so the Convex
// bundle doesn't reach outside the convex/ directory.
export const FALLBACK_CURRENCY = "GBP";

// The currency a user's budgets are denominated in, and the one that receipts
// predating the per-receipt currency field are assumed to be in.
export async function getBaseCurrency(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">
): Promise<string> {
  const user = await ctx.db.get(userId);
  return user?.currency ?? FALLBACK_CURRENCY;
}

// A record's effective currency. Rows written before the field existed fall
// back to the user's base currency, matching how the UI resolves them.
export function effectiveCurrency(
  row: { currency?: string },
  base: string
): string {
  return row.currency ?? base;
}
