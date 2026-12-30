// Money on screen is worked out in whole cents, never in floating point rupees. The server's totals are final; these
// are used for estimates on forms and for showing amounts.

const AMOUNT = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/;

/** "1500", "1,500.5" or "-20.00" as cents; null when it is not an amount. */
export function toCents(text: string | null | undefined): number | null {
  const match = AMOUNT.exec((text ?? "").trim().replace(/,/g, ""));
  if (!match) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] && cents ? -cents : cents;
}

/** Cents as the API wants them: "1500.50". */
export function fromCents(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** An amount for reading: "Rs. 1,500.50". */
export function rupees(value: string | number | null | undefined): string {
  const cents = typeof value === "number" ? value : toCents(value);
  if (cents === null) return "—";
  const [whole = "0", part] = fromCents(Math.abs(cents)).split(".");
  return `${cents < 0 ? "−" : ""}Rs. ${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${part}`;
}

export const isPositive = (value: string | null | undefined): boolean => (toCents(value) ?? 0) > 0;
