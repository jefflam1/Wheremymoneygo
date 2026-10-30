"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

interface CurrencyFilterProps {
  userId: Id<"users">;
  value: string;
  onChange: (code: string) => void;
  className?: string;
}

// Scopes a currency-sensitive view to a single currency. Amounts in different
// currencies can't be summed or compared, so anything that aggregates has to
// pick one. Renders nothing when the user only has one currency, which keeps
// the single-currency case exactly as it was.
export function CurrencyFilter({
  userId,
  value,
  onChange,
  className,
}: CurrencyFilterProps) {
  const info = useQuery(api.receipts.getUserCurrencies, { userId });
  const options = info?.currencies ?? [];

  if (options.length < 2) return null;

  return (
    <div
      className={cn(
        "flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className
      )}
    >
      {options.map((option) => (
        <button
          key={option.code}
          onClick={() => onChange(option.code)}
          className={cn(
            "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
            value === option.code
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border hover:bg-muted"
          )}
        >
          {option.code}
          <span className="ml-1 opacity-60 tabular-nums">
            {option.receiptCount}
          </span>
        </button>
      ))}
    </div>
  );
}
