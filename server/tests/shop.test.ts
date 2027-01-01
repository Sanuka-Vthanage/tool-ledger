/** Customers, items, sales and the shop's details, through the API. */
import { describe, expect, test } from "vitest";

import { dumpDatabase, restoreDatabase } from "../src/services/dump.js";
import { MAX_DESIGN, MAX_LOGO } from "../src/services/shop.js";
import { createCustomer, displayName, normalizePhone, searchCustomers } from "../src/services/customers.js";
import { newStore, useShop } from "./helpers.js";

const shop = useShop({ shopName: "Env Shop", shopPhone: "011" });
const oneDrill = (quantity = 1) => [{ item_id: shop.drill.public_id, quantity }];

describe("customers", () => {
  test("new ones are checked, and likely mistakes are pointed out", async () => {
    const made = await shop.owner.send("/customers", { name: "New", phone: "0771234567", id_number: "ID-100" });
    expect(made.phone).toBe("+94771234567");
    expect(made.warnings).toEqual(["Possible duplicate of Test Customer (same ID number)."]);
    expect(Object.keys((await shop.owner.refused("/customers", { name: "  " })).fields).sort()).toEqual(["company_name", "name", "phone"]);
    expect((await shop.owner.refused("/customers", { name: 5 })).fields).toHaveProperty("name");
    expect((await shop.owner.refused("/customers", { name: "a\0b" })).fields).toHaveProperty("name");
  });

  test("they can be changed and found", async () => {
    await shop.owner.send(`/customers/${shop.customer.public_id}`, { name: "Renamed", company_name: "Acme" }, { status: 200, method: "PUT" });
    expect((await shop.owner.read("/customers?q=acme")).map((row: { display_name: string }) => row.display_name)).toEqual(["Renamed"]);
    expect(await shop.owner.read("/customers?q=zzz")).toEqual([]);
  });

  test("names, phone numbers and search", async () => {
    expect([normalizePhone("0771234567"), normalizePhone("+94 77 123 4567"), normalizePhone("0094771234567"), normalizePhone("94771234567")]).toEqual(Array(4).fill("+94771234567"));
    const empty = { title: null, name: null, id_number: null, address: null, phone: null, whatsapp: null, company_name: null, company_address: null, site_address: null, notes: null };
    const add = async (fields: object) => (await createCustomer(shop.store, { ...empty, ...fields })).customer;
    const doctor = await add({ title: "Dr.", name: "New Person", id_number: "AB 1234", phone: "0779998887" });
    expect(displayName(doctor)).toBe("Dr. New Person");
    expect(displayName(await add({ company_name: "Only Company" }))).toBe("Only Company");
    expect(displayName(await add({ phone: "0115550000" }))).toBe("+94115550000");
    for (const text of ["new p", "ab1234", "0779998887", "999 8887"]) expect((await searchCustomers(shop.store, text)).map((row) => row._id), text).toEqual([doctor._id]);
  });

  test("the storekeeper never sees contact details", async () => {
    await shop.owner.send("/customers", { phone: "0719998887" });
    const text = (await (await shop.client().signIn("storekeeper")).call("GET", "/customers")).body;
    expect(text).toContain("Test Customer");
    for (const secret of ["555-0100", "ID-100", "9998887"]) expect(text).not.toContain(secret);
  });

  test("their money is for the owner only", async () => {
    const cashier = await shop.client().signIn("cashier");
    await cashier.send("/sales", { customer_id: shop.customer.public_id, payment_method: "credit", items: oneDrill() });
    const path = `/customers/${shop.customer.public_id}`;
    const less = await cashier.read(path);
    expect([less.outstanding_balance, less.total_business, less.credit_sales]).toEqual([null, null, []]);
    expect(less.history.every((row: { amount: unknown }) => row.amount === null)).toBe(true);
    const all = await shop.owner.read(path);
    expect([all.outstanding_balance, all.total_business, all.credit_sales[0].balance]).toEqual(["50.00", "50.00", "50.00"]);
    expect(all.history.map((row: { kind: string }) => row.kind)).toEqual(["sale", "rental"]);
    expect([all.rental_count, all.sale_count, all.active_rentals[0].running_charge]).toEqual([1, 1, "20.00"]);
  });
});

describe("items", () => {
  test("from being added to being put away", async () => {
    const keeper = await shop.client().signIn("storekeeper");
    const saw = await keeper.send("/items", { name: "Saw", sale_price: "12.50", rent_weekly_rate: "", stock_on_hand: 3 });
    expect([saw.sku, saw.sale_price, saw.rent_weekly_rate, saw.warnings]).toEqual(["ITEM-0002", "12.50", null, []]);
    const path = `/items/${saw.id}`;
    expect((await keeper.send(`${path}/adjust`, { quantity_delta: -1, department: "rental", note: "Broken" }, { status: 200 })).stock_on_hand).toBe(2);
    const history = await keeper.read(`${path}/movements`);
    expect(history.items.map((row: { quantity_delta: number; reason: string }) => [row.quantity_delta, row.reason])).toEqual([[-1, "adjustment"], [3, "opening_stock"]]);
    expect([history.total, history.items[0].created_by]).toEqual([2, "Storekeeper"]);
    expect((await keeper.refused(`${path}/adjust`, { quantity_delta: -9 })).message).toBe("Insufficient stock for Saw.");
    expect((await keeper.send(path, { ...saw, name: "Hand saw", active: false }, { status: 200, method: "PUT" })).name).toBe("Hand saw");
    expect((await keeper.refused(path, { ...saw, sku: "drill-1" }, { method: "PUT" })).message).toBe("SKU already exists: DRILL-1.");
    expect((await keeper.refused("/items", { name: "Other", sku: "Drill-1" })).message).toContain("already exists");
    expect((await keeper.send("/items", { name: "Test Drills" })).warnings).toEqual(["Similar item name exists: Test Drill (DRILL-1)"]);
  });

  test.each(["abc", "-1", "NaN", "Infinity", "1.234", "99999999999", 1.5, true, []])("%j is not an amount", async (bad) => {
    expect((await shop.owner.refused("/items", { name: "X", sale_price: bad })).fields).toHaveProperty("sale_price");
  });

  test("search takes special characters as text", async () => {
    for (const [q, found] of [["%25", 0], [".*", 0], ["drill", 1]] as const) expect(await shop.owner.read(`/items?q=${q}`)).toHaveLength(found);
    expect((await shop.owner.read("/sales?q=.*")).total).toBe(0);
    expect((await shop.owner.read("/rentals?q=%5B(")).total).toBe(0);
  });

  test("the stock history links with public ids", async () => {
    const sale = await shop.owner.send("/sales", { items: oneDrill() });
    const { items } = await shop.owner.read(`/items/${shop.drill.public_id}/movements`);
    expect(items.map((row: { ref_type: string; ref_id: string }) => [row.ref_type, row.ref_id])).toEqual([["sale", sale.id], ["rental", shop.rental.public_id]]);
    expect((await shop.owner.read(`/items/${shop.drill.public_id}/movements?page=99999999999999999999`)).items).toEqual([]);
  });
});

describe("sales", () => {
  test("a cash sale is paid and moves stock", async () => {
    const sale = await shop.owner.send("/sales", { items: oneDrill(2), discount: "10", payment_method: "card", reference: "4411" });
    expect([sale.subtotal, sale.discount, sale.total, sale.balance]).toEqual(["100.00", "10.00", "90.00", "0.00"]);
    expect(sale.payments.map((row: { amount: string; reference: string }) => [row.amount, row.reference])).toEqual([["90.00", "4411"]]);
    expect(sale.invoice_no).toMatch(/^S-\d{4}-0001$/);
    expect((await shop.owner.read(`/items/${shop.drill.public_id}`)).stock_on_hand).toBe(2);
    const listed = await shop.owner.read("/sales?page_size=1");
    expect([listed.total, listed.items[0].invoice_no]).toEqual([1, sale.invoice_no]);
  });

  test("mistakes name the line, and nothing is saved", async () => {
    expect((await shop.owner.refused("/sales", { items: [] })).fields).toHaveProperty("items");
    expect((await shop.owner.refused("/sales", { items: oneDrill(0) })).fields).toHaveProperty(["items.0.quantity"]);
    expect((await shop.owner.refused("/sales", { items: [...oneDrill(1), ...oneDrill(4)] })).message).toBe("Insufficient stock for Test Drill.");
    expect((await shop.owner.read("/sales")).total).toBe(0);
    expect((await shop.owner.read(`/items/${shop.drill.public_id}`)).stock_on_hand).toBe(4);
    // The refused sale did not use up a number.
    expect((await shop.owner.send("/sales", { items: oneDrill() })).invoice_no).toMatch(/-0001$/);
  });

  test.each([1, "1", "nobody", { a: 1 }, true])("an unknown record (%j) is a field error", async (bad) => {
    const { fields } = await shop.owner.refused("/sales", { customer_id: bad, items: [{ item_id: bad, quantity: 1 }] });
    expect(fields).toEqual({ customer_id: "Customer not found.", "items.0.item_id": "Item not found." });
  });

  test("a credit sale is paid later", async () => {
    const { owner } = shop;
    expect((await owner.refused("/sales", { payment_method: "credit", items: oneDrill() })).fields).toHaveProperty("customer_id");
    const sale = await owner.send("/sales", { customer_id: shop.customer.public_id, payment_method: "credit", items: oneDrill() });
    expect([sale.balance, sale.payments]).toEqual(["50.00", []]);
    const path = `/sales/${sale.id}/payments`;
    const income = async () => (await owner.read("/dashboard")).today.sales;
    expect(await income()).toBe("0.00");
    expect((await owner.send(path, { amount: "20.00", method: "bank" })).balance).toBe("30.00");
    expect(await income()).toBe("20.00");
    expect((await owner.refused(path, { amount: "30.01" })).message).toBe("Payment exceeds balance of 30.00.");
    expect((await owner.refused(path, { amount: "0" })).fields).toHaveProperty("amount");
    expect((await owner.refused(path, { amount: "1", method: "credit" })).fields).toHaveProperty("method");
    const paid = await owner.send(path, { amount: "30.00" });
    expect(paid.balance).toBe("0.00");
    await owner.refused(path, { amount: "1" });
    await owner.send(`/payments/${paid.payments[0].id}/void`, { reason: "Typed twice" }, { status: 204 });
    expect((await owner.read(`/sales/${sale.id}`)).balance).toBe("30.00");
  });

  test("sales and rentals are found by invoice, customer and ID number", async () => {
    const sale = await shop.owner.send("/sales", { customer_id: shop.customer.public_id, items: oneDrill() });
    for (const q of [sale.invoice_no.toLowerCase(), "test cust", "id-1", "555-0100"]) expect((await shop.owner.read(`/sales?q=${encodeURIComponent(q)}`)).total, q).toBe(1);
    for (const q of [shop.rental.invoice_no, "TEST"]) expect((await shop.owner.read(`/rentals?q=${q}`)).total, q).toBe(1);
    expect((await shop.owner.read("/sales?q=nothing")).total).toBe(0);
  });

  test("an amount too large to keep is refused", async () => {
    const gold = await shop.owner.send("/items", { name: "Gold", sale_price: "9999999999.99", stock_on_hand: 5 });
    expect((await shop.owner.refused("/sales", { items: [{ item_id: gold.id, quantity: 2 }] })).message).toBe("A value is too large or not valid.");
  });
});

test("addresses use random ids", async () => {
  for (const [path, id] of [["rentals", shop.rental.public_id], ["customers", shop.customer.public_id], ["items", shop.drill.public_id]]) {
    expect(id).toMatch(/^[A-Za-z0-9]{16}$/);
    expect((await shop.owner.read(`/${path}/${id}`)).id).toBe(id);
    for (const wrong of ["1", "99999999999999999999", "a%00b", "x".repeat(500)]) await shop.owner.refused(`/${path}/${wrong}`, {}, { status: 404, method: "GET" });
  }
});

test("shop details come from the settings file until they are saved", async () => {
  expect(await shop.owner.read("/shop")).toEqual({ name: "Env Shop", address: null, phone: "011" });
  const saved = { name: "Perera Tools", address: "1 Galle Road\nColombo", phone: null };
  for (let n = 0; n < 2; n++) expect(await shop.owner.send("/shop", { ...saved, phone: " " }, { status: 200, method: "PUT" })).toEqual(saved);
  expect(await shop.owner.read("/shop")).toEqual(saved);
  expect(await shop.store.col("audit_logs").countDocuments({ action: "update_shop" })).toBe(2);
  for (const name of [" ", "x".repeat(121)]) expect((await shop.owner.refused("/shop", { name }, { method: "PUT" })).fields).toHaveProperty("name");
});

describe("the logo and the invoice design", () => {
  const LOGO = "data:image/png;base64,iVBORw0KGgo=";
  const HTML = "<p>{{invoice_no}} SECRET-MARK</p>";
  const put = { status: 200, method: "PUT" } as const;

  test("the owner changes them, and everyone who prints can read them", async () => {
    expect(await shop.owner.read("/shop/branding")).toEqual({ logo: null, design: null });
    await shop.owner.send("/shop/logo", { logo: LOGO }, put);
    await shop.owner.send("/shop/design", { name: "mine.html", html: HTML }, put);
    const cashier = await shop.client().signIn("cashier");
    expect(await cashier.read("/shop/branding")).toEqual({ logo: LOGO, design: { name: "mine.html", html: HTML, active: true, uploaded_at: expect.any(String) } });
    for (const path of ["/shop/logo", "/shop/design", "/shop/design/active"]) await cashier.refused(path, {}, { status: 403, method: "PUT" });
    await cashier.refused("/shop/design/remove", {}, { status: 403 });

    expect((await shop.owner.send("/shop/design/active", { active: false }, put)).design).toMatchObject({ active: false, html: HTML });
    expect(await shop.owner.send("/shop/design/remove", {}, { status: 200 })).toEqual({ logo: LOGO, design: null });
    expect((await shop.owner.refused("/shop/design/active", { active: true }, { method: "PUT" })).message).toContain("Upload one first");
    expect((await shop.owner.send("/shop/logo", { logo: null }, put)).logo).toBeNull();
    expect(JSON.stringify(await shop.store.col("audit_logs").find().toArray(), (_, value: unknown) => (typeof value === "bigint" ? String(value) : value))).not.toMatch(/SECRET-MARK|iVBOR/);
  });

  test("they and the shop details do not overwrite each other, and a backup holds them", async () => {
    await shop.owner.send("/shop/design", { name: "mine.html", html: HTML }, put);
    expect(await shop.owner.read("/shop")).toEqual({ name: "Env Shop", address: null, phone: "011" });
    await shop.owner.send("/shop/logo", { logo: LOGO }, put);
    await shop.owner.send("/shop", { name: "Perera Tools" }, put);
    expect(await shop.owner.read("/shop")).toEqual({ name: "Perera Tools", address: null, phone: null });
    expect(await shop.owner.read("/shop/branding")).toMatchObject({ logo: LOGO, design: { html: HTML } });
    const copy = newStore();
    await restoreDatabase(copy, await dumpDatabase(shop.store));
    expect(await copy.col("shop_details").find().toArray()).toEqual(await shop.store.col("shop_details").find().toArray());
    await copy.close();
  });

  test("what is not a small picture or file is refused", async () => {
    for (const logo of ["https://example.com/a.png", "data:image/svg+xml;base64,AAAA", 'data:image/png;base64,AA"onerror=', `data:image/png;base64,${"A".repeat(MAX_LOGO)}`, 5])
      expect((await shop.owner.refused("/shop/logo", { logo }, { method: "PUT" })).fields).toHaveProperty("logo");
    for (const html of ["", 5, "x".repeat(MAX_DESIGN + 1)]) expect((await shop.owner.refused("/shop/design", { name: "a", html }, { method: "PUT" })).fields).toHaveProperty("html");
    await shop.owner.send("/shop/design", { name: "a", html: '"'.repeat(MAX_DESIGN) }, put);
  });
});
