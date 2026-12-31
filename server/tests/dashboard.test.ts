import { expect, test } from "vitest";

import { DAY, HOUR } from "../src/time.js";
import { ago, useShop } from "./helpers.js";

const shop = useShop();
const board = () => shop.owner.read("/dashboard");
const path = () => `/rentals/${shop.rental.public_id}`;
const back = () => ({ lines: [{ rental_item_id: shop.line, quantity: 1 }] });
const goods = () => [{ item_id: shop.drill.public_id, quantity: 1 }];
const due = (at: Date) => shop.store.col("rentals").updateOne({ _id: shop.rental._id }, { $set: { due_at: at } });

test("a shop without payments", async () => {
  const seen = await board();
  expect(seen).toMatchObject({ till: { cash: "0.00", card: "0.00", bank: "0.00" }, yesterday: "0.00", last_week_so_far: "0.00", owing: [] });
  expect(seen.activity.map((event: { kind: string }) => event.kind)).toEqual(["rental"]);
  expect(seen.week.daily).toHaveLength(7);
});

test("the till counts deposits once and leaves out voids", async () => {
  await shop.owner.send(`${path()}/deposits`, { amount: "30" });
  await shop.owner.send(`${path()}/payments`, { amount: "5", method: "bank" });
  const paid = await shop.owner.send(`${path()}/payments`, { amount: "7", method: "card" });
  await shop.owner.send(`/payments/${paid.payments.at(-1).id}/void`, { reason: "wrong" }, { status: 204 });
  // Billed 20, of which 5 is paid: the deposit covers 15 and the other 15 is handed back.
  await shop.owner.send(`${path()}/returns`, back());
  const seen = await board();
  expect(seen.till).toEqual({ cash: "15.00", card: "0.00", bank: "5.00" });
  expect(seen.today.total).toBe("20.00");
});

test("due soon leaves out overdue and far away", async () => {
  for (const [days, expected] of [[2, 1], [-1, 0], [9, 0]] as const) {
    await due(ago(-days * DAY));
    expect((await board()).due_soon, `${days} days`).toHaveLength(expected);
  }
});

test("overdue rentals are shown and counted", async () => {
  expect(await shop.owner.read("/dashboard/overdue-count")).toEqual({ count: 0 });
  await due(ago(DAY + HOUR));
  const seen = await board();
  expect(seen.overdue[0]).toMatchObject({ days_overdue: 1, items_out: 1, running_charge: "20.00", customer: { phone: "555-0100" } });
  expect([seen.rentals_out, seen.tools_out]).toEqual([1, 1]);
  expect(await shop.owner.read("/dashboard/overdue-count")).toEqual({ count: 1 });
  expect((await shop.owner.read("/rentals?status=overdue")).total).toBe(1);
  await shop.owner.signIn("storekeeper");
  expect((await board()).overdue[0].customer.phone).toBeNull();
});

test("what is owed adds rentals and sales, and is for the owner only", async () => {
  await shop.owner.send("/sales", { customer_id: shop.customer.public_id, payment_method: "credit", items: goods() });
  await shop.owner.send(`${path()}/returns`, back());
  const seen = await board();
  expect(seen.owing).toMatchObject([{ customer: { id: shop.customer.public_id }, amount: "70.00" }]);
  expect([seen.owed, seen.returned_unpaid]).toEqual([{ total: "70.00", overdue: "0.00" }, 1]);
  await shop.owner.signIn("cashier");
  expect((await board()).owing).toBeNull();
});

test("activity joins the parts of a payment and follows the role", async () => {
  await shop.owner.send(`${path()}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
  await shop.owner.send(`${path()}/payments`, { amount: "60" });
  await shop.owner.send("/sales", { payment_method: "cash", items: goods() });
  await shop.owner.send(`${path()}/returns`, back());
  const events = (await board()).activity.map((event: { kind: string; amount: string }) => [event.kind, event.amount]);
  expect(events).toEqual([["return", null], ["sale", "50.00"], ["payment", "60.00"], ["rental", null]]);
  for (const [role, areas] of [["cashier", ["sales"]], ["rental_clerk", ["rentals"]], ["storekeeper", []]] as const) {
    await shop.owner.signIn(role);
    expect([...new Set((await board()).activity.map((event: { area: string }) => event.area))], role).toEqual(areas);
  }
});

test("yesterday is set against today", async () => {
  await shop.owner.send(`${path()}/payments`, { amount: "12" });
  await shop.store.col("payments").updateMany({}, { $set: { paid_at: ago(DAY) } });
  const seen = await board();
  expect([seen.today.total, seen.yesterday]).toEqual(["0.00", "12.00"]);
});

test("popular tools, and each item's own low stock level", async () => {
  const { owner } = shop;
  const low = async () => (await board()).low_stock.map((row: { name: string }) => row.name);
  expect((await board()).popular).toMatchObject([{ id: shop.drill.public_id, taken: 1, stock_on_hand: 4 }]);
  expect(await low()).toEqual(["Test Drill"]);
  const cement = await owner.send("/items", { name: "Cement", sku: "CB", stock_on_hand: 40, low_stock_level: 50 });
  const nails = await owner.send("/items", { name: "Nails", sku: "NL", stock_on_hand: 6 });
  expect([cement.low_stock_level, nails.low_stock_level]).toEqual([50, 5]);
  expect(await low()).toEqual(["Test Drill", "Cement"]);
  const change = (body: object) => owner.send(`/items/${cement.id}`, { name: "Cement", sku: "CB", ...body }, { status: 200, method: "PUT" });
  expect((await change({ low_stock_level: 0 })).low_stock_level).toBe(0);
  expect(await low()).toEqual(["Test Drill"]);
  expect((await change({})).low_stock_level).toBe(0);
  expect((await owner.refused(`/items/${cement.id}`, { name: "Cement", sku: "CB", low_stock_level: -1 }, { method: "PUT" })).fields).toHaveProperty("low_stock_level");
  // A tool that is only rented comes back, so it is never listed.
  await owner.send("/items", { name: "Mixer", sku: "MX", can_sell: false });
  expect(await low()).toEqual(["Test Drill"]);
});
