/** The owner's reports. Each is a table with totals, worked out on request; the screen, the paper and the CSV file all show the same one. */
import type { Filter } from "mongodb";

import type { Store } from "../db/store.js";
import { BILL_KINDS, type Customer, type Payment, type Rental, type RentalStatus, type Sale } from "../db/types.js";
import { RuleError } from "../errors.js";
import { type Cents, max, sum, ZERO } from "../money.js";
import { DAY, parseTime } from "../time.js";
import { displayName } from "./customers.js";
import { isFromDeposit, moneyByMethod, takingsByDay, totalOf } from "./dashboard.js";
import { byName } from "./inventory.js";
import { summarize } from "./rentals.js";

/** "date" is a plain shop date such as "2026-12-31"; "time" is a moment. */
export type CellType = "text" | "money" | "count" | "date" | "time";
export type Cell = string | number | Cents | Date | null;
export interface Column {
  label: string;
  type: CellType;
  /** Only in the file: there is no room for it on the screen or on paper. */
  csvOnly: boolean;
}
export interface Link {
  area: "sales" | "rentals" | "inventory";
  id: string;
}
export interface Report {
  columns: Column[];
  rows: { link: Link | null; cells: Cell[] }[];
  totals: { label: string; type: CellType; value: Cell }[];
  /** What the figures leave out or count differently, in words. */
  notes: string[];
}

// ---- the period ----------------------------------------------------------------------------------------------------

const MAX_DAYS = 366;

/** Whole days in the shop. `end` is the midnight after the last one. */
export interface Period {
  from: string;
  to: string;
  start: Date;
  end: Date;
  days: number;
}

export function readPeriod(from = "", to = ""): Period {
  const read = (field: string, text: string) => {
    const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? parseTime(text) : null;
    if (!at) throw new RuleError("Choose a first and a last day.", { [field]: "Choose a day." });
    return at;
  };
  const start = read("from", from);
  const end = new Date(read("to", to).getTime() + DAY);
  const days = Math.round((end.getTime() - start.getTime()) / DAY);
  if (days < 1) throw new RuleError("The first day must not be after the last day.");
  if (days > MAX_DAYS) throw new RuleError(`A report can cover at most ${MAX_DAYS} days.`);
  return { from, to, start, end, days };
}

const during = ({ start, end }: Period) => ({ $gte: start, $lt: end });

// ---- the tables ----------------------------------------------------------------------------------------------------

type Field<T> = [label: string, type: CellType, value: (row: T) => Cell, where?: "csvOnly"];

const table = <T>(rows: T[], fields: Field<T>[], link: (row: T) => Link | null = () => null): Pick<Report, "columns" | "rows"> => ({
  columns: fields.map(([label, type, , where]) => ({ label, type, csvOnly: where === "csvOnly" })),
  rows: rows.map((row) => ({ link: link(row), cells: fields.map(([, , value]) => value(row)) })),
});
const money = (label: string, value: Cents) => ({ label, type: "money" as const, value });
const count = (label: string, value: number) => ({ label, type: "count" as const, value });
const add = <T>(rows: T[], value: (row: T) => number) => rows.reduce((total, row) => total + value(row), 0);

const METHODS: Record<string, string> = { cash: "Cash", card: "Card", bank: "Bank transfer", credit: "Credit" };
const methodName = (method: string) => METHODS[method] ?? method;
const buyerName = (customers: Map<number, Customer>, id: number | null | undefined) => {
  const found = customers.get(id ?? -1);
  return found ? displayName(found) : "Walk-in customer";
};

const oldest = { created_at: 1, _id: 1 } as const;
const SALE_GOODS = "Goods sold on a rental invoice are not here. They are in the rentals, items and income reports.";
const AS_OF_NOW = "Paid and owed are as they stand now, not on the last day of the period.";

function saleStatus(sale: Sale) {
  if (sale.status === "cancelled") return "Cancelled";
  if (sale.balance <= ZERO) return "Paid";
  return sale.paid > ZERO ? "Part paid" : "Unpaid";
}

async function salesReport(store: Store, period: Period): Promise<Report> {
  const sales = await store.col("sales").find({ created_at: during(period) }).sort(oldest).toArray();
  const [customers, users] = await Promise.all([store.byId("customers", sales.map((row) => row.customer_id)), store.byId("users", sales.map((row) => row.created_by_id))]);
  const counted = sales.filter((row) => row.status !== "cancelled");
  const total = (field: "discount" | "total" | "paid" | "balance") => sum(counted.map((row) => row[field]));
  return {
    ...table<Sale>(
      sales,
      [
        ["Invoice", "text", (row) => row.invoice_no],
        ["Date", "time", (row) => row.created_at],
        ["Customer", "text", (row) => buyerName(customers, row.customer_id)],
        ["Method", "text", (row) => methodName(row.payment_method)],
        ["Status", "text", saleStatus],
        ["Subtotal", "money", (row) => row.subtotal, "csvOnly"],
        ["Discount", "money", (row) => row.discount, "csvOnly"],
        ["Total", "money", (row) => row.total],
        ["Paid", "money", (row) => row.paid],
        ["Owed", "money", (row) => (row.status === "cancelled" ? ZERO : row.balance)],
        ["Served by", "text", (row) => users.get(row.created_by_id)?.full_name ?? null, "csvOnly"],
        ["Note", "text", (row) => row.note, "csvOnly"],
      ],
      (row) => ({ area: "sales", id: row.public_id }),
    ),
    totals: [count("Sales", counted.length), money("Discounts", total("discount")), money("Total", total("total")), money("Paid", total("paid")), money("Owed", total("balance"))],
    notes: [AS_OF_NOW, SALE_GOODS, ...(counted.length < sales.length ? ["Cancelled sales are listed, but not in the totals."] : [])],
  };
}

async function saleItemsReport(store: Store, period: Period): Promise<Report> {
  const sales = await store.col("sales").find({ created_at: during(period), status: { $ne: "cancelled" } }).sort(oldest).toArray();
  const lines = sales.flatMap((sale) => sale.items.map((line) => ({ sale, line })));
  const [customers, items] = await Promise.all([store.byId("customers", sales.map((row) => row.customer_id)), store.byId("items", lines.map(({ line }) => line.item_id))]);
  return {
    ...table<(typeof lines)[number]>(
      lines,
      [
        ["Invoice", "text", ({ sale }) => sale.invoice_no],
        ["Date", "time", ({ sale }) => sale.created_at],
        ["Customer", "text", ({ sale }) => buyerName(customers, sale.customer_id)],
        ["Item", "text", ({ line }) => items.get(line.item_id)?.name ?? null],
        ["SKU", "text", ({ line }) => items.get(line.item_id)?.sku ?? null, "csvOnly"],
        ["Quantity", "count", ({ line }) => line.quantity],
        ["Unit price", "money", ({ line }) => line.unit_price],
        ["Amount before discount", "money", ({ line }) => line.line_total],
      ],
      ({ sale }) => ({ area: "sales", id: sale.public_id }),
    ),
    totals: [
      count("Items sold", add(lines, ({ line }) => line.quantity)),
      money("Before discounts", sum(lines.map(({ line }) => line.line_total))),
      money("Discounts", sum(sales.map((sale) => sale.discount))),
      money("Total", sum(sales.map((sale) => sale.total))),
    ],
    notes: ["A discount is given on a whole sale, so the amounts of single items are before discount.", SALE_GOODS],
  };
}

const RENTAL_STATUS: Record<RentalStatus, string> = { active: "Out", partially_returned: "Partly returned", returned_unpaid: "Returned, unpaid", paid: "Paid" };

async function rentalsReport(store: Store, period: Period): Promise<Report> {
  const now = store.now();
  const found = await store.col("rentals").find({ rented_out_at: during(period) }).sort({ rented_out_at: 1, _id: 1 }).toArray();
  const [customers, users] = await Promise.all([store.byId("customers", found.map((row) => row.customer_id)), store.byId("users", found.map((row) => row.created_by_id))]);
  const rows = found.map((rental) => ({ rental, summary: summarize(rental, now) }));
  const owed = ({ summary }: (typeof rows)[number]) => max(ZERO, summary.balance);
  return {
    ...table<(typeof rows)[number]>(
      rows,
      [
        ["Invoice", "text", ({ rental }) => rental.invoice_no],
        ["Taken", "time", ({ rental }) => rental.rented_out_at],
        ["Customer", "text", ({ rental }) => buyerName(customers, rental.customer_id)],
        ["Due", "time", ({ rental }) => rental.due_at, "csvOnly"],
        ["Returned", "time", ({ rental }) => rental.returned_at, "csvOnly"],
        ["Status", "text", ({ summary }) => (summary.overdue ? `${RENTAL_STATUS[summary.status]}, overdue` : RENTAL_STATUS[summary.status])],
        ["Tools out", "count", ({ summary }) => summary.items_out],
        ["Rent", "money", ({ summary }) => summary.rental_charges, "csvOnly"],
        ["Damage and loss", "money", ({ summary }) => summary.damage_charges, "csvOnly"],
        ["Goods sold", "money", ({ summary }) => summary.sale_charges, "csvOnly"],
        ["Billed", "money", ({ summary }) => summary.billed],
        ["Paid", "money", ({ summary }) => summary.paid],
        ["Owed", "money", owed],
        ["In credit", "money", ({ summary }) => summary.credit, "csvOnly"],
        ["Rent so far on tools out", "money", ({ summary }) => summary.running_charge, "csvOnly"],
        ["Recorded by", "text", ({ rental }) => users.get(rental.created_by_id)?.full_name ?? null, "csvOnly"],
        ["Note", "text", ({ rental }) => rental.note, "csvOnly"],
      ],
      ({ rental }) => ({ area: "rentals", id: rental.public_id }),
    ),
    totals: [
      count("Rentals", rows.length),
      count("Tools still out", add(rows, ({ summary }) => summary.items_out)),
      money("Billed", sum(rows.map(({ summary }) => summary.billed))),
      money("Paid", sum(rows.map(({ summary }) => summary.paid))),
      money("Owed", sum(rows.map(owed))),
    ],
    notes: ["Rent is billed when tools come back, so tools still out are not in the amounts.", AS_OF_NOW],
  };
}

const readPayments = (store: Store, period: Period) => store.col("payments").find({ voided: false, paid_at: during(period) }).sort({ paid_at: 1, _id: 1 }).toArray();

function incomeTotals(payments: Payment[], period: Period): Pick<Report, "totals" | "notes"> {
  const income = totalOf(takingsByDay(payments, period.start, period.days));
  const till = moneyByMethod(payments);
  return {
    totals: [
      money("Income from rentals", income.rental), money("Income from sales", income.sales), money("Total income", income.total),
      money("Received in cash", till.cash), money("Received by card", till.card), money("Received by bank", till.bank),
    ],
    notes: [
      "A deposit counts as income once it is put towards the bill. The received amounts have deposits in them from the day they were handed over, so the two need not match.",
      "Goods sold on a rental invoice are income from sales.",
    ],
  };
}

async function incomeReport(store: Store, period: Period): Promise<Report> {
  const payments = await readPayments(store, period);
  return {
    ...table(takingsByDay(payments, period.start, period.days), [
      ["Date", "date", (row) => row.date],
      ["Rentals", "money", (row) => row.rental],
      ["Sales", "money", (row) => row.sales],
      ["Total", "money", (row) => row.total],
    ]),
    ...incomeTotals(payments, period),
  };
}

function paymentName(row: Payment) {
  if (row.kind === "deposit_held") return "Deposit held";
  if (row.kind === "deposit_refund") return "Deposit given back";
  if (row.kind === "refund") return "Credit given back";
  return isFromDeposit(row) ? "From deposit" : "Payment";
}

async function paymentsReport(store: Store, period: Period): Promise<Report> {
  const payments = await readPayments(store, period);
  const [sales, rentals, users] = await Promise.all([
    store.byId("sales", payments.map((row) => row.sale_id)), store.byId("rentals", payments.map((row) => row.rental_id)), store.byId("users", payments.map((row) => row.created_by_id)),
  ]);
  const invoice = (row: Payment): Sale | Rental | undefined => (row.rental_id === null ? sales.get(row.sale_id ?? -1) : rentals.get(row.rental_id));
  const customers = await store.byId("customers", payments.map((row) => invoice(row)?.customer_id));
  return {
    ...table<Payment>(
      payments,
      [
        ["Paid", "time", (row) => row.paid_at],
        ["Invoice", "text", (row) => invoice(row)?.invoice_no ?? null],
        ["Customer", "text", (row) => buyerName(customers, invoice(row)?.customer_id)],
        ["Type", "text", paymentName],
        ["Method", "text", (row) => methodName(row.method)],
        ["For", "text", (row) => (row.department === "rental" ? "Rentals" : "Sales"), "csvOnly"],
        ["Amount", "money", (row) => row.amount],
        ["Counts as income", "money", (row) => (BILL_KINDS.includes(row.kind) ? row.amount : ZERO)],
        ["Reference", "text", (row) => row.reference, "csvOnly"],
        ["Paid by", "text", (row) => row.paid_by, "csvOnly"],
        ["Recorded by", "text", (row) => users.get(row.created_by_id)?.full_name ?? null, "csvOnly"],
        ["Note", "text", (row) => row.note, "csvOnly"],
      ],
      (row) => {
        const found = invoice(row);
        return found ? { area: row.rental_id === null ? "sales" : "rentals", id: found.public_id } : null;
      },
    ),
    ...incomeTotals(payments, period),
  };
}

async function itemsReport(store: Store, period: Period): Promise<Report> {
  const [sales, rentals] = await Promise.all([
    store.col("sales").find({ created_at: during(period), status: { $ne: "cancelled" } }).toArray(),
    store.col("rentals").find({ $or: [{ rented_out_at: during(period) }, { sale_lines: { $elemMatch: { created_at: during(period) } } }] } as Filter<Rental>).toArray(),
  ]);
  const within = (at: Date) => at >= period.start && at < period.end;
  const tally = new Map<number, { sold: number; value: Cents; rented: number }>();
  const row = (id: number) => {
    const found = tally.get(id) ?? { sold: 0, value: ZERO, rented: 0 };
    tally.set(id, found);
    return found;
  };
  const goods = rentals.flatMap((rental) => rental.sale_lines.filter((line) => !line.voided && within(line.created_at)));
  for (const line of [...sales.flatMap((sale) => sale.items), ...goods]) {
    const item = row(line.item_id);
    item.sold += line.quantity;
    item.value += line.line_total;
  }
  for (const line of rentals.filter((rental) => within(rental.rented_out_at)).flatMap((rental) => rental.items)) row(line.item_id).rented += line.quantity;

  const items = await store.byId("items", tally.keys());
  const rows = [...tally].map(([id, sums]) => ({ item: items.get(id), ...sums }));
  rows.sort((a, b) => (a.value < b.value ? 1 : a.value > b.value ? -1 : b.rented - a.rented || byName.compare(a.item?.name ?? "", b.item?.name ?? "")));
  return {
    ...table<(typeof rows)[number]>(
      rows,
      [
        ["Item", "text", ({ item }) => item?.name ?? null],
        ["SKU", "text", ({ item }) => item?.sku ?? null],
        ["Sold", "count", ({ sold }) => sold],
        ["Sales before discount", "money", ({ value }) => value],
        ["Rented out", "count", ({ rented }) => rented],
        ["In stock now", "count", ({ item }) => item?.stock_on_hand ?? null, "csvOnly"],
      ],
      ({ item }) => (item ? { area: "inventory", id: item.public_id } : null),
    ),
    totals: [count("Items sold", add(rows, ({ sold }) => sold)), money("Sales before discounts", sum(rows.map(({ value }) => value))), count("Tools rented out", add(rows, ({ rented }) => rented))],
    notes: ["Goods sold on rental invoices are included.", "Sales are before discount, as a discount is given on a whole sale."],
  };
}

const REPORTS: Record<string, Record<string, (store: Store, period: Period) => Promise<Report>>> = {
  sales: { "": salesReport, items: saleItemsReport },
  rentals: { "": rentalsReport },
  income: { "": incomeReport, payments: paymentsReport },
  items: { "": itemsReport },
};

/** The report with this name, or null. `view` is another way to look at the same thing, such as sales by item. */
export function findReport(kind = "", view = "") {
  const views = Object.hasOwn(REPORTS, kind) ? REPORTS[kind] : undefined;
  return (views && Object.hasOwn(views, view) && views[view]) || null;
}

export const fileName = (kind: string, view: string, { from, to }: Period) => `${[kind, view, from, "to", to].filter(Boolean).join("-")}.csv`;
