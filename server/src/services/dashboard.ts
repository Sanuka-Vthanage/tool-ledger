/** What the dashboard shows. All of it is worked out on request; nothing is stored. */
import type { Filter } from "mongodb";

import type { Store } from "../db/store.js";
import { BILL_KINDS, type Customer, type Item, type Payment, type Rental, type Sale } from "../db/types.js";
import { type Cents, max, sum, ZERO } from "../money.js";
import { DAY, shopDate, shopDayStart, shopWeekday } from "../time.js";
import { byName } from "./inventory.js";
import { openRentals, overdueRentals, type RentalSummary, summarize } from "./rentals.js";
import { unpaidSales } from "./sales.js";

const DUE_SOON = 7 * DAY;
const POPULAR = 30 * DAY;

export interface DayTakings {
  date: string;
  rental: Cents;
  sales: Cents;
  total: Cents;
}

const weekStart = (at: Date) => new Date(shopDayStart(at).getTime() - shopWeekday(at) * DAY);

/** Income of each of `days` days, the first starting at `start`. Deposits count once they are put towards the bill. */
export function takingsByDay(payments: Payment[], start: Date, days: number): DayTakings[] {
  // Refunds are negative and lower the day they were given.
  const byDate = Map.groupBy(payments.filter((row) => !row.voided && BILL_KINDS.includes(row.kind)), (row) => shopDate(row.paid_at));
  return Array.from({ length: days }, (_, day) => {
    const date = shopDate(new Date(start.getTime() + day * DAY));
    const income = byDate.get(date) ?? [];
    const of = (department: string) => sum(income.filter((row) => row.department === department).map((row) => row.amount));
    const [rental, sales] = [of("rental"), of("sales")];
    return { date, rental, sales, total: rental + sales };
  });
}

/** Income of the shop's week around `at`, Monday first. */
export const weekTakings = (payments: Payment[], at: Date) => takingsByDay(payments, weekStart(at), 7);

export const totalOf = (days: DayTakings[]) => ({
  rental: sum(days.map((day) => day.rental)), sales: sum(days.map((day) => day.sales)), total: sum(days.map((day) => day.total)),
});

/** Money that changed hands by method. Unlike income it has deposits in it, held and given back. */
export function moneyByMethod(payments: Payment[]) {
  // A deposit put towards the bill was received when it was first held.
  const moved = payments.filter((row) => !row.voided && !isFromDeposit(row));
  const by = (method: string) => sum(moved.filter((row) => row.method === method).map((row) => row.amount));
  return { cash: by("cash"), card: by("card"), bank: by("bank") };
}
export const isFromDeposit = (row: Payment) => row.kind === "payment" && row.source_payment_id !== null;

export async function getIncome(store: Store, now = store.now()) {
  const from = new Date(weekStart(now).getTime() - 7 * DAY);
  const payments = await store.col("payments").find({ voided: false, paid_at: { $gte: from, $lt: new Date(from.getTime() + 14 * DAY) } }).toArray();
  const week = weekTakings(payments, now);
  const lastWeek = weekTakings(payments, new Date(now.getTime() - 7 * DAY));
  const all = [...lastWeek, ...week];
  const on = (at: Date): DayTakings => all.find((day) => day.date === shopDate(at)) ?? { date: shopDate(at), rental: ZERO, sales: ZERO, total: ZERO };
  return {
    today: on(now),
    week,
    yesterday: on(new Date(now.getTime() - DAY)).total,
    /** Up to the same weekday, to set this week against. */
    lastWeekSoFar: totalOf(lastWeek.slice(0, shopWeekday(now) + 1)).total,
    till: moneyByMethod(payments.filter((row) => shopDate(row.paid_at) === shopDate(now))),
  };
}

export interface OpenRental {
  rental: Rental;
  summary: RentalSummary;
}

export async function getPopular(store: Store, now: Date, limit = 5): Promise<{ item: Item; taken: number }[]> {
  const rows = await store
    .col("rentals")
    .aggregate<{ taken: number; item: Item }>([
      { $match: { rented_out_at: { $gte: new Date(now.getTime() - POPULAR) } } },
      { $unwind: "$items" },
      { $group: { _id: "$items.item_id", taken: { $sum: "$items.quantity" } } },
      { $lookup: { from: "items", localField: "_id", foreignField: "_id", as: "item" } },
      { $unwind: "$item" },
      { $sort: { taken: -1, "item.name": 1 } },
      { $limit: limit },
    ])
    .toArray();
  return rows.map(({ item, taken }) => ({ item, taken: Number(taken) }));
}

/** Goods for sale at or below their own low stock level. Tools only for rent are left out: they come back. */
export const getLowStock = (store: Store, limit = 6) =>
  store.col("items").find({ active: true, can_sell: true, $expr: { $lte: ["$stock_on_hand", "$low_stock_level"] } }).sort({ stock_on_hand: 1, name: 1 }).limit(limit).toArray();

export interface Event {
  kind: string;
  at: Date;
  area: "rentals" | "sales";
  record: Rental | Sale;
  amount: Cents | null;
  byId: number;
}

/** The latest things done, newest first, from the parts of the shop the viewer may open. */
async function getActivity(store: Store, see: { rentals: boolean; sales: boolean }, limit = 8): Promise<Event[]> {
  const latest = { created_at: -1, _id: -1 } as const;
  const areas: Filter<Payment>[] = [...(see.rentals ? [{ rental_id: { $ne: null } }] : []), ...(see.sales ? [{ sale_id: { $ne: null } }] : [])];
  if (areas.length === 0) return [];
  const [rentals, returned, sales, payments] = await Promise.all([
    see.rentals ? store.col("rentals").find().sort(latest).limit(limit).toArray() : [],
    // More than are shown, as some of their returns can be voided.
    see.rentals ? store.col("rentals").find({ returns: { $elemMatch: { voided: false } } }).sort({ "returns.created_at": -1 }).limit(limit * 2).toArray() : [],
    see.sales ? store.col("sales").find().sort(latest).limit(limit).toArray() : [],
    // One payment can be saved in two parts, for rent and for goods, so twice as many are read and joined up.
    // Money taken at the counter is already in the line of the sale itself.
    store
      .col("payments")
      .find({ $and: [{ $or: areas }, { $or: [{ kind: { $ne: "payment" } }, { source_payment_id: null }] }], voided: false, with_sale: false, amount: { $ne: 0n } })
      .sort(latest)
      .limit(limit * 2)
      .toArray(),
  ]);
  const events: Event[] = [
    ...rentals.map((row): Event => ({ kind: "rental", at: row.created_at, area: "rentals", record: row, amount: null, byId: row.created_by_id })),
    ...returned.flatMap((row) =>
      row.returns.filter((event) => !event.voided).map((event): Event => ({ kind: "return", at: event.created_at, area: "rentals", record: row, amount: null, byId: event.created_by_id })),
    ),
    ...sales.map((row): Event => ({ kind: "sale", at: row.created_at, area: "sales", record: row, amount: row.total, byId: row.created_by_id })),
  ];
  const [rentalOf, saleOf] = await Promise.all([store.byId("rentals", payments.map((row) => row.rental_id)), store.byId("sales", payments.map((row) => row.sale_id))]);
  for (const [, parts] of Map.groupBy(payments, (row) => row.group_id ?? row._id)) {
    const first = parts.at(-1);
    const record = first && (first.rental_id !== null ? rentalOf.get(first.rental_id) : saleOf.get(first.sale_id ?? -1));
    if (first && record)
      events.push({ kind: first.kind, at: first.created_at, area: first.rental_id !== null ? "rentals" : "sales", record, amount: sum(parts.map((row) => row.amount)), byId: first.created_by_id });
  }
  return events.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
}

export async function getDashboard(store: Store, see: { rentals: boolean; sales: boolean }) {
  const now = store.now();
  const [income, rentals, sales, popular, lowStock, activity] = await Promise.all([
    getIncome(store, now),
    store.col("rentals").find(openRentals).sort({ _id: 1 }).toArray(),
    store.col("sales").find(unpaidSales).toArray(),
    getPopular(store, now),
    getLowStock(store),
    getActivity(store, see),
  ]);
  const open: OpenRental[] = rentals.map((rental) => ({ rental, summary: summarize(rental, now) }));
  const overdue = open.filter(({ summary }) => summary.overdue).sort((a, b) => b.summary.overdue_days - a.summary.overdue_days);
  const dueSoon = open
    .filter(({ rental, summary }) => summary.items_out > 0 && rental.due_at !== null && rental.due_at >= now && rental.due_at.getTime() <= now.getTime() + DUE_SOON)
    .sort((a, b) => Number(a.rental.due_at) - Number(b.rental.due_at));
  const owedBy = new Map<number, Cents>();
  const owes = (customerId: number | null, amount: Cents) => {
    if (customerId !== null && amount > ZERO) owedBy.set(customerId, (owedBy.get(customerId) ?? ZERO) + amount);
  };
  for (const { rental, summary } of open) owes(rental.customer_id, summary.balance);
  for (const sale of sales) owes(sale.customer_id, sale.balance);
  const owing = [...owedBy].sort(([, a], [, b]) => (a < b ? 1 : a > b ? -1 : 0)).slice(0, 6);
  const balances = (rows: OpenRental[]) => sum(rows.map(({ summary }) => max(ZERO, summary.balance)));

  const [customers, users] = await Promise.all([
    store.byId("customers", [...open.map(({ rental }) => rental.customer_id), ...owing.map(([id]) => id), ...activity.map((event) => event.record.customer_id)]),
    store.byId("users", activity.map((event) => event.byId)),
  ]);
  return {
    income,
    open,
    overdue,
    dueSoon,
    owing: owing.flatMap(([id, amount]) => {
      const customer = customers.get(id);
      return customer ? [{ customer, amount }] : [];
    }),
    owed: { total: balances(open) + sum(sales.map((sale) => sale.balance)), overdue: balances(overdue) },
    popular,
    lowStock: lowStock.sort((a, b) => a.stock_on_hand - b.stock_on_hand || byName.compare(a.name, b.name)),
    activity,
    customers: customers as Map<number, Customer>,
    users,
  };
}

export const countOverdue = (store: Store) => store.col("rentals").countDocuments(overdueRentals(store.now()));
