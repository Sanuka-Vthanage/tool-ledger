/** Money is whole cents in a bigint, everywhere. It becomes text such as "1500.00" only on its way out. */
export type Cents = bigint;

export const ZERO = 0n;
/** The largest amount any field may hold: 9,999,999,999.99. */
export const MAX_MONEY: Cents = 999_999_999_999n;

/** Reads "1500", "1500.5" or "-3.25". Returns null for anything else, and "precision" for more than two decimals. */
export function parseMoney(text: string): Cents | "precision" | null {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!match || !(match[2] || match[3])) return null;
  const decimals = (match[3] ?? "").replace(/0+$/, "");
  if (decimals.length > 2) return "precision";
  const cents = BigInt(match[2] || "0") * 100n + BigInt(decimals.padEnd(2, "0"));
  return match[1] === "-" ? -cents : cents;
}

/** For amounts written in code, such as cents("12.50"). */
export function cents(value: string | number): Cents {
  const parsed = parseMoney(String(value));
  if (typeof parsed !== "bigint") throw new Error(`Not an amount: ${value}`);
  return parsed;
}

export function showMoney(value: Cents): string {
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export const times = (amount: Cents, count: number): Cents => amount * BigInt(count);
export const min = (a: Cents, b: Cents): Cents => (a < b ? a : b);
export const max = (a: Cents, b: Cents): Cents => (a > b ? a : b);
export const sum = (values: Iterable<Cents>): Cents => {
  let total = ZERO;
  for (const value of values) total += value;
  return total;
};
