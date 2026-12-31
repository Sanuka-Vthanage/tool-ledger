import type { Store, Tx } from "../db/store.js";
import { newPublicId } from "../db/store.js";
import type { Department, Item, StockMovement, StockReason } from "../db/types.js";
import { RuleError } from "../errors.js";
import type { Cents } from "../money.js";

export const DEFAULT_LOW_STOCK_LEVEL = 5;

export interface ItemFields {
  sku: string | null;
  name: string;
  description: string | null;
  sale_price: Cents;
  rent_daily_rate: Cents;
  rent_weekly_rate: Cents | null;
  rent_monthly_rate: Cents | null;
  deposit_amount: Cents;
  /** Null: the usual level for a new item, and no change for an existing one. */
  low_stock_level: number | null;
  can_sell: boolean;
  can_rent: boolean;
}

/** Sorts names the way people do: "drill" next to "Drill". */
export const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

const words = (name: string) => (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/** From 0 to 1: how much of two texts is the same, by their pairs of letters. */
function likeness(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const pairs = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) pairs.set(a.slice(i, i + 2), (pairs.get(a.slice(i, i + 2)) ?? 0) + 1);
  let shared = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const left = pairs.get(b.slice(i, i + 2)) ?? 0;
    if (left > 0) {
      shared++;
      pairs.set(b.slice(i, i + 2), left - 1);
    }
  }
  return (2 * shared) / (a.length + b.length - 2);
}

function similarNames(name: string, items: Item[]): string[] {
  const wanted = words(name);
  if (!wanted) return [];
  return items
    .filter((item) => item.active && words(item.name))
    .filter((item) => {
      const other = words(item.name);
      return other.includes(wanted) || wanted.includes(other) || likeness(wanted, other) >= 0.7;
    })
    .map((item) => `Similar item name exists: ${item.name} (${item.sku})`);
}

interface Movement {
  delta: number;
  reason: StockReason;
  department: Department;
  by: number;
  ref?: [type: string, id: number | null];
  note?: string | null;
}

/** Changes an item's stock and records why. Every change of stock goes through here. */
export function moveStock(tx: Tx, item: Item, { delta, reason, department, by, ref, note }: Movement): StockMovement {
  // A tool that came back broken or lost is written down without changing the stock.
  if (delta === 0 && reason !== "damage" && reason !== "damage_void") throw new RuleError("quantity_delta cannot be zero");
  if (delta !== 0) {
    // Archiving or restoring a sale or rental also counts for an item that was put away since.
    if (!item.active && reason !== "archived" && reason !== "restored") throw new RuleError("item is inactive");
    if (item.stock_on_hand + delta < 0) throw new RuleError(`insufficient stock for ${item.name}`);
    if (item.stock_on_hand + delta > 2 ** 31 - 1) throw new RuleError("A value is too large or not valid.");
    item.stock_on_hand += delta;
    tx.save("items", item);
  }
  return tx.add("stock_movements", {
    item_id: item._id,
    quantity_delta: delta,
    reason,
    department,
    ref_type: ref?.[0] ?? null,
    ref_id: ref?.[1] ?? null,
    note: note ?? null,
    created_by_id: by,
    created_at: tx.now,
  });
}

export const skuTaken = (item: Item) => new RuleError(`SKU already exists${item.archived ? " in the archive" : ""}: ${item.sku}`);

export async function createItem(store: Store, fields: ItemFields & { stock_on_hand?: number; by: number }) {
  const { by, stock_on_hand: stock = 0, ...details } = fields;
  return store.write(async (tx) => {
    const items = await tx.find("items", {});
    const id = tx.nextId("items");
    let sku = details.sku;
    if (!sku) {
      // The number after the id's, when someone typed that one by hand.
      const taken = new Set(items.map((item) => item.sku_key));
      let number = id;
      while (taken.has(`item-${String(number).padStart(4, "0")}`)) number++;
      sku = `ITEM-${String(number).padStart(4, "0")}`;
    }
    const clash = items.find((item) => item.sku_key === sku.toLowerCase());
    if (clash) throw skuTaken(clash);
    const warnings = similarNames(details.name, items);
    const item = tx.add(
      "items",
      {
        public_id: newPublicId(),
        ...details,
        sku,
        sku_key: sku.toLowerCase(),
        stock_on_hand: 0,
        low_stock_level: details.low_stock_level ?? DEFAULT_LOW_STOCK_LEVEL,
        active: true,
        created_at: tx.now,
      },
      id,
    );
    if (stock > 0) moveStock(tx, item, { delta: stock, reason: "opening_stock", department: "sales", by, ref: ["initial_stock", id], note: "Opening stock" });
    return { item, warnings };
  });
}

/** Changes an item's details. Stock changes only through stock movements. */
export async function updateItem(store: Store, id: number, fields: ItemFields & { sku: string; active: boolean }): Promise<Item> {
  return store.write(async (tx) => {
    const key = fields.sku.toLowerCase();
    const rows = await tx.find("items", { $or: [{ _id: id }, { sku_key: key }] });
    const item = rows.find((row) => row._id === id);
    if (!item) throw new RuleError("item not found");
    if (item.archived) throw new RuleError("item is archived");
    const clash = rows.find((row) => row._id !== id);
    if (clash) throw skuTaken(clash);
    Object.assign(item, fields, { sku_key: key, low_stock_level: fields.low_stock_level ?? item.low_stock_level });
    tx.save("items", item);
    return item;
  });
}

export async function adjustStock(store: Store, input: { itemId: number; delta: number; department: Department; by: number; note?: string | null }) {
  return store.write(async (tx) => {
    const item = await tx.get("items", input.itemId);
    if (!item) throw new RuleError("item not found");
    moveStock(tx, item, { delta: input.delta, reason: "adjustment", department: input.department, by: input.by, ref: ["manual_adjustment", null], note: input.note });
    return item;
  });
}

export async function listItems(store: Store, search: string): Promise<Item[]> {
  const needle = search.trim().toLowerCase();
  const items = await store.col("items").find({ archived: null }).toArray();
  return items
    .filter((item) => item.name.toLowerCase().includes(needle) || item.sku_key.includes(needle))
    .sort((a, b) => byName.compare(a.name, b.name) || a._id - b._id);
}

/** An item's stock movements, newest first, with how many there are and the public ids of the sales and rentals behind them. */
export async function listMovements(store: Store, itemId: number, page: number, size: number) {
  const movements = store.col("stock_movements");
  const [rows, total] = await Promise.all([
    movements.find({ item_id: itemId }).sort({ _id: -1 }).skip((page - 1) * size).limit(size).toArray(),
    movements.countDocuments({ item_id: itemId }),
  ]);
  const refs = (type: string) => rows.filter((row) => row.ref_type === type).map((row) => row.ref_id);
  const [sales, rentals, users] = await Promise.all([
    store.byId("sales", refs("sale")),
    store.byId("rentals", refs("rental")),
    store.byId("users", rows.map((row) => row.created_by_id)),
  ]);
  const publicId = (row: StockMovement) => {
    if (row.ref_id === null) return null;
    return (row.ref_type === "sale" ? sales : row.ref_type === "rental" ? rentals : null)?.get(row.ref_id)?.public_id ?? null;
  };
  return { rows: rows.map((row) => ({ row, ref: publicId(row), by: users.get(row.created_by_id)?.full_name ?? null })), total };
}
