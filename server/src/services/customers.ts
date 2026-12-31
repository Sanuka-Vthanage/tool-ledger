import type { Store, Tx } from "../db/store.js";
import { newPublicId } from "../db/store.js";
import type { Customer, CustomerFields } from "../db/types.js";
import { FieldErrors, RuleError } from "../errors.js";
import { max, sum, ZERO } from "../money.js";
import { summarize } from "./rentals.js";

const TITLES = ["Mr.", "Mrs.", "Miss", "Ms.", "Dr.", "Eng.", "Rev.", "Other"];
const LIMITS: [keyof CustomerFields, number, string][] = [
  ["name", 120, "Name"], ["company_name", 160, "Company name"], ["id_number", 60, "ID number"], ["phone", 40, "Phone"], ["whatsapp", 40, "WhatsApp number"],
];

export function displayName(customer: Customer): string {
  if (customer.name) return customer.title ? `${customer.title} ${customer.name}` : customer.name;
  return customer.company_name || customer.phone || `Customer #${customer._id}`;
}

const plainId = (value: string | null) => (value ?? "").replace(/\s+/g, "").toUpperCase();
const phoneDigits = (value: string | null) => (value ?? "").replace(/[^\d+]/g, "");

/** Sri Lankan numbers become +94…; others keep their digits. */
export function normalizePhone(value: string | null): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return raw;
  if (raw.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00") && digits.length > 2) return `+${digits.slice(2)}`;
  if (digits.startsWith("0") && digits.length === 10) return `+94${digits.slice(1)}`;
  if (digits.startsWith("94") && digits.length === 11) return `+${digits}`;
  return digits;
}

const looksUnusual = (phone: string | null) => phone !== null && !/^(\+94\d{9}|0\d{9}|\+\d{7,15}|\d{7,15})$/.test(phone);
const UNUSUAL = "Phone number looks unusual; it was saved as entered.";

/** Checks and tidies what was typed. Raises FieldErrors. */
function clean(fields: CustomerFields): CustomerFields {
  const errors: Record<string, string> = {};
  if (fields.title && !TITLES.includes(fields.title)) errors.title = "Select a valid title.";
  if (!fields.name && !fields.company_name && !fields.phone)
    for (const field of ["name", "company_name", "phone"]) errors[field] = "Enter a name, company name, or phone number.";
  for (const [field, limit, label] of LIMITS) if ((fields[field]?.length ?? 0) > limit) errors[field] = `${label} is too long.`;
  if (Object.keys(errors).length > 0) throw new FieldErrors(errors);
  return { ...fields, phone: normalizePhone(fields.phone), whatsapp: normalizePhone(fields.whatsapp) };
}

function warningsFor(customer: CustomerFields, others: Customer[]): string[] {
  const warnings = [];
  for (const other of others) {
    const same = [];
    if (plainId(customer.id_number) && plainId(other.id_number) === plainId(customer.id_number)) same.push("ID number");
    if (customer.phone && normalizePhone(other.phone) === customer.phone) same.push("phone");
    if (same.length > 0) warnings.push(`Possible duplicate of ${displayName(other)} (same ${same.join(" and ")}).`);
  }
  if (looksUnusual(customer.phone)) warnings.push(UNUSUAL);
  if (looksUnusual(customer.whatsapp)) warnings.push(UNUSUAL);
  return warnings;
}

export async function createCustomer(store: Store, fields: CustomerFields) {
  const data = clean(fields);
  return store.write(async (tx) => {
    const warnings = warningsFor(data, await tx.find("customers", {}));
    return { customer: tx.add("customers", { public_id: newPublicId(), ...data, created_at: tx.now }), warnings };
  });
}

export async function updateCustomer(store: Store, id: number, fields: CustomerFields) {
  const data = clean(fields);
  return store.write(async (tx) => {
    const all = await tx.find("customers", {});
    const customer = all.find((row) => row._id === id);
    if (!customer) throw new RuleError("customer not found");
    Object.assign(customer, data);
    tx.save("customers", customer);
    return { customer, warnings: warningsFor(data, all.filter((row) => row !== customer)) };
  });
}

/** For a new sale or rental: the customer may have just been archived or deleted on another PC. */
export async function checkCustomer(tx: Tx, id: number) {
  const customer = await tx.get("customers", id);
  if (!customer) throw new RuleError("customer not found");
  if (customer.archived) throw new RuleError(`${displayName(customer)} is archived`);
}

/** Whether the customer has this text in a name, or this ID or phone number. `places` looks in addresses too. */
export function customerMatches(customer: Customer, search: string, places = false): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const texts = [displayName(customer), customer.company_name];
  if (places) texts.push(customer.address, customer.company_address, customer.site_address);
  if (texts.some((text) => text?.toLowerCase().includes(needle))) return true;
  if (plainId(needle) && plainId(customer.id_number).includes(plainId(needle))) return true;
  const phone = phoneDigits(normalizePhone(needle));
  return phone !== "" && (phoneDigits(customer.phone).includes(phone) || phoneDigits(customer.whatsapp).includes(phone));
}

export async function searchCustomers(store: Store, search: string): Promise<Customer[]> {
  const rows = (await store.col("customers").find({ archived: null }).toArray()).filter((row) => customerMatches(row, search));
  const key = new Map(rows.map((row) => [row, displayName(row).toLowerCase()]));
  return rows.sort((a, b) => (key.get(a) ?? "").localeCompare(key.get(b) ?? "", "en") || a._id - b._id);
}

async function historyOf(store: Store, customerId: number) {
  const newest = { created_at: -1, _id: -1 } as const;
  const [rentals, sales] = await Promise.all([
    store.col("rentals").find({ customer_id: customerId }).sort(newest).toArray(),
    store.col("sales").find({ customer_id: customerId }).sort(newest).toArray(),
  ]);
  const payments = await store
    .col("payments")
    .find({ $or: [{ rental_id: { $in: rentals.map((row) => row._id) } }, { sale_id: { $in: sales.map((row) => row._id) } }] })
    .toArray();
  return { rentals, sales, payments };
}

/** Names of people who came for this customer before, the latest first. */
export async function getPeople(store: Store, customerId: number, limit = 20): Promise<string[]> {
  const { rentals, payments } = await historyOf(store, customerId);
  const seen: [string | null, Date][] = [
    ...rentals.map((row): [string | null, Date] => [row.taken_by, row.created_at]),
    ...rentals.flatMap((row) => row.returns.filter((event) => !event.voided).map((event): [string | null, Date] => [event.returned_by, event.created_at])),
    ...payments.filter((row) => !row.voided).map((row): [string | null, Date] => [row.paid_by, row.created_at]),
  ];
  const names = new Map<string, string>();
  for (const [name] of seen.sort((a, b) => b[1].getTime() - a[1].getTime())) if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
  return [...names.values()].slice(0, limit);
}

export async function getProfile(store: Store, customer: Customer) {
  const { rentals, sales, payments } = await historyOf(store, customer._id);
  const now = store.now();
  const summaries = rentals.map((rental) => ({ rental, summary: summarize(rental, now) }));
  const creditSales = sales.filter((sale) => sale.status !== "cancelled" && sale.payment_method === "credit" && sale.balance > ZERO);
  const times = [
    customer.created_at,
    ...rentals.flatMap((row) => [row.created_at, row.rented_out_at, row.returned_at, ...row.returns.map((event) => event.created_at)]),
    ...sales.map((row) => row.created_at),
    ...payments.map((row) => row.paid_at),
  ].filter((at) => at !== null);
  return {
    summaries,
    sales,
    creditSales,
    activeRentals: summaries.filter(({ summary }) => summary.items_out > 0),
    outstanding: sum(summaries.map(({ summary }) => max(ZERO, summary.balance))) + sum(creditSales.map((sale) => sale.balance)),
    totalBusiness: sum(summaries.map(({ summary }) => summary.billed)) + sum(sales.filter((sale) => sale.status !== "cancelled").map((sale) => sale.total)),
    lastActivity: new Date(Math.max(...times.map(Number))),
  };
}
