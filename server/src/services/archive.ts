/**
 * Archiving, restoring and deleting records, for the owner.
 *
 * An archived sale or rental moves out of its collection, together with its payments, so that nothing counts it by
 * mistake: its stock comes back and its money leaves the income until it is restored. Customers, items and accounts stay
 * where they are and are only marked, as older invoices still show them. Only what is archived can be deleted for good.
 */
import type { Filter } from "mongodb";

import type { Store, Tx } from "../db/store.js";
import type { ArchivedInvoice, Customer, Item, Rental, Sale, User } from "../db/types.js";
import { notFound, RuleError } from "../errors.js";
import type { Cents } from "../money.js";
import { audit } from "./audit.js";
import { displayName } from "./customers.js";
import { moveStock } from "./inventory.js";
import { summarize } from "./rentals.js";

export const KINDS = ["sales", "rentals", "customers", "items", "users"] as const;
export type Kind = (typeof KINDS)[number];
type Marked = "customers" | "items" | "users";

/** How a record is named in the API: accounts by number, everything else by public id. */
const named = (kind: Marked, ref: string) => (kind === "users" ? { _id: Number(ref) } : { public_id: ref }) as Filter<Customer | Item | User>;
const nameOf = (row: Customer | Item | User) => ("full_name" in row ? row.full_name : "sku" in row ? row.name : displayName(row));
const isInvoice = (kind: Kind): kind is "sales" | "rentals" => kind === "sales" || kind === "rentals";

const log = (tx: Tx, action: string, kind: Kind, id: number, reason: string, by: number) => audit(tx, { action, type: kind.slice(0, -1), id, reason, by });

async function loadMarked(tx: Tx, kind: Marked, ref: string, archived: boolean): Promise<Customer | Item | User> {
  const [row] = (await tx.find(kind, named(kind, ref) as never)) as (Customer | Item | User)[];
  if (!row || Boolean(row.archived) !== archived) throw notFound();
  return row;
}

async function loadInvoice(tx: Tx, kind: "sales" | "rentals", ref: string): Promise<ArchivedInvoice> {
  const [row] = await tx.find("archived_invoices", { kind, "record.public_id": ref } as Filter<ArchivedInvoice>);
  if (!row) throw notFound();
  return row;
}

/**
 * Puts an invoice's goods back in stock (1) or takes them out again (-1): what was sold, and the tools still out. Tools
 * that came back damaged or lost stay out of stock.
 */
async function moveGoods(tx: Tx, kind: "sales" | "rentals", record: Sale | Rental, direction: 1 | -1, by: number) {
  const lines =
    "returns" in record
      ? [
          ...record.items.map((line) => ({ item: line.item_id, quantity: summarize(record, tx.now).remaining.get(line.id) ?? 0, department: "rental" as const })),
          ...record.sale_lines.filter((line) => !line.voided).map((line) => ({ item: line.item_id, quantity: line.quantity, department: "sales" as const })),
        ]
      : record.items.map((line) => ({ item: line.item_id, quantity: line.quantity, department: "sales" as const }));
  const items = await tx.many("items", lines.map((line) => line.item));
  for (const { item: id, quantity, department } of lines) {
    const item = items.get(id);
    if (!item) throw new RuleError("item not found");
    if (quantity === 0) continue;
    const reason = direction === 1 ? "archived" : "restored";
    moveStock(tx, item, { delta: direction * quantity, reason, department, by, ref: [kind.slice(0, -1), record._id], note: `${record.invoice_no} was ${reason}` });
  }
}

/** Why an item or an account cannot be archived right now. */
async function checkMark(tx: Tx, row: Customer | Item | User, by: number) {
  if ("full_name" in row) {
    if (row._id === by) throw new RuleError("You cannot archive your own account.");
    // Two owners could be archiving each other at the same moment.
    if (row.role === "owner" && row.active && (await tx.count("users", { role: "owner", active: true })) <= 1) throw new RuleError("This is the only active owner.");
  } else if ("sku" in row) {
    const rentals = await tx.find("rentals", { items_out: { $gt: 0 }, "items.item_id": row._id });
    const out = rentals
      .flatMap((rental) => {
        const { remaining } = summarize(rental, tx.now);
        return rental.items.filter((line) => line.item_id === row._id).map((line) => remaining.get(line.id) ?? 0);
      })
      .reduce((sum, left) => sum + left, 0);
    if (out > 0) throw new RuleError(`${out} of ${row.name} ${out === 1 ? "is" : "are"} still out on rentals. Archive it once everything is back.`);
  }
}

export async function archive(store: Store, kind: Kind, ref: string, by: number): Promise<void> {
  await store.write(async (tx) => {
    if (isInvoice(kind)) {
      const [record] = (await tx.find(kind, { public_id: ref } as never)) as (Sale | Rental)[];
      if (!record) throw notFound();
      const parent = kind === "sales" ? { sale_id: record._id } : { rental_id: record._id };
      const payments = await tx.find("payments", parent);
      await moveGoods(tx, kind, record, 1, by);
      tx.add("archived_invoices", { kind, record, payments, archived_by_id: by, archived_at: tx.now });
      tx.remove("payments", parent);
      tx.remove(kind, { _id: record._id });
      log(tx, "archive", kind, record._id, `${record.invoice_no} archived`, by);
      return;
    }
    const row = await loadMarked(tx, kind, ref, false);
    await checkMark(tx, row, by);
    row.archived = { at: tx.now, by_id: by, was_active: "active" in row ? row.active : true };
    if ("active" in row) row.active = false;
    tx.save(kind, row);
    if (kind === "users") tx.remove("user_sessions", { user_id: row._id });
    log(tx, "archive", kind, row._id, `${nameOf(row)} archived`, by);
  });
}

/** Puts a record back as it was. For a sale or a rental, its goods must still be in stock. */
export async function restore(store: Store, kind: Kind, ref: string, by: number): Promise<void> {
  await store.write(async (tx) => {
    if (isInvoice(kind)) {
      const row = await loadInvoice(tx, kind, ref);
      const { _id, ...record } = row.record;
      await moveGoods(tx, kind, row.record, -1, by);
      tx.add(kind, record as never, _id);
      for (const { _id: id, ...payment } of row.payments) tx.add("payments", payment, id);
      tx.remove("archived_invoices", { _id: row._id });
      log(tx, "restore", kind, _id, `${record.invoice_no} restored`, by);
      return;
    }
    const row = await loadMarked(tx, kind, ref, true);
    if ("active" in row) row.active = row.archived?.was_active ?? true;
    row.archived = null;
    tx.save(kind, row);
    log(tx, "restore", kind, row._id, `${nameOf(row)} restored`, by);
  });
}

/** Whether anything, archived or not, still refers to a customer, an item or an account. */
async function isUsed(tx: Tx, kind: Marked, id: number): Promise<boolean> {
  const archived = (...fields: string[]) => tx.count("archived_invoices", { $or: fields.map((field) => ({ [field]: id })) } as Filter<ArchivedInvoice>);
  if (kind === "customers")
    return (await tx.count("sales", { customer_id: id })) + (await tx.count("rentals", { customer_id: id })) + (await archived("record.customer_id")) > 0;
  if (kind === "items") {
    const live = (await tx.count("sales", { "items.item_id": id })) + (await tx.count("rentals", { $or: [{ "items.item_id": id }, { "sale_lines.item_id": id }] }));
    return live + (await archived("record.items.item_id", "record.sale_lines.item_id")) > 0;
  }
  const mine = { created_by_id: id };
  return (
    (await tx.count("sales", mine)) +
      (await tx.count("rentals", { $or: [mine, { "returns.created_by_id": id }, { "sale_lines.created_by_id": id }] })) +
      (await tx.count("payments", mine)) +
      (await tx.count("stock_movements", mine)) +
      (await tx.count("audit_logs", { ...mine, entity_type: { $ne: "user" } })) +
      (await archived("record.created_by_id", "record.returns.created_by_id", "record.sale_lines.created_by_id", "payments.created_by_id")) >
    0
  );
}

/** Deletes an archived record for good. */
export async function erase(store: Store, kind: Kind, ref: string, by: number): Promise<void> {
  await store.write(async (tx) => {
    if (isInvoice(kind)) {
      const row = await loadInvoice(tx, kind, ref);
      tx.remove("archived_invoices", { _id: row._id });
      log(tx, "delete", kind, row.record._id, `${row.record.invoice_no} deleted`, by);
      return;
    }
    const row = await loadMarked(tx, kind, ref, true);
    if (await isUsed(tx, kind, row._id)) {
      const why = kind === "users" ? "has recorded work in ToolLedger" : "is on a sale or rental, which may be archived too";
      throw new RuleError(`${nameOf(row)} ${why}, so it cannot be deleted. It can stay in the archive.`);
    }
    if (kind === "items") tx.remove("stock_movements", { item_id: row._id });
    tx.remove(kind, { _id: row._id });
    log(tx, "delete", kind, row._id, `${nameOf(row)} deleted`, by);
  });
}

export interface ArchiveEntry {
  kind: Kind;
  id: string;
  name: string;
  /** The customer of an invoice, an item's SKU, a username. */
  detail: string | null;
  total: Cents | null;
  at: Date;
  by: string | null;
}

/** Everything in the archive, the latest first. */
export async function listArchive(store: Store): Promise<ArchiveEntry[]> {
  const marked = { archived: { $ne: null } };
  const [invoices, customers, items, users] = await Promise.all([
    store.col("archived_invoices").find().toArray(),
    store.col("customers").find(marked).toArray(),
    store.col("items").find(marked).toArray(),
    store.col("users").find(marked).toArray(),
  ]);
  const [buyers, people] = await Promise.all([
    store.byId("customers", invoices.map((row) => row.record.customer_id)),
    store.byId("users", [...invoices.map((row) => row.archived_by_id), ...[...customers, ...items, ...users].map((row) => row.archived?.by_id)]),
  ]);
  const who = (id: number | undefined) => people.get(id ?? -1)?.full_name ?? null;
  const entry = (kind: Marked, row: Customer | Item | User, id: string, detail: string | null): ArchiveEntry => ({
    kind, id, name: nameOf(row), detail, total: null, at: row.archived?.at ?? row.created_at, by: who(row.archived?.by_id),
  });
  return [
    ...invoices.map(({ kind, record, archived_at, archived_by_id }): ArchiveEntry => {
      const buyer = buyers.get(record.customer_id ?? -1);
      return {
        kind, id: record.public_id, name: record.invoice_no, detail: buyer ? displayName(buyer) : "Walk-in customer",
        total: "returns" in record ? record.billed : record.total, at: archived_at, by: who(archived_by_id),
      };
    }),
    ...customers.map((row) => entry("customers", row, row.public_id, row.phone)),
    ...items.map((row) => entry("items", row, row.public_id, row.sku)),
    ...users.map((row) => entry("users", row, String(row._id), row.username)),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
}
