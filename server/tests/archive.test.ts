/** Archiving, restoring and deleting for good: what goes with a record, and what may not be deleted. */
import { expect, test } from "vitest";

import { DATA_VERSION, type Store } from "../src/db/store.js";
import { cents, showMoney } from "../src/money.js";
import { archive, type Kind, restore } from "../src/services/archive.js";
import { getIncome } from "../src/services/dashboard.js";
import { dumpDatabase, restoreDatabase } from "../src/services/dump.js";
import { createSale } from "../src/services/sales.js";
import { DAY } from "../src/time.js";
import { addItem, addUser, ago, newStore, otherPc, useShop } from "./helpers.js";

const shop = useShop();
const put = (path: string) => shop.owner.send(`/archive/${path}`, {}, { status: 204 });
const back = (path: string) => shop.owner.send(`/archive/${path}/restore`, {}, { status: 204 });
const erase = (path: string) => shop.owner.send(`/archive/${path}`, undefined, { status: 204, method: "DELETE" });
const refused = async (path: string, method: "POST" | "DELETE" = "POST") => (await shop.owner.refused(`/archive/${path}`, {}, { method })).message;
const missing = (path: string, method: "GET" | "POST" | "DELETE") => shop.owner.refused(path, {}, { status: 404, method });
const listed = async () => (await shop.owner.read("/archive")).map((row: { kind: string; name: string }) => `${row.kind} ${row.name}`);
const stock = async (id = shop.drill._id) => (await shop.store.col("items").findOne({ _id: id }))?.stock_on_hand;
const income = async () => {
  const { today } = await getIncome(shop.store, new Date());
  return [showMoney(today.sales), showMoney(today.rental)];
};
const sell = (quantity: number, more = {}) =>
  shop.owner.send("/sales", { payment_method: "cash", items: [{ item_id: shop.drill.public_id, quantity }], ...more });
/** Everything about invoices, to compare before and after. */
const books = async (store: Store = shop.store) => Promise.all((["sales", "rentals", "payments"] as const).map((name) => store.col(name).find().sort({ _id: 1 }).toArray()));

test("an archived sale leaves the books, and comes back exactly as it was", async () => {
  const sale = await sell(2, { customer_id: shop.customer.public_id });
  const before = await books();
  expect([await stock(), await income()]).toEqual([2, ["100.00", "0.00"]]);
  const path = `sales/${sale.id}`;
  await put(path);
  expect([await stock(), await income()]).toEqual([4, ["0.00", "0.00"]]);
  expect((await shop.owner.read("/sales")).total).toBe(0);
  await missing(`/sales/${sale.id}`, "GET");
  await missing(`/archive/${path}`, "POST");
  expect((await shop.owner.read("/archive"))[0]).toMatchObject({ kind: "sales", id: sale.id, name: sale.invoice_no, detail: "Test Customer", total: "100.00", by: "Owner" });

  await back(path);
  expect(await books()).toEqual(before);
  expect([await stock(), await income(), await listed()]).toEqual([2, ["100.00", "0.00"], []]);
  const history = (await shop.owner.read(`/items/${shop.drill.public_id}/movements`)).items;
  expect(history.slice(0, 2).map((row: { reason: string; quantity_delta: number; ref_id: string }) => [row.reason, row.quantity_delta, row.ref_id])).toEqual([
    ["restored", -2, sale.id], ["archived", 2, sale.id],
  ]);
});

test("a sale cannot be restored when its goods are gone", async () => {
  const sale = await sell(2);
  await put(`sales/${sale.id}`);
  await sell(3);
  expect(await refused(`sales/${sale.id}/restore`)).toBe("Insufficient stock for Test Drill.");
  expect([await stock(), await listed()]).toEqual([1, [`sales ${sale.invoice_no}`]]);
});

test("only what is archived can be deleted, and then it is gone", async () => {
  const sale = await sell(1);
  await missing(`/archive/sales/${sale.id}`, "DELETE");
  await put(`sales/${sale.id}`);
  await erase(`sales/${sale.id}`);
  expect(await listed()).toEqual([]);
  await missing(`/archive/sales/${sale.id}/restore`, "POST");
  expect(await stock()).toBe(4);
  // Its number is not used again.
  expect((await sell(1)).invoice_no).not.toBe(sale.invoice_no);
});

test("an archived rental gives back what is still out and its goods, but not what was lost", async () => {
  const glue = await addItem(shop.store, { sku: "GLUE", sale_price: cents(5) });
  const saw = await addItem(shop.store, { sku: "SAW", rent_daily_rate: cents(10) });
  const rental = await shop.owner.send("/rentals", {
    customer_id: shop.customer.public_id, items: [{ item_id: saw.public_id, quantity: 4 }], sale_lines: [{ item_id: glue.public_id, quantity: 3 }],
    rented_out_at: ago(2 * DAY).toISOString(), deposit: "50",
  });
  const path = `/rentals/${rental.id}`;
  const line = rental.items[0].id;
  await shop.owner.send(`${path}/returns`, { lines: [{ rental_item_id: line, quantity: 1 }] });
  await shop.owner.send(`${path}/returns`, { lines: [{ rental_item_id: line, quantity: 1, condition: "lost" }] });
  const before = await books();
  expect([await stock(saw._id), await stock(glue._id)]).toEqual([7, 7]);
  await put(`rentals/${rental.id}`);
  expect([await stock(saw._id), await stock(glue._id), await shop.store.col("payments").countDocuments()]).toEqual([9, 10, 0]);
  await back(`rentals/${rental.id}`);
  expect([await stock(saw._id), await stock(glue._id)]).toEqual([7, 7]);
  expect(await books()).toEqual(before);
});

test("an archived customer is hidden but stays on invoices, and is deleted only when on none", async () => {
  const id = shop.customer.public_id;
  await put(`customers/${id}`);
  expect(await shop.owner.read("/customers")).toEqual([]);
  expect((await shop.owner.read(`/rentals/${shop.rental.public_id}`)).customer.display_name).toBe("Test Customer");
  expect((await shop.owner.read(`/customers/${id}`)).archived).toBe(true);
  expect((await shop.owner.refused("/sales", { customer_id: id, payment_method: "cash", items: [{ item_id: shop.drill.public_id, quantity: 1 }] })).message).toBe("Test Customer is archived.");
  expect(await refused(`customers/${id}`, "DELETE")).toContain("Test Customer is on a sale or rental");
  // Also while that rental is in the archive itself.
  await put(`rentals/${shop.rental.public_id}`);
  expect(await refused(`customers/${id}`, "DELETE")).toContain("cannot be deleted");
  await erase(`rentals/${shop.rental.public_id}`);
  await back(`customers/${id}`);
  expect(await shop.owner.read("/customers")).toHaveLength(1);
  await put(`customers/${id}`);
  await erase(`customers/${id}`);
  await missing(`/customers/${id}`, "GET");
});

test("an item is archived once all are back, and is deleted only when on no invoice", async () => {
  const drill = `items/${shop.drill.public_id}`;
  expect(await refused(drill)).toBe("1 of Test Drill is still out on rentals. Archive it once everything is back.");
  await put(`rentals/${shop.rental.public_id}`);
  await put(drill);
  expect(await shop.owner.read("/items")).toEqual([]);
  expect((await shop.owner.refused("/items", { name: "Again", sku: shop.drill.sku })).message).toContain("in the archive");
  expect(await refused(drill, "DELETE")).toContain("cannot be deleted");
  // A rental can come back while its item is still archived.
  await back(`rentals/${shop.rental.public_id}`);
  await back(drill);
  expect((await shop.owner.read(`/${drill}`)).active).toBe(true);

  const glue = await shop.owner.send("/items", { name: "Glue", stock_on_hand: 3 });
  await shop.owner.send(`/items/${glue.id}`, { ...glue, active: false }, { status: 200, method: "PUT" });
  await put(`items/${glue.id}`);
  await back(`items/${glue.id}`);
  // It was inactive before, so it still is.
  expect((await shop.owner.read(`/items/${glue.id}`)).active).toBe(false);
  await put(`items/${glue.id}`);
  await erase(`items/${glue.id}`);
  expect((await shop.owner.send("/items", { name: "Glue", sku: glue.sku })).sku).toBe(glue.sku);
});

test("an archived account cannot sign in, and is deleted only when it recorded nothing", async () => {
  const { owner, cashier, storekeeper } = shop.users;
  expect(await refused(`users/${owner._id}`)).toBe("You cannot archive your own account.");
  const till = await shop.client().signIn("cashier");
  await put(`users/${cashier._id}`);
  await till.refused("/me", {}, { status: 401, method: "GET" });
  expect((await shop.owner.read("/users")).map((row: { username: string }) => row.username)).not.toContain("cashier");
  expect((await shop.owner.refused("/users", { username: "Cashier", full_name: "New", role: "cashier", password: "long-enough" })).fields.username).toContain("archived account");
  await back(`users/${cashier._id}`);
  await till.signIn("cashier");
  await put(`users/${cashier._id}`);
  await erase(`users/${cashier._id}`);

  await (await shop.client().signIn("storekeeper")).send(`/items/${shop.drill.public_id}/adjust`, { quantity_delta: 1 }, { status: 200 });
  await put(`users/${storekeeper._id}`);
  expect(await refused(`users/${storekeeper._id}`, "DELETE")).toContain("has recorded work");
  await missing("/archive/users/999", "POST");
});

test("two PCs at the same moment", async () => {
  const other = otherPc(shop.store);
  const by = shop.users.owner._id;
  const sale = await createSale(shop.store, { customerId: null, items: [{ itemId: shop.drill._id, quantity: 2 }], method: "cash", by });
  const both = async (work: typeof archive, kind: Kind, id: string) =>
    (await Promise.allSettled([work(shop.store, kind, id, by), work(other, kind, id, by)])).map((result) => result.status).sort();
  expect(await both(archive, "sales", sale.public_id)).toEqual(["fulfilled", "rejected"]);
  expect(await stock()).toBe(4);
  expect(await both(restore, "sales", sale.public_id)).toEqual(["fulfilled", "rejected"]);
  expect(await stock()).toBe(2);
  // Two owners archive each other: one stays.
  const second = await addUser(shop.store, "owner", "second");
  await Promise.allSettled([archive(shop.store, "users", String(second._id), by), archive(other, "users", String(by), second._id)]);
  expect(await shop.store.col("users").countDocuments({ role: "owner", active: true })).toBe(1);
  await other.close();
});

test("the archive is part of a backup", async () => {
  const sale = await sell(1);
  await put(`sales/${sale.id}`);
  const copy = newStore();
  await restoreDatabase(copy, await dumpDatabase(shop.store));
  expect(await copy.col("archived_invoices").find().toArray()).toEqual(await shop.store.col("archived_invoices").find().toArray());
  await restore(copy, "sales", sale.id, shop.users.owner._id);
  expect((await books(copy))[0]).toHaveLength(1);
  await copy.close();
});

test("opening a shop with older data raises its version, which keeps older apps out", async () => {
  await shop.store.counters.updateOne({ _id: "main" }, { $set: { data_version: 1 } });
  const newer = otherPc(shop.store);
  await newer.ready();
  expect((await newer.counters.findOne({ _id: "main" }))?.data_version).toBe(DATA_VERSION);
  await newer.close();
});
