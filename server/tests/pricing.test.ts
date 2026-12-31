import { expect, test } from "vitest";

import { cents, parseMoney, showMoney } from "../src/money.js";
import { cheapestRent } from "../src/services/pricing.js";
import { parseTime, shopStamp, showTime } from "../src/time.js";

const rent = (days: number, daily: string, weekly?: string, monthly?: string) =>
  showMoney(cheapestRent(days, { daily: cents(daily), weekly: weekly ? cents(weekly) : null, monthly: monthly ? cents(monthly) : null }));

test.each([
  [3, "10", undefined, undefined, "30.00"],
  [7, "20", "100", undefined, "100.00"],
  [30, "20", "100", "300", "300.00"],
  [10, "20", "100", undefined, "160.00"],
  // 1 month, 2 weeks and 1 day.
  [45, "20", "100", "300", "520.00"],
  [3, "10.01", undefined, undefined, "30.03"],
])("%i days at %s, %s, %s cost %s", (days, daily, weekly, monthly, expected) => {
  expect(rent(days, daily, weekly, monthly)).toBe(expected);
});

test("rent needs at least one day", () => {
  expect(() => rent(0, "10")).toThrow();
});

test("amounts are read and shown exactly", () => {
  for (const [text, shown] of [["1500", "1500.00"], [" 0.5 ", "0.50"], ["-3.25", "-3.25"], ["+7.", "7.00"], [".05", "0.05"], ["1.2300", "1.23"]])
    expect(showMoney(parseMoney(text ?? "") as bigint)).toBe(shown);
  expect(parseMoney("1.234")).toBe("precision");
  for (const text of ["", ".", "1e3", "NaN", "Infinity", "1,000", "--1"]) expect(parseMoney(text)).toBeNull();
});

test("times without an offset are shop time, and impossible ones are refused", () => {
  const read = (text: string) => {
    const at = parseTime(text);
    return at && showTime(at);
  };
  expect(read("2026-01-05T09:00")).toBe("2026-01-05T03:30:00Z");
  expect(read("2026-01-05T09:00:00+05:30")).toBe("2026-01-05T03:30:00Z");
  expect(read("2026-01-05T09:00:00.250Z")).toBe("2026-01-05T09:00:00.250Z");
  for (const text of ["soon", "2026-02-30T09:00", "2026-01-05T25:00", "2026-01-05T09:00+99:00", ""]) expect(read(text)).toBeNull();
  expect(shopStamp(new Date("2027-01-01T16:35:00Z"))).toBe("2027-01-01-2205");
});
