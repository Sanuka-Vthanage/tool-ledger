/** Turns records into JSON. Money is text with two decimals; times are ISO 8601 in UTC. */
import type { BackupRun, Customer, Item, Payment, Rental, Sale, User } from "../db/types.js";
import { type Cents, showMoney, ZERO } from "../money.js";
import type { ArchiveEntry } from "../services/archive.js";
import type { getStatus } from "../services/backups.js";
import { displayName } from "../services/customers.js";
import type { listMovements } from "../services/inventory.js";
import type { Details } from "../services/records.js";
import type { Cell, Period, Report } from "../services/reports.js";
import { depositLeft, type RentalSummary, summarize } from "../services/rentals.js";
import { showTime } from "../time.js";

export const money = <T extends Cents | null>(value: T) => (value === null ? null : showMoney(value)) as T extends null ? string | null : string;
export const when = (value: Date | null) => value && showTime(value);

export const user = (row: User) => ({ id: row._id, username: row.username, full_name: row.full_name, role: row.role, active: row.active, created_at: when(row.created_at) });

export const item = (row: Item) => ({
  id: row.public_id,
  sku: row.sku,
  name: row.name,
  description: row.description,
  sale_price: money(row.sale_price),
  rent_daily_rate: money(row.rent_daily_rate),
  rent_weekly_rate: money(row.rent_weekly_rate),
  rent_monthly_rate: money(row.rent_monthly_rate),
  deposit_amount: money(row.deposit_amount),
  stock_on_hand: row.stock_on_hand,
  low_stock_level: row.low_stock_level,
  can_sell: row.can_sell,
  can_rent: row.can_rent,
  active: row.active,
  archived: Boolean(row.archived),
  created_at: when(row.created_at),
});

export const archiveEntry = (entry: ArchiveEntry) => ({ ...entry, total: money(entry.total), at: when(entry.at) });

export const movement = ({ row, ref, by }: Awaited<ReturnType<typeof listMovements>>["rows"][number]) => ({
  id: row._id,
  quantity_delta: row.quantity_delta,
  reason: row.reason,
  department: row.department,
  ref_type: row.ref_type,
  ref_id: ref,
  note: row.note,
  created_by: by,
  created_at: when(row.created_at),
});

const seesContacts = (viewer: User) => viewer.role !== "storekeeper";

/** The customer as shown on a sale, a rental or the overdue list. */
export function customerRef(row: Customer | null | undefined, viewer: User) {
  if (!row) return null;
  const contacts = seesContacts(viewer);
  return {
    id: row.public_id,
    // Without a name or company, the display name is the phone number.
    display_name: contacts || row.name || row.company_name ? displayName(row) : `Customer #${row._id}`,
    phone: contacts ? row.phone : null,
    whatsapp: contacts ? row.whatsapp : null,
  };
}

export function customer(row: Customer, viewer: User) {
  const privately = (value: string | null) => (seesContacts(viewer) ? value : null);
  return {
    ...customerRef(row, viewer),
    title: row.title,
    name: row.name,
    company_name: row.company_name,
    id_number: privately(row.id_number),
    address: privately(row.address),
    company_address: privately(row.company_address),
    site_address: privately(row.site_address),
    notes: privately(row.notes),
    archived: Boolean(row.archived),
    created_at: when(row.created_at),
  };
}

type Names = Map<number, User>;
const nameOf = (users: Names, id: number) => users.get(id)?.full_name ?? null;

const payment = (row: Payment, users: Names) => ({
  id: row._id,
  amount: money(row.amount),
  method: row.method,
  kind: row.kind,
  department: row.department,
  paid_at: when(row.paid_at),
  paid_by: row.paid_by,
  reference: row.reference,
  note: row.note,
  from_deposit: row.source_payment_id !== null,
  voided: row.voided,
  void_reason: row.void_reason,
  created_by: nameOf(users, row.created_by_id),
});

export const saleSummary = (row: Sale, buyer: Customer | null | undefined, viewer: User) => ({
  id: row.public_id,
  invoice_no: row.invoice_no,
  customer: customerRef(buyer, viewer),
  status: row.status,
  payment_method: row.payment_method,
  total: money(row.total),
  paid: money(row.paid),
  balance: money(row.balance),
  created_at: when(row.created_at),
});

const billAddress = (row: Customer | null) => row && (row.company_address || row.address);
const named = (items: Map<number, Item>, id: number) => {
  const found = items.get(id);
  return { item_id: found?.public_id ?? null, sku: found?.sku ?? "", name: found?.name ?? "" };
};

export const sale = ({ record: row, payments, customer: buyer, items, users }: Details<Sale>, viewer: User) => ({
  ...saleSummary(row, buyer, viewer),
  subtotal: money(row.subtotal),
  discount: money(row.discount),
  note: row.note,
  created_by: nameOf(users, row.created_by_id),
  customer_address: billAddress(buyer),
  items: row.items.map((line) => ({
    id: line.id, ...named(items, line.item_id), quantity: line.quantity, unit_price: money(line.unit_price), line_total: money(line.line_total),
  })),
  payments: payments.map((entry) => payment(entry, users)),
});

const rentalTotals = (summary: RentalSummary) => ({
  billed: money(summary.billed),
  rental_charges: money(summary.rental_charges),
  sale_charges: money(summary.sale_charges),
  damage_charges: money(summary.damage_charges),
  paid: money(summary.paid),
  balance: money(summary.balance),
  credit: money(summary.credit),
  running_charge: money(summary.running_charge),
  items_out: summary.items_out,
  status: summary.status,
  overdue: summary.overdue,
  overdue_days: summary.overdue_days,
});

export const rentalSummary = (row: Rental, renter: Customer | null | undefined, viewer: User, summary: RentalSummary) => ({
  id: row.public_id,
  invoice_no: row.invoice_no,
  customer: customerRef(renter, viewer),
  rented_out_at: when(row.rented_out_at),
  due_at: when(row.due_at),
  created_at: when(row.created_at),
  totals: rentalTotals(summary),
});

export function rental({ record: row, payments, customer: renter, items, users }: Details<Rental>, viewer: User, now: Date) {
  const summary = summarize(row, now);
  const itemOf = new Map(row.items.map((line) => [line.id, line.item_id]));
  return {
    ...rentalSummary(row, renter, viewer, summary),
    site_address: row.site_address,
    taken_by: row.taken_by,
    note: row.note,
    suggested_deposit: money(row.suggested_deposit),
    created_by: nameOf(users, row.created_by_id),
    customer_address: billAddress(renter),
    items: row.items.map((line) => ({
      id: line.id,
      ...named(items, line.item_id),
      quantity: line.quantity,
      remaining: summary.remaining.get(line.id) ?? 0,
      daily_rate: money(line.daily_rate),
      weekly_rate: money(line.weekly_rate),
      monthly_rate: money(line.monthly_rate),
      sale_price: money(items.get(line.item_id)?.sale_price ?? ZERO),
    })),
    sale_lines: row.sale_lines.map((line) => ({
      id: line.id,
      ...named(items, line.item_id),
      quantity: line.quantity,
      unit_price: money(line.unit_price),
      line_total: money(line.line_total),
      created_at: when(line.created_at),
      created_by: nameOf(users, line.created_by_id),
      voided: line.voided,
      void_reason: line.void_reason,
    })),
    returns: row.returns.map((event) => ({
      id: event.id,
      returned_at: when(event.returned_at),
      returned_by: event.returned_by,
      note: event.note,
      created_by: nameOf(users, event.created_by_id),
      voided: event.voided,
      void_reason: event.void_reason,
      lines: event.lines.map((line) => ({
        id: line.id,
        name: named(items, itemOf.get(line.rental_item_id) ?? -1).name,
        quantity: line.quantity,
        condition: line.condition,
        days_charged: line.days_charged,
        charge: money(line.charge),
        damage_charge: money(line.damage_charge),
      })),
    })),
    payments: payments.map((entry) => payment(entry, users)),
    deposits: payments
      .filter((entry) => entry.kind === "deposit_held")
      .map((entry) => ({ ...payment(entry, users), remaining: money(entry.voided ? ZERO : depositLeft(entry, payments)) })),
  };
}

const cell = (value: Cell) => (typeof value === "bigint" ? money(value) : value instanceof Date ? when(value) : value);
export const report = ({ columns, rows, totals, notes }: Report, { from, to }: Period) => ({
  from,
  to,
  columns: columns.map(({ label, type, csvOnly }) => ({ label, type, csv_only: csvOnly })),
  rows: rows.map(({ link, cells }) => ({ link, cells: cells.map(cell) })),
  totals: totals.map((total) => ({ ...total, value: cell(total.value) })),
  notes,
});

const backupRun = (row: BackupRun) => ({
  id: row._id, trigger: row.trigger, status: row.status, pc: row.pc, created_at: when(row.created_at), finished_at: when(row.finished_at), size_bytes: row.size_bytes, error: row.error,
});

/** The link's token is left out on purpose. */
export const backupStatus = (status: Awaited<ReturnType<typeof getStatus>>) => ({
  hour: status.hour,
  folder: status.folder && { path: status.folder.path, missing: status.missing },
  others: status.others.map(({ pc, path }) => ({ pc, path })),
  in_progress: status.inProgress,
  attention: status.attention,
  last_success: status.lastSuccess && backupRun(status.lastSuccess),
  recent: status.recent.map(backupRun),
});
