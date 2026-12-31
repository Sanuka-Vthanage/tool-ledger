import { type Cents, times } from "../money.js";

export interface Rates {
  daily: Cents;
  weekly: Cents | null;
  monthly: Cents | null;
}

/** The cheapest charge for this many days, from whole days, weeks and months or a mix, such as 1 month and 3 days. */
export function cheapestRent(days: number, rates: Rates): Cents {
  if (days <= 0) throw new Error("days must be positive");
  const options = [times(rates.daily, days)];
  if (rates.weekly !== null) {
    options.push(times(rates.weekly, Math.ceil(days / 7)));
    options.push(times(rates.weekly, Math.floor(days / 7)) + times(rates.daily, days % 7));
  }
  if (rates.monthly !== null) {
    options.push(times(rates.monthly, Math.ceil(days / 30)));
    const rest = days % 30;
    if (days > 30 && rest > 0) options.push(times(rates.monthly, Math.floor(days / 30)) + cheapestRent(rest, { ...rates, monthly: null }));
  }
  return options.reduce((best, option) => (option < best ? option : best));
}
