/** Lists and single records, with what is needed to show them. Related records are read together, not one by one. */
import type { Filter } from "mongodb";

import type { Store } from "../db/store.js";
import type { Customer, Item, Payment, Rental, Sale, User } from "../db/types.js";
import { customerMatches } from "./customers.js";
import { overdueRentals } from "./rentals.js";

const newest = { created_at: -1, _id: -1 } as const;

/** Matches the invoice number, or anything about the customer. */
async function searchFilter(store: Store, search: string) {
  const needle = search.trim();
  if (!needle) return {};
  const customers = (await store.col("customers").find().toArray()).filter((row) => customerMatches(row, needle, true));
  return { $or: [{ invoice_no: { $regex: needle.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), $options: "i" } }, { customer_id: { $in: customers.map((row) => row._id) } }] };
}

export interface PageOf<T> {
  rows: T[];
  total: number;
  customers: Map<number, Customer>;
}
export interface Page {
  page: number;
  size: number;
}

async function pageOf<K extends "sales" | "rentals">(store: Store, name: K, filter: Filter<Sale> | Filter<Rental>, { page, size }: Page) {
  const col = store.db.collection<Sale | Rental>(name);
  const [rows, total] = await Promise.all([
    col.find(filter as Filter<Sale | Rental>).sort(newest).skip((page - 1) * size).limit(size).toArray(),
    col.countDocuments(filter as Filter<Sale | Rental>),
  ]);
  return { rows, total, customers: await store.byId("customers", rows.map((row) => row.customer_id)) };
}

export async function listSales(store: Store, search: string, page: Page): Promise<PageOf<Sale>> {
  return (await pageOf(store, "sales", await searchFilter(store, search), page)) as PageOf<Sale>;
}

export async function listRentals(store: Store, search: string, status: string, page: Page): Promise<PageOf<Rental>> {
  let state: Filter<Rental> = {};
  if (status === "overdue") state = overdueRentals(store.now());
  else if (status === "out") state = { items_out: { $gt: 0 } };
  else if (status) state = { status: status as Rental["status"] };
  return (await pageOf(store, "rentals", { $and: [await searchFilter(store, search), state] } as Filter<Rental>, page)) as PageOf<Rental>;
}

export interface Details<T> {
  record: T;
  payments: Payment[];
  customer: Customer | null;
  items: Map<number, Item>;
  users: Map<number, User>;
}

async function details<T extends Sale | Rental>(store: Store, record: T, payments: Payment[], itemIds: number[], userIds: number[]): Promise<Details<T>> {
  const [customers, items, users] = await Promise.all([
    store.byId("customers", [record.customer_id]),
    store.byId("items", itemIds),
    store.byId("users", [record.created_by_id, ...payments.map((row) => row.created_by_id), ...userIds]),
  ]);
  return { record, payments, customer: customers.get(record.customer_id ?? -1) ?? null, items, users };
}

export async function saleDetails(store: Store, id: number): Promise<Details<Sale> | null> {
  const [sale, payments] = await Promise.all([store.col("sales").findOne({ _id: id }), store.col("payments").find({ sale_id: id }).sort({ _id: -1 }).toArray()]);
  return sale && details(store, sale, payments, sale.items.map((line) => line.item_id), []);
}

export async function rentalDetails(store: Store, id: number): Promise<Details<Rental> | null> {
  const [rental, payments] = await Promise.all([store.col("rentals").findOne({ _id: id }), store.col("payments").find({ rental_id: id }).sort({ _id: 1 }).toArray()]);
  return (
    rental &&
    details(store, rental, payments, [...rental.items, ...rental.sale_lines].map((line) => line.item_id), [...rental.returns, ...rental.sale_lines].map((row) => row.created_by_id))
  );
}
