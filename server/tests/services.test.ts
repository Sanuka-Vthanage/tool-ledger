/** Rules that depend on dates in the past, and changes made at the same moment on two PCs. */
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import type { Store } from "../src/db/store.js";
import type { Customer, Item, Rental, User } from "../src/db/types.js";
import { cents, showMoney } from "../src/money.js";
import { getIncome, totalOf } from "../src/services/dashboard.js";
import {
  applyDeposit, createRental, type NewRental, recordDeposit, recordPayment, recordReturn, refundCredit, refundDeposit, settleDeposits, summarize, voidPayment, voidReturn,
} from "../src/services/rentals.js";
import { createSale, recordSalePayment } from "../src/services/sales.js";
import { DAY, HOUR } from "../src/time.js";
import { addCustomer, addItem, addUser, newStore, otherPc } from "./helpers.js";

const START = new Date("2026-12-14T04:30:00Z"); // A Monday, 10:00 in the shop.
const day = (days: number, hours = 0) => new Date(START.getTime() + days * DAY + hours * HOUR);

let store: Store;
let owner: User;
let cashier: User;
let customer: Customer;
let drill: Item;
let mix: Item;
let clock: Date;

beforeEach(async () => {
  store = newStore();
  clock = START;
  store.now = () => clock;
  owner = await addUser(store, "owner");
  cashier = await addUser(store, "cashier");
  customer = await addCustomer(store, { name: "Rental Customer" });
  drill = await addItem(store, { sku: "DRILL-10", name: "Heavy Drill", sale_price: cents(80), rent_daily_rate: cents(10), rent_weekly_rate: cents(50) });
  mix = await addItem(store, { sku: "MIX-1", name: "Concrete Mix", sale_price: cents(25), can_rent: false });
});
afterEach(() => store.close());

const rent = (quantity: number, more: Partial<NewRental> = {}) =>
  createRental(store, { customerId: customer._id, items: [{ itemId: drill._id, quantity }], rentedOutAt: START, dueAt: day(30), by: owner._id, ...more });
const read = async (rental: Rental) => (await store.col("rentals").findOne({ _id: rental._id })) as Rental;
const bill = async (rental: Rental, now = clock) => {
  const { billed, paid, balance, items_out, status, running_charge } = summarize(await read(rental), now);
  return { billed: showMoney(billed), paid: showMoney(paid), balance: showMoney(balance), out: items_out, status, running: showMoney(running_charge) };
};
const lines = (rental: Rental, quantity: number, more = {}) => [{ rentalItemId: rental.items[0]?.id ?? 0, quantity, ...more }];
const stockOf = async (item: Item) => (await store.col("items").findOne({ _id: item._id }))?.stock_on_hand;
const income = async (at: Date) => {
  const { today } = await getIncome(store, at);
  return [showMoney(today.rental), showMoney(today.sales)];
};
const pay = (rental: Rental, amount: string) => recordPayment(store, rental._id, { amount: cents(amount), method: "cash", by: owner._id });

test("tools that come back in parts are each charged for their whole time out", async () => {
  drill = await addItem(store, { sku: "DAILY", name: "Daily", sale_price: cents(80), rent_daily_rate: cents(10) });
  const rental = await rent(10);
  const comeBack = (quantity: number, at: Date) => recordReturn(store, rental._id, { lines: lines(rental, quantity), at, by: owner._id });
  const first = await comeBack(5, day(2));
  expect([first.lines[0]?.days_charged, first.lines[0]?.charge]).toEqual([2, cents(100)]);
  expect(await bill(rental, day(3))).toEqual({ billed: "100.00", paid: "0.00", balance: "100.00", out: 5, status: "partially_returned", running: "150.00" });
  expect(await stockOf(drill)).toBe(5);
  await pay(rental, "100");
  expect((await bill(rental)).status).toBe("partially_returned");
  expect((await comeBack(3, day(4))).lines[0]?.charge).toBe(cents(120));
  expect((await comeBack(2, day(6))).lines[0]?.charge).toBe(cents(120));
  expect(await bill(rental)).toMatchObject({ billed: "340.00", balance: "240.00", out: 0, status: "returned_unpaid" });
  await pay(rental, "240");
  expect(await bill(rental)).toMatchObject({ paid: "340.00", balance: "0.00", status: "paid" });
  expect(await stockOf(drill)).toBe(10);
});

test("days are charged once started, and the weekly rate is for the whole time out", async () => {
  const rental = await rent(4);
  const comeBack = (at: Date) => recordReturn(store, rental._id, { lines: lines(rental, 1), at, by: owner._id });
  for (const hours of [3, 6]) expect((await comeBack(day(1, hours))).lines[0]).toMatchObject({ days_charged: 2, charge: cents(20) });
  expect((await comeBack(day(7))).lines[0]?.charge).toBe(cents(50));
  await expect(comeBack(day(6))).rejects.toThrow("before a previous return");
  await expect(recordReturn(store, rental._id, { lines: lines(rental, 2), at: day(8), by: owner._id })).rejects.toThrow("only 1 still out");
});

test("damaged tools are charged and not put back in stock", async () => {
  const rental = await rent(10);
  const event = await recordReturn(store, rental._id, { lines: lines(rental, 2, { condition: "damaged", damageCharge: cents(15) }), at: day(2), by: owner._id });
  expect(await bill(rental)).toMatchObject({ billed: "55.00", out: 8 });
  expect(await stockOf(drill)).toBe(0);
  expect(await store.col("stock_movements").findOne({ ref_type: "rental_return", ref_id: event.id })).toMatchObject({ reason: "damage", quantity_delta: 0 });
});

test("only the owner can void, and must say why", async () => {
  const rental = await rent(4);
  const event = await recordReturn(store, rental._id, { lines: lines(rental, 4), at: day(2), by: owner._id });
  await pay(rental, "80");
  const payment = await store.col("payments").findOne({ rental_id: rental._id });
  const id = payment?._id ?? 0;
  await expect(voidPayment(store, id, { reason: "mistake", user: cashier })).rejects.toThrow("only the owner");
  await expect(voidReturn(store, event.id, { reason: "mistake", user: cashier })).rejects.toThrow("only the owner");
  await expect(voidPayment(store, id, { reason: " ", user: owner })).rejects.toThrow("reason is required");
  await voidPayment(store, id, { reason: "duplicate", user: owner });
  expect(await bill(rental)).toMatchObject({ paid: "0.00", balance: "80.00" });
  await voidReturn(store, event.id, { reason: "wrong item", user: owner });
  expect(await bill(rental)).toMatchObject({ billed: "0.00", out: 4, status: "active" });
  expect(await stockOf(drill)).toBe(6);
});

test("a rental is overdue only with a due date and tools out", async () => {
  const [late, open, onTime] = [await rent(2, { dueAt: day(3) }), await rent(1, { dueAt: null }), await rent(1, { dueAt: day(10) })];
  const at = day(6, 1);
  const overdue = async (rental: Rental) => {
    const { overdue: is, overdue_days: days } = summarize(await read(rental), at);
    return [is, days];
  };
  expect([await overdue(late), await overdue(open), await overdue(onTime)]).toEqual([[true, 3], [false, 0], [false, 0]]);
  await recordReturn(store, late._id, { lines: lines(late, 2), at: day(4), by: owner._id });
  expect(await overdue(late)).toEqual([false, 0]);
});

describe("income", () => {
  test("follows the shop's day and leaves out voids", async () => {
    const sell = async (at: string) => {
      clock = new Date(at);
      return createSale(store, { customerId: null, items: [{ itemId: mix._id, quantity: 1 }], method: "cash", by: owner._id });
    };
    await sell("2026-12-19T18:29:00Z"); // Saturday, 23:59 in the shop.
    await sell("2026-12-19T18:30:00Z"); // Sunday, 00:00.
    await sell("2026-12-20T18:30:00Z"); // Monday: next week.
    const wrong = await sell("2026-12-19T12:00:00Z");
    const payment = await store.col("payments").findOne({ sale_id: wrong._id });
    await voidPayment(store, payment?._id ?? 0, { reason: "x", user: owner });
    const report = await getIncome(store, new Date("2026-12-19T15:00:00Z"));
    expect([report.today.date, showMoney(report.today.total), showMoney(totalOf(report.week).total)]).toEqual(["2026-12-19", "25.00", "50.00"]);
    expect(report.week.map((row) => row.date)).toEqual(["14", "15", "16", "17", "18", "19", "20"].map((date) => `2026-12-${date}`));
    const next = await getIncome(store, new Date("2026-12-21T04:00:00Z"));
    expect([showMoney(next.today.total), showMoney(next.yesterday), showMoney(next.lastWeekSoFar)]).toEqual(["25.00", "25.00", "0.00"]);
  });

  test("a deposit counts only once it is put towards the bill", async () => {
    const rental = await rent(1);
    const hold = () => recordDeposit(store, rental._id, { amount: cents(20), method: "cash", at: START, by: owner._id });
    await refundDeposit(store, (await hold())._id, { reason: "Cancelled", by: owner._id });
    const held = await hold();
    expect(await income(START)).toEqual(["0.00", "0.00"]);
    await settleDeposits(store, rental._id, owner._id);
    expect((await bill(rental)).paid).toBe("0.00");
    await applyDeposit(store, held._id, { amount: cents(20), at: START, by: owner._id });
    expect(await income(START)).toEqual(["20.00", "0.00"]);
  });

  test("a return uses the deposit and gives back the rest, counted on that day", async () => {
    const rental = await rent(1, { deposit: { amount: cents(50), method: "cash" } });
    await recordReturn(store, rental._id, { lines: lines(rental, 1), at: day(2), by: owner._id });
    expect(await bill(rental)).toMatchObject({ billed: "20.00", paid: "20.00", balance: "0.00", status: "paid" });
    const refunds = await store.col("payments").find({ kind: "deposit_refund" }).toArray();
    expect(refunds.map((row) => showMoney(row.amount))).toEqual(["-30.00"]);
    expect([await income(START), await income(day(2))]).toEqual([["0.00", "0.00"], ["20.00", "0.00"]]);
  });

  test("a payment covers goods first, then rent, and both parts are voided together", async () => {
    const rental = await rent(1, { saleLines: [{ itemId: mix._id, quantity: 2 }] });
    await recordReturn(store, rental._id, { lines: lines(rental, 1), at: day(2), by: owner._id });
    clock = day(2);
    await pay(rental, "70");
    const parts = await store.col("payments").find({ rental_id: rental._id }).sort({ _id: 1 }).toArray();
    expect(parts.map((row) => [row.department, showMoney(row.amount), row.group_id])).toEqual([["sales", "50.00", parts[0]?._id], ["rental", "20.00", parts[0]?._id]]);
    expect(await income(day(2))).toEqual(["20.00", "50.00"]);
    await voidPayment(store, parts[1]?._id ?? 0, { reason: "reversed", user: owner });
    expect(await bill(rental)).toMatchObject({ balance: "70.00", status: "returned_unpaid" });
  });
});

describe("two PCs at the same moment", () => {
  let second: Store;
  beforeEach(() => {
    second = otherPc(store);
    second.now = () => clock;
  });
  afterEach(() => second.close());
  const settled = async (work: Promise<unknown>[]) => (await Promise.allSettled(work)).map((result) => (result.status === "fulfilled" ? "saved" : String(result.reason.message)));
  const sell = (on: Store, quantity: number, method = "cash") =>
    createSale(on, { customerId: customer._id, items: [{ itemId: mix._id, quantity }], method, by: owner._id });

  test("the last items are sold once", async () => {
    expect((await settled([sell(store, 10), sell(second, 10)])).sort()).toEqual(["insufficient stock for Concrete Mix", "saved"]);
    expect(await stockOf(mix)).toBe(0);
    expect(await store.col("stock_movements").countDocuments()).toBe(1);
  });

  test("invoice numbers have no gaps and no doubles", async () => {
    const made = await Promise.all(Array.from({ length: 8 }, (_, n) => sell(n % 2 ? store : second, 1)));
    expect(made.map((sale) => sale.invoice_no).sort()).toEqual(Array.from({ length: 8 }, (_, n) => `S-2026-000${n + 1}`));
    expect(await stockOf(mix)).toBe(2);
  });

  test("the same balance is paid once", async () => {
    const sale = await sell(store, 2, "credit");
    const paySale = (on: Store) => recordSalePayment(on, sale._id, { amount: cents(50), method: "cash", by: owner._id });
    expect((await settled([paySale(store), paySale(second)])).sort()).toEqual(["payment exceeds balance of 0.00", "saved"]);
  });

  test("the same credit is given back once", async () => {
    const rental = await rent(1);
    await pay(rental, "100");
    await recordReturn(store, rental._id, { lines: lines(rental, 1), at: day(1), by: owner._id });
    const refund = (on: Store) => refundCredit(on, rental._id, { method: "cash", by: owner._id });
    expect((await settled([refund(store), refund(second)])).sort()).toEqual(["saved", "there is no credit to give back"]);
    expect(await bill(rental)).toMatchObject({ paid: "10.00", balance: "0.00" });
  });

  test("the same tool comes back once", async () => {
    const rental = await rent(1);
    const comeBack = (on: Store) => recordReturn(on, rental._id, { lines: lines(rental, 1), at: day(1), by: owner._id });
    expect((await settled([comeBack(store), comeBack(second)])).filter((result) => result === "saved")).toHaveLength(1);
    expect(await stockOf(drill)).toBe(10);
  });
});

test("an app older than the data does not write to it", async () => {
  await store.counters.updateOne({ _id: "main" }, { $set: { data_version: 99 } });
  await expect(rent(1)).rejects.toThrow("too old");
  expect(await store.col("rentals").countDocuments()).toBe(0);
});
