/** Every address of the API and who may use it. Routes read the request, call a service and serialize the result. */
import type { FastifyReply, FastifyRequest } from "fastify";

import type { Store } from "../db/store.js";
import type { Condition, Records, Role, User } from "../db/types.js";
import { HttpError, notFound, RuleError } from "../errors.js";
import { type Cents, ZERO } from "../money.js";
import * as archive from "../services/archive.js";
import * as backups from "../services/backups.js";
import { toCsv } from "../services/csv.js";
import * as customers from "../services/customers.js";
import * as dashboard from "../services/dashboard.js";
import * as inventory from "../services/inventory.js";
import * as limits from "../services/login-limits.js";
import * as records from "../services/records.js";
import * as rentals from "../services/rentals.js";
import * as reports from "../services/reports.js";
import * as sales from "../services/sales.js";
import * as sessions from "../services/sessions.js";
import * as shop from "../services/shop.js";
import * as users from "../services/users.js";
import { Body, isPublicId, MAX_ID, PAYMENT_METHODS, readPage, SALE_METHODS } from "./body.js";
import * as show from "./serializers.js";

export const COOKIE = "toolledger_session";
export const cookieOptions = { path: "/", httpOnly: true, sameSite: "lax" } as const;

export interface Call {
  store: Store;
  /** Who is signed in. Public routes must not use it. */
  user: User;
  /** The session's token, if the browser sent one. */
  token: string | undefined;
  params: Record<string, string>;
  query: Record<string, string | undefined>;
  body: () => Body;
  request: FastifyRequest;
  reply: FastifyReply;
}
/** "public": anyone. "signed-in": any role. A list: those roles, and always the owner. */
export type Access = "public" | "signed-in" | readonly Role[];
export interface Route {
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  access: Access;
  handle: (call: Call) => unknown;
}

const OWNER: Access = [];
const SELL: Access = ["cashier"];
const RENT: Access = ["rental_clerk"];
const FRONT: Access = ["cashier", "rental_clerk"];
const STOCK: Access = ["storekeeper"];

const routes: Route[] = [];
const get = (path: string, access: Access, handle: Route["handle"]) => routes.push({ method: "GET", path, access, handle });
const post = (path: string, access: Access, handle: Route["handle"]) => routes.push({ method: "POST", path, access, handle });
const put = (path: string, access: Access, handle: Route["handle"]) => routes.push({ method: "PUT", path, access, handle });
const created = (reply: FastifyReply) => reply.status(201);

type Public = "customers" | "items" | "sales" | "rentals";

/** The record whose public id is in the address, or a 404. */
async function find<K extends Public>({ store, params }: Call, name: K): Promise<Records[K]> {
  const row = isPublicId(params.id) ? await store.db.collection(name).findOne({ public_id: params.id }) : null;
  if (!row) throw notFound();
  return row as unknown as Records[K];
}

/** The numeric id in the address, or a 404. */
function numberIn({ params }: Call): number {
  const id = /^\d{1,10}$/.test(params.id ?? "") ? Number(params.id) : Infinity;
  if (id > MAX_ID) throw notFound();
  return id;
}

// ---- sign-in -------------------------------------------------------------------------------------------------------

/** Signs this browser in with a new session, ending the one it had. */
async function signIn({ store, token, reply }: Call, user: User) {
  const [next] = await Promise.all([sessions.startSession(store, user), sessions.endSession(store, token)]);
  void reply.setCookie(COOKIE, next, { ...cookieOptions, maxAge: sessions.LONGEST / 1000 });
  return show.user(user);
}

get("/health", "public", () => ({ status: "ok" }));
get("/auth/status", "public", async ({ store }) => ({ setup_needed: await users.setupNeeded(store) }));

/** Creates the owner account on a fresh install, and signs in. */
post("/auth/setup", "public", async (call) => {
  if (!(await users.setupNeeded(call.store))) throw users.alreadySetUp();
  const body = call.body();
  const user = await users.createUser(call.store, {
    username: body.text("username") ?? "", fullName: body.text("full_name") ?? "", role: "owner", password: body.secret("password"),
  });
  created(call.reply);
  return signIn(call, user);
});

post("/auth/login", "public", async (call) => {
  const { store } = call;
  const body = call.body();
  const username = body.text("username") ?? "";
  body.check();
  await limits.beginAttempt(store, username);
  const user = await users.authenticate(store, username, body.secret("password"));
  if (!user) {
    store.log.warn(`Failed sign-in: username=${JSON.stringify(username.slice(0, 80))}`);
    throw new HttpError(400, "bad_credentials", "That username and password do not match.");
  }
  await limits.clearAttempts(store, username);
  return signIn(call, user);
});

post("/auth/logout", "public", async ({ store, token, reply }) => {
  await sessions.endSession(store, token);
  return reply.clearCookie(COOKIE, cookieOptions).status(204).send();
});

post("/auth/password", "signed-in", async (call) => {
  const { store, user } = call;
  const body = call.body();
  await limits.beginAttempt(store, user.username);
  let changed: User;
  try {
    changed = await users.changeOwnPassword(store, user, body.secret("current_password"), body.secret("new_password"));
  } catch (error) {
    if (error instanceof RuleError && !error.fields.current_password) await limits.clearAttempts(store, user.username);
    throw error;
  }
  await limits.clearAttempts(store, user.username);
  return signIn(call, changed);
});

get("/me", "signed-in", ({ user }) => show.user(user));
put("/me", "signed-in", async ({ store, user, body }) => show.user(await users.renameSelf(store, user._id, body().text("full_name") ?? "")));

// ---- staff ---------------------------------------------------------------------------------------------------------

get("/users", OWNER, async ({ store }) => (await users.listUsers(store)).map(show.user));

post("/users", OWNER, async ({ store, user, reply, ...call }) => {
  const body = call.body();
  const made = await users.createUser(store, {
    username: body.text("username") ?? "", fullName: body.text("full_name") ?? "", role: body.text("role"), password: body.secret("password"), by: user._id,
  });
  created(reply);
  return show.user(made);
});

async function findUser(call: Call): Promise<number> {
  const id = numberIn(call);
  if (!(await call.store.col("users").findOne({ _id: id }, { projection: { _id: 1 } }))) throw notFound();
  return id;
}

put("/users/:id", OWNER, async (call) => {
  const id = await findUser(call);
  const body = call.body();
  const input = { fullName: body.text("full_name") ?? "", role: body.text("role"), active: body.flag("active", true), by: call.user._id };
  body.check();
  return show.user(await users.updateUser(call.store, id, input));
});

post("/users/:id/password", OWNER, async (call) => {
  const id = await findUser(call);
  const user = await users.resetPassword(call.store, id, call.body().secret("password"), call.user._id);
  // A new password ends every session; when it is one's own, one is opened here again.
  return id === call.user._id ? signIn(call, user) : show.user(user);
});

// ---- customers -----------------------------------------------------------------------------------------------------

function customerFields(body: Body) {
  const text = (field: string) => body.text(field, { max: 2000 });
  const fields = {
    title: text("title"),
    name: text("name"),
    id_number: text("id_number"),
    address: text("address"),
    phone: text("phone"),
    whatsapp: text("whatsapp"),
    company_name: text("company_name"),
    company_address: text("company_address"),
    site_address: text("site_address"),
    notes: text("notes"),
  };
  body.check();
  return fields;
}

get("/customers", ["cashier", "rental_clerk", "storekeeper"], async ({ store, user, query }) =>
  (await customers.searchCustomers(store, query.q ?? "")).map((row) => show.customer(row, user)),
);

post("/customers", FRONT, async ({ store, user, body, reply }) => {
  const { customer, warnings } = await customers.createCustomer(store, customerFields(body()));
  created(reply);
  return { ...show.customer(customer, user), warnings };
});

put("/customers/:id", FRONT, async (call) => {
  const { _id } = await find(call, "customers");
  const { customer, warnings } = await customers.updateCustomer(call.store, _id, customerFields(call.body()));
  return { ...show.customer(customer, call.user), warnings };
});

get("/customers/:id/people", FRONT, async (call) => customers.getPeople(call.store, (await find(call, "customers"))._id));

get("/customers/:id", FRONT, async (call) => {
  const row = await find(call, "customers");
  const profile = await customers.getProfile(call.store, row);
  // Money totals are for the owner only, so they are left out of the answer for everyone else.
  const showMoney = call.user.role === "owner";
  const amount = (value: Cents) => (showMoney ? show.money(value) : null);
  const history = [
    ...profile.summaries.map(({ rental, summary }) => ({
      kind: "rental", id: rental.public_id, invoice_no: rental.invoice_no, at: rental.created_at, status: summary.status as string, amount: amount(summary.billed),
    })),
    ...profile.sales.map((sale) => ({
      kind: "sale", id: sale.public_id, invoice_no: sale.invoice_no, at: sale.created_at, status: sale.status as string, amount: amount(sale.total),
    })),
  ];
  return {
    ...show.customer(row, call.user),
    show_financials: showMoney,
    outstanding_balance: amount(profile.outstanding),
    total_business: amount(profile.totalBusiness),
    rental_count: profile.summaries.length,
    sale_count: profile.sales.length,
    last_activity: show.when(profile.lastActivity),
    active_rentals: profile.activeRentals.map(({ rental, summary }) => ({
      id: rental.public_id,
      invoice_no: rental.invoice_no,
      status: summary.status,
      overdue: summary.overdue,
      overdue_days: summary.overdue_days,
      due_at: show.when(rental.due_at),
      items_out: summary.items_out,
      running_charge: amount(summary.running_charge),
    })),
    credit_sales: (showMoney ? profile.creditSales : []).map((sale) => ({
      id: sale.public_id,
      invoice_no: sale.invoice_no,
      created_at: show.when(sale.created_at),
      total: show.money(sale.total),
      paid: show.money(sale.paid),
      balance: show.money(sale.balance),
    })),
    history: history.sort((a, b) => b.at.getTime() - a.at.getTime()).map((entry) => ({ ...entry, at: show.when(entry.at) })),
  };
});

// ---- items ---------------------------------------------------------------------------------------------------------

const itemFields = (body: Body) => ({
  sku: body.text("sku", { max: 60 }),
  name: body.text("name", { max: 160, required: true }) ?? "",
  description: body.text("description", { max: 2000 }),
  sale_price: body.money("sale_price") ?? ZERO,
  rent_daily_rate: body.money("rent_daily_rate") ?? ZERO,
  rent_weekly_rate: body.money("rent_weekly_rate"),
  rent_monthly_rate: body.money("rent_monthly_rate"),
  deposit_amount: body.money("deposit_amount") ?? ZERO,
  low_stock_level: body.integer("low_stock_level", { min: 0 }),
  can_sell: body.flag("can_sell", true),
  can_rent: body.flag("can_rent", true),
});
const EVERYONE: Access = ["cashier", "rental_clerk", "storekeeper"];

get("/items", EVERYONE, async ({ store, query }) => (await inventory.listItems(store, query.q ?? "")).map(show.item));

post("/items", STOCK, async ({ store, user, reply, ...call }) => {
  const body = call.body();
  const fields = { ...itemFields(body), stock_on_hand: body.integer("stock_on_hand", { min: 0 }) ?? 0, by: user._id };
  body.check();
  const { item, warnings } = await inventory.createItem(store, fields);
  created(reply);
  return { ...show.item(item), warnings };
});

get("/items/:id", EVERYONE, async (call) => show.item(await find(call, "items")));

put("/items/:id", STOCK, async (call) => {
  const { _id } = await find(call, "items");
  const body = call.body();
  const fields = { ...itemFields(body), active: body.flag("active", true) };
  if (!fields.sku) body.fail("sku", "This is required.");
  body.check();
  return show.item(await inventory.updateItem(call.store, _id, { ...fields, sku: fields.sku ?? "" }));
});

post("/items/:id/adjust", STOCK, async (call) => {
  const { _id } = await find(call, "items");
  const body = call.body();
  const delta = body.requiredInteger("quantity_delta");
  const department = body.choice("department", ["sales", "rental"], "sales");
  const note = body.text("note", { max: 255 });
  if (delta === 0) body.fail("quantity_delta", "Enter a number other than zero.");
  body.check();
  return show.item(await inventory.adjustStock(call.store, { itemId: _id, delta, department, by: call.user._id, note }));
});

get("/items/:id/movements", EVERYONE, async (call) => {
  const { _id } = await find(call, "items");
  const { page, size } = readPage(call.query);
  const { rows, total } = await inventory.listMovements(call.store, _id, page, size);
  return { items: rows.map(show.movement), total, page, page_size: size };
});

// ---- sales ---------------------------------------------------------------------------------------------------------

async function answerSale({ store, user }: Call, id: number) {
  const found = await records.saleDetails(store, id);
  if (!found) throw notFound();
  return show.sale(found, user);
}

const moneyDetails = (body: Body, { user }: Call, noteLength: number) => ({
  method: body.choice("method", PAYMENT_METHODS, "cash"), note: body.text("note", { max: noteLength }), paidBy: body.person("paid_by"), reference: body.reference(), by: user._id,
});

get("/sales", SELL, async ({ store, user, query }) => {
  const page = readPage(query);
  const { rows, total, customers: buyers } = await records.listSales(store, query.q ?? "", page);
  return { items: rows.map((row) => show.saleSummary(row, buyers.get(row.customer_id ?? -1), user)), total, page: page.page, page_size: page.size };
});

post("/sales", SELL, async (call) => {
  const body = call.body();
  const customer = body.record("customer_id", "customers", { required: false });
  const method = body.choice("payment_method", SALE_METHODS, "cash");
  const discount = body.money("discount") ?? ZERO;
  const note = body.text("note", { max: 255 });
  const reference = body.reference();
  const lines = body.rows("items", { required: true }).map((row) => ({ item: row.record("item_id", "items"), quantity: row.requiredInteger("quantity", { min: 1 }) }));
  if (method === "credit" && !customer) body.fail("customer_id", "Choose a customer for a credit sale.");
  await body.done(call.store);
  const sale = await sales.createSale(call.store, {
    customerId: customer?.id ?? null,
    items: lines.map(({ item, quantity }) => ({ itemId: item?.id ?? 0, quantity })),
    method,
    discount,
    note,
    reference,
    by: call.user._id,
  });
  created(call.reply);
  return answerSale(call, sale._id);
});

get("/sales/:id", SELL, async (call) => answerSale(call, (await find(call, "sales"))._id));

post("/sales/:id/payments", SELL, async (call) => {
  const { _id } = await find(call, "sales");
  const body = call.body();
  const input = { amount: body.money("amount", { required: true, positive: true }) ?? ZERO, ...moneyDetails(body, call, 500) };
  body.check();
  await sales.recordSalePayment(call.store, _id, input);
  created(call.reply);
  return answerSale(call, _id);
});

// ---- rentals: every change answers with the whole rental -----------------------------------------------------------

const CONDITIONS: readonly Condition[] = ["ok", "damaged", "lost"];

async function answerRental({ store, user }: Call, id: number) {
  const found = await records.rentalDetails(store, id);
  if (!found) throw notFound();
  return show.rental(found, user, store.now());
}

const returnLines = (body: Body, required: boolean) =>
  body.rows("lines", { required }).map((row) => ({
    rentalItemId: row.requiredInteger("rental_item_id"),
    quantity: row.requiredInteger("quantity", { min: 1 }),
    condition: row.choice("condition", CONDITIONS, "ok"),
    // Left out, a lost item is charged at its sale price.
    damageCharge: row.money("damage_charge"),
  }));

get("/rentals", RENT, async ({ store, user, query }) => {
  const page = readPage(query);
  const { rows, total, customers: renters } = await records.listRentals(store, query.q ?? "", query.status ?? "", page);
  const now = store.now();
  return {
    items: rows.map((row) => show.rentalSummary(row, renters.get(row.customer_id), user, rentals.summarize(row, now))),
    total,
    page: page.page,
    page_size: page.size,
  };
});

post("/rentals", RENT, async (call) => {
  const body = call.body();
  const customer = body.record("customer_id", "customers");
  const rentedOutAt = body.when("rented_out_at");
  const dueAt = body.when("due_at");
  const note = body.text("note", { max: 255 });
  const siteAddress = body.text("site_address", { max: 1000 });
  const deposit = {
    amount: body.money("deposit_amount") ?? ZERO, method: body.choice("deposit_method", PAYMENT_METHODS, "cash"), reference: body.reference("deposit_reference"),
  };
  const takenBy = body.person("taken_by");
  const read = (row: Body) => ({ item: row.record("item_id", "items"), quantity: row.requiredInteger("quantity", { min: 1 }) });
  const items = body.rows("items", { required: true }).map(read);
  const goods = body.rows("sale_lines").map((row) => ({ ...read(row), unitPrice: row.money("unit_price") }));
  if (rentedOutAt && dueAt && dueAt <= rentedOutAt) body.fail("due_at", "The due date must be after the rental starts.");
  await body.done(call.store);
  const rental = await rentals.createRental(call.store, {
    customerId: customer?.id ?? 0,
    items: items.map(({ item, quantity }) => ({ itemId: item?.id ?? 0, quantity })),
    saleLines: goods.map(({ item, ...line }) => ({ itemId: item?.id ?? 0, ...line })),
    rentedOutAt,
    dueAt,
    deposit,
    note,
    siteAddress,
    takenBy,
    by: call.user._id,
  });
  created(call.reply);
  return answerRental(call, rental._id);
});

get("/rentals/:id", RENT, async (call) => answerRental(call, (await find(call, "rentals"))._id));

/** A change to the rental in the address. `read` reads the body, before anything is changed. */
function rentalAction<T>(path: string, status: number, read: (body: Body, call: Call) => T, act: (store: Store, id: number, input: T) => Promise<unknown>) {
  post(path, RENT, async (call) => {
    const { _id } = await find(call, "rentals");
    const body = call.body();
    const input = read(body, call);
    await body.done(call.store);
    await act(call.store, _id, input);
    void call.reply.status(status);
    return answerRental(call, _id);
  });
}

/** A return and a payment in one step: both are saved, or neither. */
rentalAction(
  "/rentals/:id/activity",
  201,
  (body, { user }) => ({
    lines: returnLines(body, false),
    at: body.when("returned_at"),
    amount: body.flag("pay_full") ? null : (body.money("amount") ?? ZERO),
    method: body.choice("method", PAYMENT_METHODS, "cash"),
    returnNote: body.text("return_note", { max: 1000 }),
    paymentNote: body.text("payment_note", { max: 1000 }),
    person: body.person("person"),
    reference: body.reference(),
    by: user._id,
  }),
  rentals.recordActivity,
);
rentalAction(
  "/rentals/:id/returns",
  201,
  (body, { user }) => ({ lines: returnLines(body, true), at: body.when("returned_at"), note: body.text("note", { max: 1000 }), returnedBy: body.person("returned_by"), by: user._id }),
  rentals.recordReturn,
);
const amountAndDetails = (body: Body, call: Call) => ({ amount: body.money("amount", { required: true, positive: true }) ?? ZERO, ...moneyDetails(body, call, 1000) });
rentalAction("/rentals/:id/payments", 201, amountAndDetails, rentals.recordPayment);
rentalAction("/rentals/:id/deposits", 201, amountAndDetails, rentals.recordDeposit);
/** The whole credit left once every tool is back; the server knows the amount. */
rentalAction("/rentals/:id/refund-credit", 201, (body, call) => moneyDetails(body, call, 1000), rentals.refundCredit);
rentalAction(
  "/rentals/:id/sale-lines",
  201,
  (body, { user }) => ({ item: body.record("item_id", "items"), quantity: body.requiredInteger("quantity", { min: 1 }), unitPrice: body.money("unit_price"), by: user._id }),
  (store, id, { item, ...line }) => rentals.addSaleLine(store, id, { itemId: item?.id ?? 0, ...line }),
);

post("/rentals/:id/deposits/settle", RENT, async (call) => {
  const { _id } = await find(call, "rentals");
  await rentals.settleDeposits(call.store, _id, call.user._id);
  return answerRental(call, _id);
});

/** The rental of the deposit in the address. */
async function findDeposit(call: Call) {
  const deposit = await call.store.col("payments").findOne({ _id: numberIn(call), kind: "deposit_held" });
  if (!deposit || deposit.rental_id === null) throw notFound();
  return { id: deposit._id, rentalId: deposit.rental_id };
}

post("/deposits/:id/apply", RENT, async (call) => {
  const { id, rentalId } = await findDeposit(call);
  const body = call.body();
  const input = { amount: body.money("amount", { required: true, positive: true }) ?? ZERO, note: body.text("note", { max: 1000 }), at: body.when("applied_at"), by: call.user._id };
  body.check();
  await rentals.applyDeposit(call.store, id, input);
  return answerRental(call, rentalId);
});

function readReason(call: Call): string {
  const body = call.body();
  const reason = body.text("reason", { max: 1000, required: true }) ?? "";
  body.check();
  return reason;
}

post("/deposits/:id/refund", RENT, async (call) => {
  const { id, rentalId } = await findDeposit(call);
  await rentals.refundDeposit(call.store, id, { reason: readReason(call), by: call.user._id });
  return answerRental(call, rentalId);
});

for (const [path, field, act] of [
  ["/returns/:id/void", "returns.id", rentals.voidReturn],
  ["/sale-lines/:id/void", "sale_lines.id", rentals.voidSaleLine],
] as const)
  post(path, OWNER, async (call) => {
    const id = numberIn(call);
    const rental = await call.store.col("rentals").findOne({ [field]: id }, { projection: { _id: 1 } });
    if (!rental) throw notFound();
    await act(call.store, id, { reason: readReason(call), user: call.user });
    return answerRental(call, rental._id);
  });

/** Voids a payment on a rental or on a sale. It answers with no body, as it may be either. */
post("/payments/:id/void", OWNER, async (call) => {
  const id = numberIn(call);
  if (!(await call.store.col("payments").findOne({ _id: id }, { projection: { _id: 1 } }))) throw notFound();
  await rentals.voidPayment(call.store, id, { reason: readReason(call), user: call.user });
  return call.reply.status(204).send();
});

// ---- the archive ---------------------------------------------------------------------------------------------------

get("/archive", OWNER, async ({ store }) => (await archive.listArchive(store)).map(show.archiveEntry));

/** Runs one step on the record in the address, such as /archive/sales/…. */
const step = (work: (store: Store, kind: archive.Kind, ref: string, by: number) => Promise<void>) => async (call: Call) => {
  const { kind, id } = call.params;
  const known = archive.KINDS.find((name) => name === kind);
  if (!known || !isPublicId(id)) throw notFound();
  await work(call.store, known, id, call.user._id);
  return call.reply.status(204).send();
};
post("/archive/:kind/:id", OWNER, step(archive.archive));
post("/archive/:kind/:id/restore", OWNER, step(archive.restore));
/** For good. Only what is archived can be deleted. */
routes.push({ method: "DELETE", path: "/archive/:kind/:id", access: OWNER, handle: step(archive.erase) });

// ---- dashboard -----------------------------------------------------------------------------------------------------

get("/dashboard", EVERYONE, async ({ store, user }) => {
  const { role } = user;
  const board = await dashboard.getDashboard(store, { rentals: role === "owner" || role === "rental_clerk", sales: role === "owner" || role === "cashier" });
  const { income, open, customers: known, users: staff } = board;
  const split = ({ rental, sales: sold, total }: { rental: Cents; sales: Cents; total: Cents }) => ({ rental: show.money(rental), sales: show.money(sold), total: show.money(total) });
  const customerOf = (id: number) => show.customerRef(known.get(id), user);
  return {
    today: { date: income.today.date, ...split(income.today) },
    week: {
      start: income.week[0]?.date, end: income.week.at(-1)?.date, ...split(dashboard.totalOf(income.week)), daily: income.week.map((day) => ({ date: day.date, ...split(day) })),
    },
    yesterday: show.money(income.yesterday),
    last_week_so_far: show.money(income.lastWeekSoFar),
    till: { cash: show.money(income.till.cash), card: show.money(income.till.card), bank: show.money(income.till.bank) },
    due_soon: board.dueSoon.map(({ rental, summary }) => ({
      id: rental.public_id, invoice_no: rental.invoice_no, customer: customerOf(rental.customer_id), due_at: show.when(rental.due_at), items_out: summary.items_out,
    })),
    // What each customer owes in all is for the owner only, as on the customer's page.
    owing: role === "owner" ? board.owing.map(({ customer, amount }) => ({ customer: show.customerRef(customer, user), amount: show.money(amount) })) : null,
    popular: board.popular.map(({ item, taken }) => ({ id: item.public_id, name: item.name, taken, stock_on_hand: item.stock_on_hand })),
    low_stock: board.lowStock.map((item) => ({ id: item.public_id, name: item.name, sku: item.sku, stock_on_hand: item.stock_on_hand, low_stock_level: item.low_stock_level })),
    activity: board.activity.map((event) => ({
      kind: event.kind,
      at: show.when(event.at),
      area: event.area,
      id: event.record.public_id,
      invoice_no: event.record.invoice_no,
      customer: customerOf(event.record.customer_id ?? -1)?.display_name ?? null,
      amount: show.money(event.amount),
      by: staff.get(event.byId)?.full_name ?? null,
    })),
    owed: { total: show.money(board.owed.total), overdue: show.money(board.owed.overdue) },
    rentals_out: open.filter(({ summary }) => summary.items_out > 0).length,
    tools_out: open.reduce((count, { summary }) => count + summary.items_out, 0),
    returned_unpaid: open.filter(({ summary }) => summary.status === "returned_unpaid").length,
    overdue: board.overdue.map(({ rental, summary }) => ({
      id: rental.public_id,
      invoice_no: rental.invoice_no,
      customer: customerOf(rental.customer_id),
      due_at: show.when(rental.due_at),
      days_overdue: summary.overdue_days,
      items_out: summary.items_out,
      balance: show.money(summary.balance),
      running_charge: show.money(summary.running_charge),
    })),
  };
});

get("/dashboard/overdue-count", EVERYONE, async ({ store }) => ({ count: await dashboard.countOverdue(store) }));

// ---- reports --------------------------------------------------------------------------------------------------------

/** The report in the address, for the days in the query. */
async function makeReport({ store, params, query }: Call) {
  const [kind, view] = [params.kind ?? "", query.view ?? ""];
  const make = reports.findReport(kind, view);
  if (!make) throw notFound();
  const period = reports.readPeriod(query.from, query.to);
  return { report: await make(store, period), period, file: reports.fileName(kind, view, period) };
}

get("/reports/:kind", OWNER, async (call) => {
  const { report, period } = await makeReport(call);
  return show.report(report, period);
});
get("/reports/:kind/csv", OWNER, async (call) => {
  const { report, file } = await makeReport(call);
  return call.reply.type("text/csv; charset=utf-8").header("Content-Disposition", `attachment; filename="${file}"`).send(toCsv(report));
});

// ---- settings ------------------------------------------------------------------------------------------------------

get("/shop", "signed-in", ({ store }) => shop.getShop(store));
put("/shop", OWNER, async ({ store, user, ...call }) => {
  const body = call.body();
  const details = { name: body.text("name", { max: 120, required: true }) ?? "", address: body.text("address", { max: 500 }), phone: body.text("phone", { max: 60 }) };
  body.check();
  return shop.updateShop(store, details, user._id);
});

/** Apart from /shop because it can be large. Everyone who prints invoices needs it. */
get("/shop/branding", "signed-in", ({ store }) => shop.getBranding(store));
put("/shop/logo", OWNER, ({ store, user, ...call }) => {
  const body = call.body();
  const logo = body.text("logo", { max: shop.MAX_LOGO });
  if (logo && !shop.isPicture(logo)) body.fail("logo", "The logo must be a PNG or JPEG picture.");
  body.check();
  return shop.saveLogo(store, logo, user._id);
});
put("/shop/design", OWNER, ({ store, user, ...call }) => {
  const body = call.body();
  const name = body.text("name", { max: 200, required: true }) ?? "";
  const html = body.text("html", { max: shop.MAX_DESIGN, required: true }) ?? "";
  body.check();
  return shop.saveDesign(store, { name, html }, user._id);
});
put("/shop/design/active", OWNER, ({ store, user, ...call }) => {
  const body = call.body();
  const active = body.flag("active");
  body.check();
  return shop.setDesignActive(store, active, user._id);
});
post("/shop/design/remove", OWNER, ({ store, user }) => shop.removeDesign(store, user._id));

const answerBackups = async ({ store }: Call) => show.backupStatus(await backups.getStatus(store));
get("/backups", OWNER, answerBackups);
post("/backups/run", OWNER, async (call) => {
  await backups.runNow(call.store, call.user._id);
  return answerBackups(call);
});
/** The folder is one on this PC, where this API runs too. */
post("/backups/folder", OWNER, async (call) => {
  const body = call.body();
  const path = body.text("path", { max: 1000, required: true }) ?? "";
  body.check();
  await backups.chooseFolder(call.store, path, call.user._id);
  return answerBackups(call);
});
post("/backups/folder/clear", OWNER, async (call) => {
  await backups.clearFolder(call.store, call.user._id);
  return answerBackups(call);
});

export { routes };
