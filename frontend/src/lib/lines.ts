import { z } from "zod";

import { quantity } from "@/lib/forms";
import { toCents } from "@/lib/money";
import type { Item } from "@/lib/types";

/** One row of a sale or a rental as it is being typed. `price` is empty to use the item's own price. */
export type Line = { item_id: string | null; quantity: string; price: string };
export const emptyLine = (): Line => ({ item_id: null, quantity: "1", price: "" });

export const lineSchema = z.object({
  item_id: z.string().nullable().refine((id): boolean => id !== null, "Choose an item."),
  quantity,
  price: z.string().trim().refine((v) => v === "" || (toCents(v) ?? -1) >= 0, "Enter an amount."),
});

export type LineKind = "sale" | "rental";

const count = (line: Line): number => (/^\d+$/.test(line.quantity.trim()) ? Number(line.quantity) : 0);

/** What one row comes to in cents: its price (or day rate) times its quantity. */
export function lineCents(line: Line, item: Item | undefined, kind: LineKind): number {
  if (!item) return 0;
  const each = kind === "rental" ? toCents(item.rent_daily_rate) : toCents(line.price || item.sale_price);
  return (each ?? 0) * count(line);
}

export const totalCents = (lines: Line[], items: Map<string, Item>, kind: LineKind): number =>
  lines.reduce((sum, line) => sum + lineCents(line, items.get(line.item_id ?? ""), kind), 0);

/** Items asked for more often than they are in stock, counting every row on the form. */
export function shortages(lines: Line[], items: Map<string, Item>): Map<string, number> {
  const wanted = new Map<string, number>();
  for (const line of lines) if (line.item_id !== null) wanted.set(line.item_id, (wanted.get(line.item_id) ?? 0) + count(line));
  const short = new Map<string, number>();
  for (const [id, n] of wanted) {
    const stock = items.get(id)?.stock_on_hand ?? 0;
    if (n > stock) short.set(id, stock);
  }
  return short;
}
