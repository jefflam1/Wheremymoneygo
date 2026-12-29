// Canonical payment method values stored on receipts, with display labels.
// Shared by the receipt form select and the stats filter.
export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "credit", label: "Credit Card" },
  { value: "debit", label: "Debit Card" },
  { value: "gift_card", label: "Gift Card" },
  { value: "other", label: "Other" },
] as const;

export function formatPaymentLabel(value: string): string {
  const known = PAYMENT_METHODS.find((m) => m.value === value.toLowerCase());
  if (known) return known.label;
  const words = value.replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : value;
}

// Map whatever is stored on a receipt onto a canonical PAYMENT_METHODS value,
// so filters still match values saved with different casing or as a label
// ("Credit Card", "GIFT-CARD"). Unrecognised non-empty values count as
// "other"; a receipt with no payment method returns undefined.
export function normalizePaymentMethod(
  value: string | undefined | null
): string | undefined {
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const key = squash(value ?? "");
  if (!key) return undefined;
  const known = PAYMENT_METHODS.find(
    (m) => squash(m.value) === key || squash(m.label) === key
  );
  return known ? known.value : "other";
}
