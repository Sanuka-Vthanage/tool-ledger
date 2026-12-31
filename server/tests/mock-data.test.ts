import { expect, test } from "vitest";

import { ensureAdmin } from "../src/cli/dev-admin.js";
import { seed } from "../src/cli/mock-data.js";
import { authenticate } from "../src/services/users.js";
import { summarize } from "../src/services/rentals.js";
import { newStore } from "./helpers.js";

test("mock data adds up, and is only written once", { timeout: 60_000 }, async () => {
  const store = newStore();
  await seed(store);
  const all = <K extends "items" | "sales" | "rentals" | "payments" | "stock_movements">(name: K) => store.col(name).find().toArray();
  const [items, sales, rentals, payments, movements] = [await all("items"), await all("sales"), await all("rentals"), await all("payments"), await all("stock_movements")];
  expect([items.length, rentals.length]).toEqual([19, 15]);
  for (const item of items) {
    expect(item.stock_on_hand, item.sku).toBeGreaterThanOrEqual(0);
    expect(movements.filter((row) => row.item_id === item._id).reduce((total, row) => total + row.quantity_delta, 0), item.sku).toBe(item.stock_on_hand);
  }
  for (const sale of sales) expect(sale.total - payments.filter((row) => row.sale_id === sale._id && !row.voided).reduce((total, row) => total + row.amount, 0n)).toBe(sale.balance);
  for (const rental of rentals) expect(summarize(rental, new Date()), rental.invoice_no).toMatchObject({ billed: rental.billed, balance: rental.balance, items_out: rental.items_out, status: rental.status });
  expect(new Set(rentals.map((row) => row.status))).toEqual(new Set(["active", "partially_returned", "returned_unpaid", "paid"]));
  await expect(seed(store)).rejects.toThrow("already has records");
  await ensureAdmin(store);
  expect((await authenticate(store, "admin", "admin@1234"))?.role).toBe("owner");
  await store.close();
});
