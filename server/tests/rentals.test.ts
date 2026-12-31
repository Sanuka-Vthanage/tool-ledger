/** Rentals through the API: returns, payments, deposits, goods, credit and voids. */
import { beforeEach, describe, expect, test } from "vitest";

import { DAY, HOUR, shopYear } from "../src/time.js";
import { ago, useShop } from "./helpers.js";

const shop = useShop();
const path = () => `/rentals/${shop.rental.public_id}`;
const back = (more: object = {}) => [{ rental_item_id: shop.line, quantity: 1, ...more }];
const stock = async () => (await shop.owner.read(`/items/${shop.drill.public_id}`)).stock_on_hand;
const actions = async () => (await shop.store.col("audit_logs").find().sort({ _id: 1 }).toArray()).map((row) => row.action);

test("a new rental keeps its times, rates, goods and deposit", async () => {
  const start = new Date(Math.floor(Date.now() / 1000) * 1000 - HOUR);
  const inShop = new Date(start.getTime() + 5.5 * HOUR).toISOString().slice(0, 19);
  const body = {
    customer_id: shop.customer.public_id,
    rented_out_at: `${inShop}+05:30`,
    items: [{ item_id: shop.drill.public_id, quantity: 1 }],
    sale_lines: [{ item_id: shop.drill.public_id, quantity: 1, unit_price: "45" }],
    deposit_amount: "20",
    site_address: "Site 1",
  };
  const rental = await shop.owner.send("/rentals", body);
  expect(rental.rented_out_at).toBe(start.toISOString().replace(".000Z", "Z"));
  expect([rental.totals.sale_charges, rental.suggested_deposit, rental.deposits[0].remaining, rental.site_address]).toEqual(["45.00", "20.00", "20.00", "Site 1"]);
  expect(rental.invoice_no).toBe(`R-${shopYear(new Date())}-0002`);
  // Without an offset the time is shop time.
  expect((await shop.owner.send("/rentals", { ...body, rented_out_at: inShop, sale_lines: [] })).rented_out_at).toBe(rental.rented_out_at);
  // A later price does not change what was agreed.
  await shop.owner.send(`/items/${shop.drill.public_id}`, { name: "Test Drill", sku: "DRILL-1", rent_daily_rate: "99" }, { status: 200, method: "PUT" });
  expect((await shop.owner.read(`/rentals/${rental.id}`)).items[0].daily_rate).toBe("10.00");
});

test("mistakes in a new rental are named", async () => {
  const body = { customer_id: shop.customer.public_id, items: [{ item_id: shop.drill.public_id, quantity: 1 }], rented_out_at: new Date().toISOString() };
  expect((await shop.owner.refused("/rentals", { ...body, due_at: ago(DAY).toISOString() })).fields).toHaveProperty("due_at");
  expect((await shop.owner.refused("/rentals", { ...body, rented_out_at: "soon" })).fields).toHaveProperty("rented_out_at");
  expect((await shop.owner.refused("/rentals", { ...body, customer_id: "nobody" })).message).toBe("Customer not found.");
});

test("return, pay, then void both", async () => {
  const { owner } = shop;
  let rental = await owner.send(`${path()}/returns`, { lines: back({ condition: "ok" }), note: "back" });
  expect([rental.totals.billed, rental.totals.status]).toEqual(["20.00", "returned_unpaid"]);
  expect((await owner.refused(`${path()}/payments`, { amount: "21" })).message).toBe("Payment exceeds balance of 20.00.");
  expect((await owner.refused(`${path()}/payments`, { amount: "1", method: "credit" })).fields).toHaveProperty("method");
  rental = await owner.send(`${path()}/payments`, { amount: "20", method: "card" });
  expect(rental.totals.status).toBe("paid");
  const [payment, event] = [rental.payments[0].id, rental.returns[0].id];
  expect((await owner.refused(`/payments/${payment}/void`)).fields).toHaveProperty("reason");
  await owner.send(`/payments/${payment}/void`, { reason: "duplicate" }, { status: 204 });
  await owner.refused(`/payments/${payment}/void`, { reason: "again" });
  rental = await owner.send(`/returns/${event}/void`, { reason: "wrong item" }, { status: 200 });
  expect([rental.totals.status, rental.returns[0].void_reason, rental.totals.items_out]).toEqual(["active", "wrong item", 1]);
  expect(await stock()).toBe(4);
  expect(await actions()).toEqual(["void_payment", "void_return"]);
});

test("a visit saves both the return and the payment, or neither", async () => {
  expect((await shop.owner.refused(`${path()}/activity`, { lines: back(), amount: "999" })).message).toContain("exceeds balance");
  let rental = await shop.owner.read(path());
  expect([rental.returns, rental.payments, rental.totals.status]).toEqual([[], [], "active"]);
  expect((await shop.owner.refused(`${path()}/activity`, { lines: [], amount: "0" })).message).toBe("Nothing to record.");
  rental = await shop.owner.send(`${path()}/activity`, { lines: back(), pay_full: true });
  expect([rental.totals.paid, rental.totals.status]).toEqual(["20.00", "paid"]);
});

test("a lost tool is charged at its sale price unless told otherwise, and does not go back to stock", async () => {
  const rental = await shop.owner.send(`${path()}/returns`, { lines: back({ condition: "lost" }) });
  expect(rental.totals.damage_charges).toBe("50.00");
  expect(await stock()).toBe(4);
  await shop.owner.send(`/returns/${rental.returns[0].id}/void`, { reason: "found" }, { status: 200 });
  expect((await shop.owner.send(`${path()}/returns`, { lines: back({ condition: "lost", damage_charge: "0" }) })).totals.damage_charges).toBe("0.00");
});

test("more than is out cannot come back", async () => {
  expect((await shop.owner.refused(`${path()}/returns`, { lines: [...back(), ...back()] })).message).toBe("Cannot return 1; only 0 still out.");
  expect((await shop.owner.refused(`${path()}/returns`, { lines: back(), returned_at: ago(3 * DAY).toISOString() })).message).toContain("before rented_out_at");
  const huge = 2 ** 31;
  expect((await shop.owner.refused(`${path()}/returns`, { lines: [{ rental_item_id: huge, quantity: 1 }] })).fields).toHaveProperty(["lines.0.rental_item_id"]);
  for (const address of [`/payments/${huge}/void`, `/returns/${huge}/void`, `/deposits/${huge}/refund`]) await shop.owner.refused(address, { reason: "x" }, { status: 404 });
});

describe("deposits", () => {
  test("are held, put towards the bill, and given back", async () => {
    let rental = await shop.owner.send(`${path()}/deposits`, { amount: "30" });
    const id = rental.deposits[0].id;
    expect(rental.totals.paid).toBe("0.00");
    rental = await shop.owner.send(`/deposits/${id}/apply`, { amount: "10" }, { status: 200 });
    expect([rental.deposits[0].remaining, rental.totals.paid]).toEqual(["20.00", "10.00"]);
    expect((await shop.owner.refused(`/deposits/${id}/apply`, { amount: "20.01" })).message).toContain("remaining deposit of 20.00");
    expect((await shop.owner.refused(`/deposits/${id}/refund`)).fields).toHaveProperty("reason");
    rental = await shop.owner.send(`/deposits/${id}/refund`, { reason: "Not needed" }, { status: 200 });
    expect(rental.deposits[0].remaining).toBe("0.00");
  });

  test("a return settles them", async () => {
    await shop.owner.send(`${path()}/deposits`, { amount: "30" });
    const rental = await shop.owner.send(`${path()}/returns`, { lines: back() });
    expect(rental.totals.status).toBe("paid");
    expect(rental.payments.map((row: { kind: string; amount: string }) => [row.kind, row.amount])).toEqual([["deposit_held", "30.00"], ["payment", "20.00"], ["deposit_refund", "-10.00"]]);
  });

  test("a deposit used by hand changes the status that lists filter on", async () => {
    await shop.owner.send(`${path()}/returns`, { lines: back() });
    const rental = await shop.owner.send(`${path()}/deposits`, { amount: "20" });
    await shop.owner.send(`/deposits/${rental.deposits[0].id}/apply`, { amount: "20" }, { status: 200 });
    expect([(await shop.owner.read("/rentals?status=paid")).total, (await shop.owner.read("/rentals?status=returned_unpaid")).total]).toEqual([1, 0]);
  });

  test("a voided deposit cannot be used", async () => {
    const id = (await shop.owner.send(`${path()}/deposits`, { amount: "20" })).deposits[0].id;
    await shop.owner.send(`/payments/${id}/void`, { reason: "x" }, { status: 204 });
    expect((await shop.owner.refused(`/deposits/${id}/apply`, { amount: "1" })).message).toBe("This deposit was voided.");
  });
});

test("goods sold on a rental are owed until voided", async () => {
  const owed = async () => (await shop.owner.read(`/customers/${shop.customer.public_id}`)).outstanding_balance;
  const rental = await shop.owner.send(`${path()}/sale-lines`, { item_id: shop.drill.public_id, quantity: 2 });
  expect([rental.sale_lines[0].line_total, await owed(), await stock()]).toEqual(["100.00", "100.00", 2]);
  await shop.owner.send(`/sale-lines/${rental.sale_lines[0].id}/void`, { reason: "Mistake" }, { status: 200 });
  expect([await owed(), await stock()]).toEqual(["0.00", 4]);
  expect(await actions()).toEqual(["void_rental_sale_line"]);
});

describe("money taken before the tools are back", () => {
  // Two tools at Rs. 10 a day on their own lines, taken a day and a half ago: Rs. 20 each when returned now.
  let rental: { id: string; items: { id: number }[]; taken_by: string };
  let at: string;
  const lines = (...which: number[]) => which.map((index) => ({ rental_item_id: rental.items[index]?.id, quantity: 1 }));
  beforeEach(async () => {
    const line = { item_id: shop.drill.public_id, quantity: 1 };
    rental = await shop.owner.send("/rentals", { customer_id: shop.customer.public_id, rented_out_at: ago(1.5 * DAY).toISOString(), items: [line, line], taken_by: " Nimal " });
    at = `/rentals/${rental.id}`;
  });

  test("is used as tools come back", async () => {
    const { owner } = shop;
    const totals = async (action: string, body: object) => (await owner.send(`${at}/${action}`, body)).totals;
    expect(await totals("payments", { amount: "30" })).toMatchObject({ balance: "-30.00", credit: "30.00", status: "active" });
    expect(await totals("returns", { lines: lines(0) })).toMatchObject({ credit: "10.00", status: "partially_returned" });
    expect(await totals("returns", { lines: lines(1) })).toMatchObject({ balance: "10.00", credit: "0.00", status: "returned_unpaid" });
    expect((await owner.refused(`${at}/payments`, { amount: "10.01" })).message).toContain("exceeds balance");
    expect(await totals("payments", { amount: "10" })).toMatchObject({ status: "paid" });
  });

  test("paying in full takes only what the credit does not cover", async () => {
    await shop.owner.send(`${at}/payments`, { amount: "30" });
    const after = await shop.owner.send(`${at}/activity`, { lines: lines(0, 1), pay_full: true });
    expect(after.payments.map((row: { amount: string }) => row.amount)).toEqual(["30.00", "10.00"]);
    expect(after.totals.status).toBe("paid");
  });

  test("credit left over is given back once, and that can be voided", async () => {
    const { owner } = shop;
    const today = async () => (await owner.read("/dashboard")).today.total;
    await owner.send(`${at}/payments`, { amount: "100" });
    expect((await owner.refused(`${at}/refund-credit`)).message).toContain("every tool");
    await owner.send(`${at}/returns`, { lines: lines(0, 1) });
    const after = await owner.send(`${at}/refund-credit`, { method: "bank", reference: "88213", paid_by: "Sunil" });
    const given = after.payments.at(-1);
    expect(given).toMatchObject({ kind: "refund", amount: "-60.00", reference: "88213", paid_by: "Sunil" });
    expect(after.totals).toMatchObject({ paid: "40.00", credit: "0.00", status: "paid" });
    expect(await today()).toBe("40.00");
    expect((await owner.refused(`${at}/refund-credit`)).message).toContain("no credit");
    await owner.send(`/payments/${given.id}/void`, { reason: "not given" }, { status: 204 });
    expect((await owner.read(at)).totals.credit).toBe("60.00");
    expect(await today()).toBe("100.00");
  });

  test("is used before the deposit, and pays for goods first", async () => {
    await shop.owner.send(`${at}/deposits`, { amount: "50", paid_by: "Nimal" });
    await shop.owner.send(`${at}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
    const paid = await shop.owner.send(`${at}/payments`, { amount: "70", method: "bank", reference: "77", paid_by: "Sunil" });
    expect(paid.payments.slice(1)).toMatchObject([
      { department: "sales", amount: "50.00", reference: "77", paid_by: "Sunil" },
      { department: "rental", amount: "20.00", reference: "77", paid_by: "Sunil" },
    ]);
    // Billed 50 + 40, paid 70: the deposit covers 20 and the other 30 goes back.
    const after = await shop.owner.send(`${at}/returns`, { lines: lines(0, 1) });
    expect(after.totals).toMatchObject({ status: "paid", credit: "0.00" });
    expect(after.payments.at(-1)).toMatchObject({ kind: "deposit_refund", amount: "-30.00" });
    // Both parts of a payment are voided together.
    await shop.owner.send(`/payments/${paid.payments[2].id}/void`, { reason: "x" }, { status: 204 });
    expect((await shop.owner.read(at)).payments.filter((row: { voided: boolean }) => row.voided)).toHaveLength(2);
  });

  test("credit from voided goods is taken off sales income", async () => {
    const sold = await shop.owner.send(`${at}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
    await shop.owner.send(`${at}/payments`, { amount: "50" });
    await shop.owner.send(`${at}/activity`, { lines: lines(0, 1), pay_full: true });
    await shop.owner.send(`/sale-lines/${sold.sale_lines[0].id}/void`, { reason: "brought back" }, { status: 200 });
    await shop.owner.send(`${at}/refund-credit`);
    expect((await shop.owner.read("/dashboard")).today).toMatchObject({ rental: "40.00", sales: "0.00" });
  });

  test("who came is kept, and suggested for that customer only", async () => {
    const { owner, customer, drill } = shop;
    expect(rental.taken_by).toBe("Nimal");
    let after = await owner.send(`${at}/activity`, { lines: lines(0), pay_full: true, person: "Sunil", method: "card", reference: "A1" });
    expect([after.returns[0].returned_by, after.payments[0].paid_by, after.payments[0].reference]).toEqual(["Sunil", "Sunil", "A1"]);
    after = await owner.send(`${at}/returns`, { lines: lines(1), returned_by: "nimal" });
    expect(after.returns[1].returned_by).toBe("nimal");
    const sale = await owner.send("/sales", { customer_id: customer.public_id, payment_method: "credit", items: [{ item_id: drill.public_id, quantity: 1 }] });
    await owner.send(`/sales/${sale.id}/payments`, { amount: "5", method: "bank", paid_by: "Ruwan", reference: "B2" });
    expect(await owner.read(`/customers/${customer.public_id}/people`)).toEqual(["Ruwan", "nimal", "Sunil"]);
    const other = await owner.send("/customers", { name: "Someone else" });
    expect(await owner.read(`/customers/${other.id}/people`)).toEqual([]);
    expect((await owner.refused(`${at}/payments`, { amount: "5", paid_by: "x".repeat(121) })).fields).toHaveProperty("paid_by");
  });
});
