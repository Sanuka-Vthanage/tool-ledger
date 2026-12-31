/** Shop time is Asia/Colombo, which has been UTC+05:30 without daylight saving since 2006. */
export const SHOP_OFFSET_MS = 5.5 * 3600_000;
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A date whose getUTC… methods read shop time. Only for taking days and hours apart. */
const inShop = (at: Date) => new Date(at.getTime() + SHOP_OFFSET_MS);

/** "2026-12-31" in shop time. */
export const shopDate = (at: Date) => inShop(at).toISOString().slice(0, 10);
export const shopYear = (at: Date) => inShop(at).getUTCFullYear();
/** Midnight in the shop on the day of `at`. */
export const shopDayStart = (at: Date) => new Date(Date.parse(`${shopDate(at)}T00:00:00Z`) - SHOP_OFFSET_MS);
/** Monday is 0. */
export const shopWeekday = (at: Date) => (inShop(at).getUTCDay() + 6) % 7;
export const shopMonth = (at: Date) => shopDate(at).slice(0, 7);
/** "2026-12-31-2205", for file names. */
export const shopStamp = (at: Date) => inShop(at).toISOString().slice(0, 16).replace("T", "-").replace(":", "");
/** "2026-12-31 22:05" in shop time. */
export const shopDateTime = (at: Date) => inShop(at).toISOString().slice(0, 16).replace("T", " ");
/** The moment it is `hour` o'clock in the shop on the day of `at`. */
export const shopHour = (at: Date, hour: number) => new Date(shopDayStart(at).getTime() + hour * HOUR);

/** Reads an ISO 8601 time. Without an offset it is shop time. Returns null when it is not a real time. */
export function parseTime(text: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(text);
  if (!match) return null;
  const [, day, clock = "00:00", seconds = "00", fraction = "", zone] = match;
  const local = `${day}T${clock}:${seconds}.${fraction.slice(0, 3).padEnd(3, "0")}Z`;
  const value = Date.parse(local);
  // Date.parse turns 30 February into 2 March; a real time reads back the same.
  if (Number.isNaN(value) || new Date(value).toISOString() !== local) return null;
  let offset = SHOP_OFFSET_MS;
  if (zone) {
    const digits = zone.replace(/[^\d]/g, "");
    if (digits && (Number(digits.slice(0, 2)) > 23 || Number(digits.slice(2)) > 59)) return null;
    offset = digits ? (Number(digits.slice(0, 2)) * HOUR + Number(digits.slice(2)) * MINUTE) * (zone[0] === "-" ? -1 : 1) : 0;
  }
  return new Date(value - offset);
}

export const showTime = (at: Date) => at.toISOString().replace(".000Z", "Z");
