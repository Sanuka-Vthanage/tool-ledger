import { expect, test } from "vitest";

import { toCsv } from "../src/services/csv.js";
import { DAY, shopDate, shopDayStart, shopWeekday } from "../src/time.js";
import { addCustomer, addItem, ago, useShop } from "./helpers.js";

const shop = useShop();
const today = () => shopDate(new Date());
const week = () => `from=${shopDate(ago(7 * DAY))}&to=${today()}`;

interface Seen {
  columns: { label: string; csv_only: boolean }[];
  rows: { link: { area: string; id: string } | null; cells: (string | number | null)[] }[];
  totals: { label: string; value: string | number }[];
}
const read = (kind: string, period = week(), view = ""): Promise<Seen> => shop.owner.read(`/reports/${kind}?${period}&view=${view}`);
const totals = ({ totals: rows }: Seen) => Object.fromEntries(rows.map((row) => [row.label, row.value]));
const column = ({ columns, rows }: Seen, label: string) => rows.map((row) => row.cells[columns.findIndex((one) => one.label === label)]);
const sell = (more: object = {}, quantity = 1) => shop.owner.send("/sales", { payment_method: "cash", items: [{ item_id: shop.drill.public_id, quantity }], ...more });
const rental = () => `/rentals/${shop.rental.public_id}`;

test("sales: discounts, credit, part payments and cancelled sales", async () => {
  await sell({ discount: "5" }, 2);
  const credit = await sell({ payment_method: "credit", customer_id: shop.customer.public_id });
  await shop.owner.send(`/sales/${credit.id}/payments`, { amount: "20" });
  const cancelled = await sell();
  await shop.store.col("sales").updateOne({ public_id: cancelled.id }, { $set: { status: "cancelled" } });

  const seen = await read("sales");
  expect(totals(seen)).toEqual({ Sales: 2, Discounts: "5.00", Total: "145.00", Paid: "115.00", Owed: "30.00" });
  expect(column(seen, "Status")).toEqual(["Paid", "Part paid", "Cancelled"]);
  expect(column(seen, "Customer")).toEqual(["Walk-in customer", "Test Customer", "Walk-in customer"]);
  expect(seen.rows[1]?.link).toEqual({ area: "sales", id: credit.id });

  const lines = await read("sales", week(), "items");
  expect(totals(lines)).toEqual({ "Items sold": 3, "Before discounts": "150.00", Discounts: "5.00", Total: "145.00" });
  expect(column(lines, "Quantity")).toEqual([2, 1]);
});

test("a period is whole days in the shop", async () => {
  const midnight = shopDayStart(ago(3 * DAY));
  for (const at of [new Date(midnight.getTime() - 1000), midnight, new Date(midnight.getTime() + DAY - 1), new Date(midnight.getTime() + DAY)]) {
    const { id } = await sell();
    await shop.store.col("sales").updateOne({ public_id: id }, { $set: { created_at: at } });
  }
  const day = shopDate(midnight);
  expect(column(await read("sales", `from=${day}&to=${day}`), "Date")).toEqual([midnight.toISOString().replace(".000Z", "Z"), new Date(midnight.getTime() + DAY - 1).toISOString()]);
});

test("rentals: billed, paid and owed", async () => {
  await shop.owner.send(`${rental()}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
  expect(totals(await read("rentals"))).toEqual({ Rentals: 1, "Tools still out": 1, Billed: "50.00", Paid: "0.00", Owed: "50.00" });
  await shop.owner.send(`${rental()}/returns`, { lines: [{ rental_item_id: shop.line, quantity: 1 }] });
  await shop.owner.send(`${rental()}/payments`, { amount: "30" });
  const seen = await read("rentals");
  expect(totals(seen)).toEqual({ Rentals: 1, "Tools still out": 0, Billed: "70.00", Paid: "30.00", Owed: "40.00" });
  expect([column(seen, "Rent"), column(seen, "Goods sold"), column(seen, "Status")]).toEqual([["20.00"], ["50.00"], ["Returned, unpaid"]]);
  expect((await read("rentals", `from=${today()}&to=${today()}`)).rows).toHaveLength(0);
});

test("income agrees with the dashboard, day by day and payment by payment", async () => {
  await sell({ payment_method: "card", reference: "SLIP-1" });
  // Billed 20: the deposit covers it and 10 is handed back.
  await shop.owner.send(`${rental()}/deposits`, { amount: "30" });
  const paid = await shop.owner.send(`${rental()}/payments`, { amount: "7", method: "bank" });
  await shop.owner.send(`/payments/${paid.payments.at(-1).id}/void`, { reason: "wrong" }, { status: 204 });
  await shop.owner.send(`${rental()}/returns`, { lines: [{ rental_item_id: shop.line, quantity: 1 }] });

  const monday = shopDate(ago(shopWeekday(new Date()) * DAY));
  const [board, seen, payments] = [await shop.owner.read("/dashboard"), await read("income", `from=${monday}&to=${today()}`), await read("income", week(), "payments")];
  expect(totals(seen)).toEqual({
    "Income from rentals": "20.00", "Income from sales": "50.00", "Total income": "70.00", "Received in cash": "20.00", "Received by card": "50.00", "Received by bank": "0.00",
  });
  expect(totals(seen)["Total income"]).toBe(board.week.total);
  expect(column(seen, "Total").at(-1)).toBe(board.today.total);
  expect([column(seen, "Date")[0], column(seen, "Date").at(-1)]).toEqual([monday, today()]);

  expect(totals(payments)).toEqual(totals(seen));
  expect(column(payments, "Type").sort()).toEqual(["Deposit given back", "Deposit held", "From deposit", "Payment"]);
  const income = column(payments, "Counts as income").reduce<number>((total, amount) => total + Number(amount), 0);
  expect(income).toBe(70);
});

test("items: sold over the counter and on rentals, and rented out", async () => {
  await sell({ discount: "5" }, 2);
  await shop.owner.send(`${rental()}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
  const wrong = await shop.owner.send(`${rental()}/sale-lines`, { item_id: shop.drill.public_id, quantity: 1 });
  await shop.owner.send(`/sale-lines/${wrong.sale_lines.at(-1).id}/void`, { reason: "wrong" }, { status: 200 });
  await addItem(shop.store, { sku: "UNTOUCHED" });
  const seen = await read("items");
  expect(totals(seen)).toEqual({ "Items sold": 3, "Sales before discounts": "150.00", "Tools rented out": 1 });
  expect(column(seen, "Item")).toEqual(["Test Drill"]);
  // The goods were sold today, but the tool went out two days ago.
  expect(totals(await read("items", `from=${today()}&to=${today()}`))).toMatchObject({ "Items sold": 3, "Tools rented out": 0 });
});

test("an archived sale leaves every report until it is restored", async () => {
  const { id } = await sell();
  const seen = async () => [totals(await read("sales")).Total, totals(await read("income"))["Total income"], totals(await read("items"))["Items sold"]];
  expect(await seen()).toEqual(["50.00", "50.00", 1]);
  await shop.owner.send(`/archive/sales/${id}`, {}, { status: 204 });
  expect(await seen()).toEqual(["0.00", "0.00", 0]);
  await shop.owner.send(`/archive/sales/${id}/restore`, {}, { status: 204 });
  expect(await seen()).toEqual(["50.00", "50.00", 1]);
});

test("unknown reports and impossible periods are refused", async () => {
  for (const path of ["nothing", "constructor", "sales?view=nothing", "sales?view=constructor"]) await shop.owner.refused(`/reports/${path}`, {}, { method: "GET", status: 404 });
  for (const period of ["", "from=2026-12-01", "from=2026-02-30&to=2026-03-01", "from=2026-12-01T00:00&to=2026-12-02", "from=2026-12-02&to=2026-12-01", "from=2025-01-01&to=2026-12-31"])
    expect((await shop.owner.refused(`/reports/sales?${period}`, {}, { method: "GET" })).code, period).toBe("invalid");
  expect((await read("sales", "from=2024-01-01&to=2024-12-31")).rows).toEqual([]);
});

test("the CSV file has every column, and names that cannot run as formulas", async () => {
  for (const name of ["=1+1", 'Silva, "Sunil"', "නිමල් පෙරේරා"]) {
    const customer = await addCustomer(shop.store, { name });
    await sell({ customer_id: customer.public_id, note: "two\nlines" });
  }
  const response = await shop.owner.call("GET", `/reports/sales/csv?${week()}`);
  expect(response.statusCode).toBe(200);
  expect(response.headers["content-type"]).toBe("text/csv; charset=utf-8");
  expect(response.headers["content-disposition"]).toBe(`attachment; filename="sales-${shopDate(ago(7 * DAY))}-to-${today()}.csv"`);
  const [head, ...rows] = response.body.split("\r\n");
  expect(head).toBe("\uFEFFInvoice,Date,Customer,Method,Status,Subtotal,Discount,Total,Paid,Owed,Served by,Note");
  expect(rows).toHaveLength(4); // The last is the empty end of the file.
  expect(rows[0]).toMatch(new RegExp(`^S-\\d{4}-0001,${today()} \\d\\d:\\d\\d,'=1\\+1,Cash,Paid,50\\.00,0\\.00,50\\.00,50\\.00,0\\.00,Owner,"two\nlines"$`));
  expect(rows[1]).toContain(',"Silva, ""Sunil""",');
  expect(rows[2]).toContain(",නිමල් පෙරේරා,");
});

test("negative amounts stay numbers in the CSV file", () => {
  const columns = (["text", "money", "count"] as const).map((type) => ({ label: type, type, csvOnly: false }));
  expect(toCsv({ columns, rows: [{ link: null, cells: ["-5", -500n, -5] }, { link: null, cells: [null, null, null] }], totals: [], notes: [] })).toBe("\uFEFFtext,money,count\r\n'-5,-5.00,-5\r\n,,\r\n");
});
