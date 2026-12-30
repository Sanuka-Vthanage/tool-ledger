import { axisTop } from "@/features/dashboard/WeekChart";
import { safeNext } from "@/features/auth/SignInPage";
import { fromInput, showDateTime, toInput, weekday } from "@/lib/dates";
import { lineCents, lineSchema, shortages, totalCents } from "@/lib/lines";
import { fromCents, rupees, toCents } from "@/lib/money";
import type { Item } from "@/lib/types";

const item = (id: string, changes: Partial<Item>): [string, Item] => [id, { id, sale_price: "0.00", rent_daily_rate: "0.00", stock_on_hand: 0, ...changes } as Item];

test("amounts are read and written without floating point errors", () => {
  expect(toCents("1,500.5")).toBe(150050);
  expect(toCents("0.29")).toBe(29);
  expect(toCents("-20.00")).toBe(-2000);
  for (const bad of ["", "abc", "1.234", "1e3", null]) expect(toCents(bad)).toBeNull();
  expect(fromCents(150050)).toBe("1500.50");
  expect(fromCents(-5)).toBe("-0.05");
  expect(rupees("1234567.80")).toBe("Rs. 1,234,567.80");
  expect(rupees(-2000)).toBe("−Rs. 20.00");
  expect(rupees(null)).toBe("—");
});

test("times are shop time, whatever the computer's zone", () => {
  expect(toInput(new Date("2026-12-30T20:00:00Z"))).toBe("2026-12-31T01:30");
  expect(fromInput("2026-12-31T01:30")).toBe("2026-12-31T01:30:00+05:30");
  expect(fromInput("")).toBeNull();
  expect(showDateTime("2026-12-30T20:00:00Z")).toBe("31 Dec 2026, 01:30");
  expect(weekday("2026-12-28")).toBe("Mon");
});

test("line totals use the typed price for sales and the day rate for rentals", () => {
  const items = new Map([item("1", { sale_price: "0.10", rent_daily_rate: "500.00" }), item("2", { sale_price: "250.50" })]);
  const lines = [
    { item_id: "1", quantity: "3", price: "" },
    { item_id: "2", quantity: "2", price: "200" },
    { item_id: null, quantity: "9", price: "" },
  ];
  expect(totalCents(lines, items, "sale")).toBe(30 + 40000);
  expect(lineCents({ item_id: "1", quantity: "2", price: "1" }, items.get("1"), "rental")).toBe(100000);
  expect(lineCents({ item_id: "1", quantity: "1.5", price: "" }, items.get("1"), "sale")).toBe(0);
});

test("a shortage counts the same item over every row", () => {
  const items = new Map([item("1", { stock_on_hand: 5 })]);
  const line = (quantity: string) => ({ item_id: "1", quantity, price: "" });
  expect(shortages([line("3"), line("2")], items).size).toBe(0);
  expect(shortages([line("3"), line("3")], items).get("1")).toBe(5);
});

test("a line needs an item and a whole quantity", () => {
  expect(lineSchema.safeParse({ item_id: "1", quantity: "2", price: "" }).success).toBe(true);
  for (const bad of [{ item_id: null }, { quantity: "0" }, { quantity: "1.5" }, { price: "x" }, { price: "-1" }])
    expect(lineSchema.safeParse({ item_id: "1", quantity: "2", price: "", ...bad }).success).toBe(false);
});

test("sign in only returns to pages of this app", () => {
  expect(safeNext("/rentals?status=overdue")).toBe("/rentals?status=overdue");
  for (const bad of [null, "", "//evil.test", "/\\evil.test", "https://evil.test", "javascript:alert(1)"]) expect(safeNext(bad)).toBe("/");
});

test("the chart's axis ends on a round number at or above the highest day", () => {
  expect(axisTop(0)).toBe(100_00);
  expect(axisTop(1_234_00)).toBe(2_000_00);
  expect(axisTop(2_100_00)).toBe(2_500_00);
  expect(axisTop(5_000_00)).toBe(5_000_00);
});
