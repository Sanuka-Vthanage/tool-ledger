// Every time is shown and typed in shop time (Asia/Colombo, UTC+05:30, no daylight saving), whatever the computer's
// own time zone. The API stores UTC.

const ZONE = "Asia/Colombo";
const OFFSET = "+05:30";
const OFFSET_MS = 5.5 * 3600_000;

const DATE = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
const DATE_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const showDate = (iso: string | null | undefined): string => (iso ? DATE.format(new Date(iso)) : "—");
export const showDateTime = (iso: string | null | undefined): string => (iso ? DATE_TIME.format(new Date(iso)) : "—");

/** "28 Dec 2026" for a plain date. */
export const shopDay = (date: string): string => showDate(`${date}T00:00:00${OFFSET}`);

/** The usual periods for a report, as plain dates in shop time. None goes past today. */
export function periods(now = new Date()) {
  const today = toInput(now).slice(0, 10);
  const [year = 0, month = 1, day = 1] = today.split("-").map(Number);
  // Days and months outside their range roll over, so month 0 is December of the year before.
  const date = (m: number, d: number) => new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  return {
    today: { label: "Today", from: today, to: today },
    week: { label: "This week", from: date(month, day - weekday), to: today },
    month: { label: "This month", from: date(month, 1), to: today },
    lastMonth: { label: "Last month", from: date(month - 1, 1), to: date(month, 0) },
  };
}

/** The value of a date and time input ("2026-12-30T14:05") for a moment, in shop time. */
export function toInput(at: Date): string {
  return new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 16);
}

/** A date and time input's value as the API takes it, or null when it is empty. */
export function fromInput(value: string): string | null {
  return value ? `${value}:00${OFFSET}` : null;
}

/** "Mon" for a plain date such as "2026-12-28". */
export function weekday(date: string, style: "short" | "long" = "short"): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: style }).format(new Date(`${date}T00:00:00Z`));
}

/** "28 Dec" for a plain date. */
export function dayMonth(date: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${date}T00:00:00Z`));
}
