"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ChevronLeft,
  ChevronRight,
  PieChart as PieChartIcon,
} from "lucide-react";
import { formatMoney, DEFAULT_CURRENCY } from "@/lib/currencies";
import { PAYMENT_METHODS, formatPaymentLabel } from "@/lib/payment-methods";
import { cn } from "@/lib/utils";
import {
  CategoryPieChart,
  colorForIndex,
} from "@/components/category-pie-chart";
import { MonthlyTrendChart } from "@/components/monthly-trend-chart";
import { CurrencyFilter } from "@/components/currency-filter";

const TREND_MONTHS = 6;

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

type Duration = "weekly" | "monthly" | "annually" | "period";

const DURATIONS: { value: Duration; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "annually", label: "Annually" },
  { value: "period", label: "Period" },
];

function getMonthRange(year: number, month: number) {
  const start = new Date(year, month, 1).getTime();
  const end = new Date(year, month + 1, 1).getTime();
  return { start, end };
}

function formatMonth(year: number, month: number) {
  return new Date(year, month).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

// Local midnight on the Monday of the week containing `d`.
function getWeekStart(d: Date) {
  const daysSinceMonday = (d.getDay() + 6) % 7;
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - daysSinceMonday
  ).getTime();
}

function formatWeek(weekStart: number) {
  const start = new Date(weekStart);
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 6
  );
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${fmt(start)} – ${fmt(end)}, ${end.getFullYear()}`;
}

// yyyy-mm-dd <-> local-midnight timestamp, avoiding the UTC shift that
// new Date("yyyy-mm-dd") introduces.
function toDateInput(ts: number) {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function parseDateInput(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

export default function StatsPage() {
  const { user, isLoading: userLoading } = useCurrentUser();

  const now = new Date();
  const [duration, setDuration] = useState<Duration>("monthly");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));
  // Custom period defaults: start of the current month through today.
  const [periodStart, setPeriodStart] = useState(() =>
    toDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime())
  );
  const [periodEnd, setPeriodEnd] = useState(() => toDateInput(Date.now()));
  const [showPicker, setShowPicker] = useState(false);
  const [pickerYear, setPickerYear] = useState(now.getFullYear());
  // Selected payment methods; empty = all. Kept in PAYMENT_METHODS order so
  // the query args don't depend on the order chips were tapped.
  const [paymentMethods, setPaymentMethods] = useState<string[]>([]);
  const togglePaymentMethod = (value: string) =>
    setPaymentMethods((prev) => {
      const next = prev.includes(value)
        ? prev.filter((v) => v !== value)
        : [...prev, value];
      return PAYMENT_METHODS.map((m) => m.value as string).filter((v) =>
        next.includes(v)
      );
    });
  const paymentFilter = paymentMethods.length > 0 ? paymentMethods : undefined;
  const [viewCurrency, setViewCurrency] = useState<string | null>(null);

  const periodValid =
    periodStart !== "" &&
    periodEnd !== "" &&
    parseDateInput(periodStart) <= parseDateInput(periodEnd);

  const { start: startDate, end: endDate } = useMemo(() => {
    switch (duration) {
      case "weekly": {
        const s = new Date(weekStart);
        const end = new Date(
          s.getFullYear(),
          s.getMonth(),
          s.getDate() + 7
        ).getTime();
        return { start: weekStart, end };
      }
      case "annually":
        return {
          start: new Date(year, 0, 1).getTime(),
          end: new Date(year + 1, 0, 1).getTime(),
        };
      case "period": {
        if (!periodValid) return { start: 0, end: 0 };
        const e = new Date(parseDateInput(periodEnd));
        // End date is inclusive, so the range runs to the following midnight.
        return {
          start: parseDateInput(periodStart),
          end: new Date(
            e.getFullYear(),
            e.getMonth(),
            e.getDate() + 1
          ).getTime(),
        };
      }
      default:
        return getMonthRange(year, month);
    }
  }, [duration, weekStart, year, month, periodStart, periodEnd, periodValid]);

  // Trailing TREND_MONTHS window ending with the month the range ends in.
  const { trendStart, trendEnd } = useMemo(() => {
    const anchor = endDate > 0 ? new Date(endDate - 1) : new Date();
    const start = new Date(
      anchor.getFullYear(),
      anchor.getMonth() - (TREND_MONTHS - 1),
      1
    ).getTime();
    const end = new Date(
      anchor.getFullYear(),
      anchor.getMonth() + 1,
      1
    ).getTime();
    return { trendStart: start, trendEnd: end };
  }, [endDate]);

  const rangeReady = duration !== "period" || periodValid;

  // Every figure on this page is scoped to one currency; null means the user's
  // base currency.
  const baseCurrency = user?.currency ?? DEFAULT_CURRENCY;
  const activeCurrency = viewCurrency ?? baseCurrency;

  const breakdown = useQuery(
    api.stats.getCategoryBreakdown,
    user?._id && rangeReady
      ? {
          userId: user._id,
          startDate,
          endDate,
          paymentMethods: paymentFilter,
          currency: activeCurrency,
        }
      : "skip"
  );

  const trend = useQuery(
    api.stats.getMonthlyTrend,
    user?._id && rangeReady
      ? {
          userId: user._id,
          startDate: trendStart,
          endDate: trendEnd,
          paymentMethods: paymentFilter,
          currency: activeCurrency,
        }
      : "skip"
  );

  const budgets = useQuery(
    api.budgets.getBudgets,
    user?._id ? { userId: user._id } : "skip"
  );

  const [selectedCategory, setSelectedCategory] = useState<{
    slug: string;
    name: string;
    total: number;
    percent: number;
  } | null>(null);

  const goToPrev = () => {
    if (duration === "weekly") {
      const d = new Date(weekStart);
      setWeekStart(
        new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7).getTime()
      );
    } else if (duration === "annually") {
      setYear(year - 1);
    } else if (month === 0) {
      setYear(year - 1);
      setMonth(11);
    } else {
      setMonth(month - 1);
    }
  };

  const goToNext = () => {
    if (duration === "weekly") {
      const d = new Date(weekStart);
      setWeekStart(
        new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7).getTime()
      );
    } else if (duration === "annually") {
      setYear(year + 1);
    } else if (month === 11) {
      setYear(year + 1);
      setMonth(0);
    } else {
      setMonth(month + 1);
    }
  };

  // Whether the selected range already includes today — no navigating forward.
  const atPresent =
    duration === "weekly"
      ? weekStart >= getWeekStart(now)
      : duration === "annually"
        ? year >= now.getFullYear()
        : year === now.getFullYear() && month === now.getMonth();

  const rangeLabel =
    duration === "weekly"
      ? formatWeek(weekStart)
      : duration === "annually"
        ? String(year)
        : duration === "period"
          ? "the selected period"
          : formatMonth(year, month);

  const togglePicker = () => {
    if (!showPicker) setPickerYear(year);
    setShowPicker(!showPicker);
  };

  const selectMonth = (y: number, m: number) => {
    setYear(y);
    setMonth(m);
    setShowPicker(false);
  };

  if (userLoading) {
    return <StatsSkeleton />;
  }

  if (!user) {
    return (
      <div className="p-4">
        <p>Please sign in to view stats.</p>
      </div>
    );
  }

  const currency = activeCurrency;
  const slices = breakdown?.categories ?? [];
  const hasData = slices.length > 0 && breakdown!.grandTotal > 0;

  return (
    <div>
      {/* Range selector: chevrons for week/month/year; period picks dates below */}
      {duration !== "period" && (
        <div className="flex items-center justify-between px-4 py-2">
          <button
            onClick={goToPrev}
            className="p-1 hover:bg-muted transition-colors"
            aria-label="Previous"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          {duration === "monthly" ? (
            <button
              onClick={togglePicker}
              className="text-sm font-semibold hover:bg-muted px-2 py-1 transition-colors"
              aria-expanded={showPicker}
            >
              {rangeLabel}
            </button>
          ) : (
            <span className="text-sm font-semibold px-2 py-1 tabular-nums">
              {rangeLabel}
            </span>
          )}
          <button
            onClick={goToNext}
            disabled={atPresent}
            className="p-1 hover:bg-muted transition-colors disabled:opacity-30"
            aria-label="Next"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Stats never mix currencies, so this scopes the whole page. */}
      <CurrencyFilter
        userId={user._id}
        value={currency}
        onChange={setViewCurrency}
        className="px-4 pb-2"
      />

      {/* Payment method filter, with the duration dropdown pinned at the end */}
      <div className="flex items-center gap-2 px-4 pb-2">
        <div className="flex flex-1 gap-2 overflow-x-auto min-w-0 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            onClick={() => setPaymentMethods([])}
            aria-pressed={paymentMethods.length === 0}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              paymentMethods.length === 0
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border hover:bg-muted"
            )}
          >
            All
          </button>
          {PAYMENT_METHODS.map((method) => (
            <button
              key={method.value}
              onClick={() => togglePaymentMethod(method.value)}
              aria-pressed={paymentMethods.includes(method.value)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                paymentMethods.includes(method.value)
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-muted"
              )}
            >
              {method.label}
            </button>
          ))}
        </div>
        <Select
          value={duration}
          onValueChange={(v) => {
            setDuration(v as Duration);
            setShowPicker(false);
          }}
        >
          <SelectTrigger
            size="sm"
            className="shrink-0"
            aria-label="Duration"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {DURATIONS.map((d) => (
              <SelectItem key={d.value} value={d.value}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Custom period date range */}
      {duration === "period" && (
        <div className="flex items-center gap-2 px-4 pb-2">
          <Input
            type="date"
            value={periodStart}
            max={periodEnd || undefined}
            onChange={(e) => setPeriodStart(e.target.value)}
            aria-label="Start date"
            className="flex-1 min-w-0"
          />
          <span className="text-sm text-muted-foreground shrink-0">to</span>
          <Input
            type="date"
            value={periodEnd}
            min={periodStart || undefined}
            onChange={(e) => setPeriodEnd(e.target.value)}
            aria-label="End date"
            className="flex-1 min-w-0"
          />
        </div>
      )}

      {showPicker && duration === "monthly" ? (
        <MonthYearPicker
          pickerYear={pickerYear}
          selectedYear={year}
          selectedMonth={month}
          currentYear={now.getFullYear()}
          currentMonth={now.getMonth()}
          onPickerYearChange={setPickerYear}
          onSelect={selectMonth}
        />
      ) : !rangeReady ? (
        <div className="px-4 py-16 text-center">
          <PieChartIcon className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <p className="text-muted-foreground">
            Choose a start and end date to see stats
          </p>
        </div>
      ) : !breakdown ? (
        <StatsContentSkeleton />
      ) : !hasData ? (
        <div className="px-4 py-16 text-center">
          <PieChartIcon className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <p className="text-muted-foreground">
            No{" "}
            {paymentMethods.length > 0
              ? `${paymentMethods.map(formatPaymentLabel).join(" or ")} `
              : ""}
            spending recorded in {rangeLabel}
          </p>
        </div>
      ) : (
        <>
          {/* Pie chart + total */}
          <div className="flex flex-col items-center gap-4 px-4 py-6">
            <CategoryPieChart slices={slices} />
            <div className="text-center">
              <p className="text-xs uppercase text-muted-foreground">Total</p>
              <p className="text-2xl font-bold">
                {formatMoney(breakdown.grandTotal, currency)}
              </p>
            </div>
          </div>

          {/* Budget progress — hidden while filtered or off the monthly view,
              since budgets are monthly amounts covering all spending and
              comparing them to a payment method or another range misleads */}
          {paymentMethods.length === 0 &&
            duration === "monthly" &&
            (currency === baseCurrency ? (
              <BudgetProgress
                budgets={budgets ?? []}
                grandTotal={breakdown.grandTotal}
                categoryTotals={slices}
                currency={currency}
              />
            ) : (
              (budgets ?? []).length > 0 && (
                <div className="px-4 py-6 border-t border-border/60">
                  <p className="text-xs uppercase text-muted-foreground mb-2">
                    Budgets
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Your budgets are set in {baseCurrency}, so they don&apos;t
                    apply to {currency} spending.
                  </p>
                </div>
              )
            ))}

          {/* Spending trend */}
          {trend && trend.length > 0 && (
            <div className="px-4 py-6 border-t border-border/60">
              <p className="text-xs uppercase text-muted-foreground mb-4">
                Last {TREND_MONTHS} months
              </p>
              <MonthlyTrendChart
                data={trend}
                currency={currency}
                selectedIndex={trend.length - 1}
              />
            </div>
          )}

          {/* Legend / breakdown list — tap a category to drill into sub-categories */}
          <ul className="border-t border-border/60">
            {slices.map((slice, index) => (
              <li key={slice.slug} className="border-b border-border/60">
                <button
                  onClick={() =>
                    setSelectedCategory({
                      slug: slice.slug,
                      name: slice.name,
                      total: slice.total,
                      percent: slice.percent,
                    })
                  }
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 transition-colors"
                >
                  <span
                    className="h-3 w-3 shrink-0"
                    style={{ backgroundColor: colorForIndex(index) }}
                    aria-hidden
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{slice.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {slice.itemCount} item
                      {slice.itemCount === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold tabular-nums">
                      {formatMoney(slice.total, currency)}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {slice.percent.toFixed(1)}%
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </button>
              </li>
            ))}
          </ul>

          {/* Category drill-down: slides up from the bottom on tap */}
          <Sheet
            open={selectedCategory !== null}
            onOpenChange={(open) => !open && setSelectedCategory(null)}
          >
            <SheetContent
              side="bottom"
              className="max-h-[85vh] rounded-t-2xl p-0"
            >
              {selectedCategory && (
                <>
                  <SheetHeader className="border-b px-4 py-4">
                    <SheetTitle className="flex items-center justify-between gap-3 pr-8">
                      <span className="truncate">{selectedCategory.name}</span>
                      <span className="tabular-nums shrink-0">
                        {formatMoney(selectedCategory.total, currency)}
                      </span>
                    </SheetTitle>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {selectedCategory.percent.toFixed(1)}% of spending in this
                      period
                    </p>
                  </SheetHeader>
                  <div className="overflow-y-auto px-4 pb-6 pt-2">
                    {user && (
                      <CategoryDetail
                        userId={user._id}
                        parentSlug={selectedCategory.slug}
                        startDate={startDate}
                        endDate={endDate}
                        paymentMethods={paymentFilter}
                        currency={currency}
                      />
                    )}
                  </div>
                </>
              )}
            </SheetContent>
          </Sheet>
        </>
      )}
    </div>
  );
}

interface CategoryDetailProps {
  userId: Id<"users">;
  parentSlug: string;
  startDate: number;
  endDate: number;
  paymentMethods?: string[];
  currency: string;
}

function CategoryDetail({
  userId,
  parentSlug,
  startDate,
  endDate,
  paymentMethods,
  currency,
}: CategoryDetailProps) {
  const detail = useQuery(api.stats.getCategoryDetail, {
    userId,
    startDate,
    endDate,
    parentSlug,
    paymentMethods,
    currency,
  });

  if (!detail) {
    return <Skeleton className="h-24 w-full" />;
  }

  // Assign each sub-category a stable colour (same order as the list above) so
  // the swatch on a sub-category matches the dot on its individual expenses.
  const subColors = new Map<string, string>();
  detail.subcategories.forEach((sub, index) => {
    subColors.set(sub.slug, colorForIndex(index));
  });
  const showSubColors = detail.subcategories.length > 1;

  return (
    <div>
      {/* Sub-category totals (only when there's more than one) */}
      {detail.subcategories.length > 1 && (
        <div className="mb-3 space-y-1.5 rounded-lg bg-muted/50 p-3">
          <p className="text-xs uppercase text-muted-foreground mb-1">
            Sub-categories
          </p>
          {detail.subcategories.map((sub, index) => (
            <div
              key={sub.slug}
              className="flex items-center gap-2 text-sm"
            >
              <span
                className="h-2.5 w-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: colorForIndex(index) }}
                aria-hidden
              />
              <span className="text-muted-foreground truncate flex-1">
                {sub.name}
              </span>
              <span className="font-medium tabular-nums shrink-0">
                {formatMoney(sub.total, currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Individual expenses */}
      <ul className="divide-y divide-border/60">
        {detail.items.map((item, i) => (
          <li
            key={`${item.receiptId}-${i}`}
            className="flex items-center gap-3 py-2"
          >
            <Link
              href={`/dashboard/receipts/${item.receiptId}`}
              className="min-w-0 flex-1 hover:underline"
            >
              <p className="text-sm truncate">
                {item.quantity > 1 ? `${item.quantity}× ` : ""}
                {item.productName}
              </p>
              <div className="flex items-center gap-1.5 mt-0.5">
                {showSubColors && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-white shrink-0"
                    style={{ backgroundColor: subColors.get(item.subSlug) }}
                  >
                    {item.subName}
                  </span>
                )}
                <span className="text-xs text-muted-foreground truncate">
                  {item.storeName} · {new Date(item.date).toLocaleDateString()}
                </span>
              </div>
            </Link>
            <span className="text-sm font-medium tabular-nums shrink-0">
              {formatMoney(item.total, currency)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface BudgetProgressProps {
  budgets: { _id: Id<"budgets">; categorySlug?: string; amount: number }[];
  grandTotal: number;
  categoryTotals: { slug: string; name: string; total: number }[];
  currency: string;
}

function BudgetProgress({
  budgets,
  grandTotal,
  categoryTotals,
  currency,
}: BudgetProgressProps) {
  if (budgets.length === 0) return null;

  const overall = budgets.find((b) => b.categorySlug === undefined);
  const categoryBudgets = budgets.filter((b) => b.categorySlug !== undefined);

  const rows: { key: string; label: string; spent: number; budget: number }[] =
    [];

  if (overall) {
    rows.push({
      key: "overall",
      label: "Overall",
      spent: grandTotal,
      budget: overall.amount,
    });
  }
  for (const b of categoryBudgets) {
    const cat = categoryTotals.find((c) => c.slug === b.categorySlug);
    rows.push({
      key: b.categorySlug!,
      label: cat?.name ?? b.categorySlug!,
      spent: cat?.total ?? 0,
      budget: b.amount,
    });
  }

  return (
    <div className="px-4 py-6 border-t border-border/60">
      <p className="text-xs uppercase text-muted-foreground mb-4">Budgets</p>
      <div className="space-y-4">
        {rows.map((row) => {
          const pct = row.budget > 0 ? (row.spent / row.budget) * 100 : 0;
          const over = row.spent > row.budget;
          const near = !over && pct >= 90;
          const barColor = over
            ? "bg-red-500"
            : near
              ? "bg-amber-500"
              : "bg-primary";
          return (
            <div key={row.key}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="font-medium">{row.label}</span>
                <span
                  className={cn(
                    "tabular-nums",
                    over
                      ? "text-red-600 font-semibold"
                      : "text-muted-foreground"
                  )}
                >
                  {formatMoney(row.spent, currency)} /{" "}
                  {formatMoney(row.budget, currency)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className={cn("h-full rounded-full transition-all", barColor)}
                  style={{ width: `${Math.min(pct, 100)}%` }}
                />
              </div>
              {over && (
                <p className="text-xs text-red-600 mt-1">
                  Over by {formatMoney(row.spent - row.budget, currency)}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div>
      <div className="px-4 py-2">
        <Skeleton className="h-6 w-32 mx-auto" />
      </div>
      <StatsContentSkeleton />
    </div>
  );
}

function StatsContentSkeleton() {
  return (
    <>
      <div className="px-4 py-6">
        <Skeleton className="h-56 w-56 mx-auto rounded-full" />
      </div>
      <div>
        {[...Array(5)].map((_, i) => (
          <div key={i} className="px-4 py-3">
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
      </div>
    </>
  );
}

interface MonthYearPickerProps {
  pickerYear: number;
  selectedYear: number;
  selectedMonth: number;
  currentYear: number;
  currentMonth: number;
  onPickerYearChange: (year: number) => void;
  onSelect: (year: number, month: number) => void;
}

function MonthYearPicker({
  pickerYear,
  selectedYear,
  selectedMonth,
  currentYear,
  currentMonth,
  onPickerYearChange,
  onSelect,
}: MonthYearPickerProps) {
  const canGoForward = pickerYear < currentYear;

  return (
    <div className="px-4 py-4">
      {/* Year nav */}
      <div className="flex items-center justify-between mb-4">
        <button
          onClick={() => onPickerYearChange(pickerYear - 1)}
          className="p-1 hover:bg-muted transition-colors"
          aria-label="Previous year"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <span className="text-lg font-semibold tabular-nums">
          {pickerYear}
        </span>
        <button
          onClick={() => onPickerYearChange(pickerYear + 1)}
          disabled={!canGoForward}
          className="p-1 hover:bg-muted transition-colors disabled:opacity-30"
          aria-label="Next year"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Month grid */}
      <div className="grid grid-cols-3 gap-2">
        {MONTH_LABELS.map((label, m) => {
          const isFuture =
            pickerYear > currentYear ||
            (pickerYear === currentYear && m > currentMonth);
          const isSelected =
            pickerYear === selectedYear && m === selectedMonth;
          return (
            <button
              key={label}
              disabled={isFuture}
              onClick={() => onSelect(pickerYear, m)}
              className={cn(
                "px-3 py-3 text-sm font-medium transition-colors",
                isFuture && "opacity-30 cursor-not-allowed",
                !isFuture && !isSelected && "hover:bg-muted",
                isSelected && "bg-primary text-primary-foreground"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
