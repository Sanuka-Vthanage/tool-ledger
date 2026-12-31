import type { Filter } from "mongodb";

import type { Store, Tx } from "../db/store.js";
import { newPublicId } from "../db/store.js";
import {
  BILL_KINDS, type Condition, type Item, type Payment, type Rental, type RentalItem, type RentalReturn, type RentalSaleLine, type RentalStatus, type User,
} from "../db/types.js";
import { Forbidden, RuleError } from "../errors.js";
import { type Cents, max, min, showMoney, sum, times, ZERO } from "../money.js";
import { DAY, showTime } from "../time.js";
import { audit } from "./audit.js";
import { checkCustomer } from "./customers.js";
import { moveStock } from "./inventory.js";
import { addPayment, type MoneyDetails } from "./payments.js";
import { cheapestRent } from "./pricing.js";
import { syncSale } from "./sales.js";

// ---- what a rental adds up to ------------------------------------------------------------------------------------

export interface RentalSummary {
  billed: Cents;
  rental_charges: Cents;
  sale_charges: Cents;
  damage_charges: Cents;
  paid: Cents;
  balance: Cents;
  credit: Cents;
  /** What the tools still out would cost if they came back now. */
  running_charge: Cents;
  items_out: number;
  status: RentalStatus;
  overdue: boolean;
  overdue_days: number;
  /** How many are still out, by the id of the line. */
  remaining: Map<number, number>;
}

/** Days are charged in full once they start. */
const daysBetween = (start: Date, end: Date) => Math.max(0, Math.ceil((end.getTime() - start.getTime()) / DAY));
const ratesOf = (line: RentalItem) => ({ daily: line.daily_rate, weekly: line.weekly_rate, monthly: line.monthly_rate });
const rentFor = (days: number, line: RentalItem) => (days <= 0 ? ZERO : cheapestRent(days, ratesOf(line)));
const live = <T extends { voided: boolean }>(rows: T[]) => rows.filter((row) => !row.voided);

export function summarize(rental: Rental, now: Date): RentalSummary {
  const returned = live(rental.returns).flatMap((event) => event.lines);
  const remaining = new Map(
    rental.items.map((line) => [
      line.id,
      Math.max(0, line.quantity - returned.filter((back) => back.rental_item_id === line.id).reduce((count, back) => count + back.quantity, 0)),
    ]),
  );
  const itemsOut = [...remaining.values()].reduce((count, left) => count + left, 0);
  // Tools still out are charged from the day they went out, whatever came back before them.
  const days = daysBetween(rental.rented_out_at, now);
  const running = sum(rental.items.map((line) => times(rentFor(days, line), remaining.get(line.id) ?? 0)));

  const rent = sum(returned.map((line) => line.charge));
  const damage = sum(returned.map((line) => line.damage_charge));
  const goods = sum(live(rental.sale_lines).map((line) => line.line_total));
  const billed = rent + damage + goods;
  const balance = billed - rental.paid;

  let status: RentalStatus = "active";
  if (itemsOut === 0) status = balance <= ZERO ? "paid" : "returned_unpaid";
  else if (returned.length > 0) status = "partially_returned";

  const late = rental.due_at !== null && rental.due_at < now && itemsOut > 0 ? now.getTime() - rental.due_at.getTime() : null;
  return {
    billed,
    rental_charges: rent,
    sale_charges: goods,
    damage_charges: damage,
    paid: rental.paid,
    balance,
    credit: max(ZERO, -balance),
    running_charge: running,
    items_out: itemsOut,
    status,
    overdue: late !== null,
    overdue_days: late === null ? 0 : Math.max(1, Math.floor(late / DAY)),
    remaining,
  };
}

/** Rentals someone still has to act on: tools out, or money owed. */
export const openRentals: Filter<Rental> = { $or: [{ items_out: { $gt: 0 } }, { balance: { $gt: 0n } }] };
export const overdueRentals = (now: Date): Filter<Rental> => ({ items_out: { $gt: 0 }, due_at: { $lt: now } });

// ---- one change ----------------------------------------------------------------------------------------------------

/** A rental and all its payments inside one Tx. Its methods keep the stored totals right. */
class RentalChange {
  private constructor(readonly tx: Tx, readonly rental: Rental, readonly payments: Payment[]) {}

  static async load(tx: Tx, id: number) {
    const rental = await tx.get("rentals", id);
    if (!rental) throw new RuleError("rental not found");
    return new RentalChange(tx, rental, await tx.find("payments", { rental_id: id }));
  }
  static start(tx: Tx, rental: Rental) {
    return new RentalChange(tx, rental, []);
  }

  get summary() {
    return summarize(this.rental, this.tx.now);
  }

  sync() {
    const { rental } = this;
    const counted = live(this.payments).filter((payment) => BILL_KINDS.includes(payment.kind));
    rental.paid = sum(counted.map((payment) => payment.amount));
    const summary = this.summary;
    rental.status = summary.status;
    rental.items_out = summary.items_out;
    rental.billed = summary.billed;
    rental.balance = summary.balance;
    const latest = (times: Date[]) => (times.length > 0 ? new Date(Math.max(...times.map(Number))) : null);
    rental.returned_at = summary.items_out > 0 ? null : latest(live(rental.returns).map((event) => event.returned_at));
    rental.paid_at = latest(counted.filter((payment) => payment.kind === "payment").map((payment) => payment.paid_at));
    this.tx.save("rentals", rental);
  }

  pay(payment: Omit<Parameters<typeof addPayment>[1], "rentalId">): Payment {
    const row = addPayment(this.tx, { ...payment, rentalId: this.rental._id });
    this.payments.push(row);
    return row;
  }

  addGoods(item: Item | undefined, line: { quantity: number; unitPrice?: Cents | null }, by: number): RentalSaleLine {
    if (!item) throw new RuleError("item not found");
    if (!item.can_sell) throw new RuleError(`${item.name} is not for sale`);
    if (line.quantity <= 0) throw new RuleError("quantity must be positive");
    const price = line.unitPrice ?? item.sale_price;
    const row: RentalSaleLine = {
      id: this.tx.nextId("rental_sale_lines"),
      item_id: item._id,
      quantity: line.quantity,
      unit_price: price,
      line_total: times(price, line.quantity),
      created_by_id: by,
      created_at: this.tx.now,
      voided: false,
      void_reason: null,
    };
    this.rental.sale_lines.push(row);
    moveStock(this.tx, item, {
      delta: -line.quantity, reason: "sale", department: "sales", by, ref: ["rental_sale_line", row.id], note: `Rental ${this.rental.invoice_no} sale line`,
    });
    return row;
  }

  async takeBack(input: NewReturn): Promise<RentalReturn> {
    const { rental, tx } = this;
    const at = input.at ?? tx.now;
    if (at < rental.rented_out_at) throw new RuleError("returned_at cannot be before rented_out_at");
    if (live(rental.returns).some((event) => event.returned_at > at)) throw new RuleError("returned_at cannot be before a previous return");
    if (input.lines.length === 0) throw new RuleError("at least one return line is required");
    const left = this.summary.remaining;
    // Every tool is charged for its full time out, whatever came back before it.
    const days = daysBetween(rental.rented_out_at, at);
    if (days <= 0) throw new RuleError("returned_at must be after rented_out_at");
    const items = await tx.many("items", rental.items.map((line) => line.item_id));

    const event: RentalReturn = {
      id: tx.nextId("rental_returns"),
      returned_at: at,
      returned_by: input.returnedBy || null,
      note: input.note || null,
      lines: [],
      created_by_id: input.by,
      created_at: tx.now,
      voided: false,
      void_reason: null,
    };
    for (const { rentalItemId, quantity, condition = "ok", damageCharge } of input.lines) {
      const line = rental.items.find((row) => row.id === rentalItemId);
      const item = line && items.get(line.item_id);
      if (!line || !item) throw new RuleError("rental item not found");
      if (quantity <= 0) throw new RuleError("return quantity must be positive");
      const out = left.get(line.id) ?? 0;
      if (quantity > out) throw new RuleError(`cannot return ${quantity}; only ${out} still out`);
      left.set(line.id, out - quantity);
      event.lines.push({
        id: tx.nextId("rental_return_lines"),
        rental_item_id: line.id,
        quantity,
        condition,
        days_charged: days,
        charge: times(rentFor(days, line), quantity),
        damage_charge: damageCharge ?? (condition === "lost" ? times(item.sale_price, quantity) : ZERO),
      });
      const back = condition === "ok";
      moveStock(tx, item, {
        delta: back ? quantity : 0,
        reason: back ? "rent_return" : "damage",
        department: "rental",
        by: input.by,
        ref: ["rental_return", event.id],
        note: back ? "Returned to stock" : `${condition}, not restocked`,
      });
    }
    rental.returns.push(event);
    this.sync();
    return event;
  }

  /** Paid towards goods sold on the rental, less what was given back for them. */
  private get goodsPaid(): Cents {
    return sum(live(this.payments).filter((row) => BILL_KINDS.includes(row.kind) && row.department === "sales").map((row) => row.amount));
  }

  /** Saves the parts of one payment so that they are voided together. */
  private group(rows: Payment[]) {
    for (const row of rows) row.group_id = rows[0]?._id ?? null;
  }

  takePayment(input: MoneyDetails & { amount: Cents }) {
    const { amount } = input;
    if (amount <= ZERO) throw new RuleError("payment amount must be positive");
    const summary = this.summary;
    // While tools are out more rent is still to come, so extra money is kept as credit for it.
    if (summary.items_out === 0 && amount > summary.balance) throw new RuleError(`payment exceeds balance of ${showMoney(summary.balance)}`);
    const goods = min(amount, max(ZERO, summary.sale_charges - this.goodsPaid));
    const parts = [["sales", goods], ["rental", amount - goods]] as const;
    this.group(parts.filter(([, part]) => part > ZERO).map(([department, part]) => this.pay({ ...input, amount: part, department, at: this.tx.now })));
    this.sync();
  }

  giveBackCredit(input: MoneyDetails) {
    const summary = this.summary;
    if (summary.items_out > 0) throw new RuleError("credit can be given back once every tool is returned");
    if (summary.credit <= ZERO) throw new RuleError("there is no credit to give back");
    const goods = min(summary.credit, max(ZERO, this.goodsPaid - summary.sale_charges));
    const parts = [["sales", goods], ["rental", summary.credit - goods]] as const;
    this.group(
      parts.filter(([, part]) => part > ZERO).map(([department, part]) => this.pay({ ...input, amount: -part, department, kind: "refund", at: this.tx.now })),
    );
    this.sync();
  }

  // Deposits are held for the customer. They are not income until they are put towards the bill.

  holdDeposit(input: MoneyDetails & { amount: Cents; at?: Date }) {
    if (input.amount <= ZERO) throw new RuleError("deposit amount must be positive");
    return this.pay({ ...input, department: "rental", kind: "deposit_held", at: input.at ?? this.tx.now });
  }

  applyDeposit(deposit: Payment, input: { amount: Cents; at?: Date | null; by: number; note?: string | null }) {
    if (input.amount <= ZERO) throw new RuleError("applied amount must be positive");
    const left = depositLeft(deposit, this.payments);
    if (input.amount > left) throw new RuleError(`applied amount exceeds remaining deposit of ${showMoney(left)}`);
    this.pay({
      amount: input.amount, method: deposit.method, department: "rental", at: input.at ?? deposit.paid_at, sourceId: deposit._id, by: input.by, note: input.note || "Deposit applied to bill",
    });
    this.sync();
  }

  refundDeposit(deposit: Payment, input: { reason: string; at?: Date | null; by: number }) {
    const left = depositLeft(deposit, this.payments);
    if (left <= ZERO) throw new RuleError("applied deposits cannot be refunded");
    this.pay({
      amount: -left, method: deposit.method, department: "rental", kind: "deposit_refund", at: input.at ?? this.tx.now, sourceId: deposit._id, by: input.by, note: `Deposit refunded: ${input.reason}`,
    });
    this.sync();
  }

  /** Puts deposits towards what is owed. Once every tool is back, what is left of them is given back. */
  settleDeposits(by: number, at?: Date | null) {
    for (const deposit of live(this.payments).filter((row) => row.kind === "deposit_held")) {
      const amount = min(depositLeft(deposit, this.payments), max(ZERO, this.summary.balance));
      if (amount > ZERO) this.applyDeposit(deposit, { amount, at, by, note: "Deposit applied to final bill" });
      if (this.summary.items_out === 0 && depositLeft(deposit, this.payments) > ZERO)
        this.refundDeposit(deposit, { reason: "Excess deposit refunded on final settlement", at, by });
    }
  }
}

/** What is left of a deposit after what was put towards the bill or given back. */
export function depositLeft(deposit: Payment, payments: Payment[]): Cents {
  const used = live(payments).filter((row) => row.source_payment_id === deposit._id);
  return deposit.amount - sum(used.map((row) => (row.kind === "deposit_refund" ? -row.amount : row.amount)));
}

// ---- what staff do -------------------------------------------------------------------------------------------------

export interface NewReturn {
  lines: { rentalItemId: number; quantity: number; condition?: Condition; damageCharge?: Cents | null }[];
  at?: Date | null;
  note?: string | null;
  returnedBy?: string | null;
  by: number;
}

export interface NewRental {
  customerId: number;
  items: { itemId: number; quantity: number }[];
  rentedOutAt?: Date | null;
  dueAt?: Date | null;
  saleLines?: { itemId: number; quantity: number; unitPrice?: Cents | null }[];
  deposit?: { amount: Cents; method: string; reference?: string | null } | null;
  note?: string | null;
  siteAddress?: string | null;
  takenBy?: string | null;
  by: number;
}

export async function createRental(store: Store, input: NewRental): Promise<Rental> {
  if (input.items.length === 0) throw new RuleError("rental must have at least one item");
  return store.write(async (tx) => {
    const goods = input.saleLines ?? [];
    const items = await tx.many("items", [...input.items, ...goods].map((line) => line.itemId));
    await checkCustomer(tx, input.customerId);
    const out = input.rentedOutAt ?? tx.now;
    if (input.dueAt && input.dueAt <= out) throw new RuleError("due_at must be after rented_out_at");
    const rental = tx.add("rentals", {
      public_id: newPublicId(),
      invoice_no: tx.nextInvoice("R"),
      customer_id: input.customerId,
      rented_out_at: out,
      due_at: input.dueAt ?? null,
      note: input.note || null,
      site_address: input.siteAddress || null,
      taken_by: input.takenBy || null,
      suggested_deposit: ZERO,
      items: [],
      sale_lines: [],
      returns: [],
      status: "active",
      items_out: 0,
      billed: ZERO,
      paid: ZERO,
      balance: ZERO,
      returned_at: null,
      paid_at: null,
      created_by_id: input.by,
      created_at: tx.now,
    });
    const change = RentalChange.start(tx, rental);
    for (const { itemId, quantity } of input.items) {
      const item = items.get(itemId);
      if (!item) throw new RuleError("item not found");
      if (!item.can_rent) throw new RuleError(`${item.name} is not available for rent`);
      if (quantity <= 0) throw new RuleError("quantity must be positive");
      rental.suggested_deposit += times(item.deposit_amount, quantity);
      rental.items.push({
        id: tx.nextId("rental_items"), item_id: itemId, quantity, daily_rate: item.rent_daily_rate, weekly_rate: item.rent_weekly_rate, monthly_rate: item.rent_monthly_rate,
      });
      moveStock(tx, item, { delta: -quantity, reason: "rent_out", department: "rental", by: input.by, ref: ["rental", rental._id] });
    }
    for (const line of goods) change.addGoods(items.get(line.itemId), line, input.by);
    if (input.deposit && input.deposit.amount > ZERO)
      change.holdDeposit({ ...input.deposit, at: out, by: input.by, paidBy: input.takenBy, note: "Deposit received on rental creation" });
    change.sync();
    return rental;
  });
}

const changeRental = <T>(store: Store, id: number, work: (change: RentalChange) => T | Promise<T>): Promise<T> =>
  store.write(async (tx) => work(await RentalChange.load(tx, id)));

export const recordReturn = (store: Store, rentalId: number, input: NewReturn) =>
  changeRental(store, rentalId, async (change) => {
    const event = await change.takeBack(input);
    change.settleDeposits(input.by, event.returned_at);
    return event;
  });

export const recordPayment = (store: Store, rentalId: number, input: MoneyDetails & { amount: Cents }) =>
  changeRental(store, rentalId, (change) => change.takePayment(input));

export const refundCredit = (store: Store, rentalId: number, input: MoneyDetails) => changeRental(store, rentalId, (change) => change.giveBackCredit(input));

export interface Activity {
  lines: NewReturn["lines"];
  at?: Date | null;
  /** Null pays whatever is owed after the return. */
  amount: Cents | null;
  method: string;
  returnNote?: string | null;
  paymentNote?: string | null;
  /** Who came. Kept on the return and on the payment. */
  person?: string | null;
  reference?: string | null;
  by: number;
}

/** One visit: tools back, money, or both. Both are saved, or neither. */
export async function recordActivity(store: Store, rentalId: number, input: Activity) {
  if (input.amount !== null && input.amount < ZERO) throw new RuleError("payment amount cannot be negative");
  if (input.lines.length === 0 && !input.amount) throw new RuleError("nothing to record");
  return changeRental(store, rentalId, async (change) => {
    const { by, person } = input;
    if (input.lines.length > 0) await change.takeBack({ lines: input.lines, at: input.at, note: input.returnNote, returnedBy: person, by });
    const amount = input.amount ?? max(ZERO, change.summary.balance);
    if (amount > ZERO) change.takePayment({ amount, method: input.method, note: input.paymentNote, paidBy: person, reference: input.reference, by });
    change.settleDeposits(by);
  });
}

export const addSaleLine = (store: Store, rentalId: number, input: { itemId: number; quantity: number; unitPrice?: Cents | null; by: number }) =>
  changeRental(store, rentalId, async (change) => {
    if (change.rental.status === "paid") throw new RuleError("cannot add sale items to a paid rental");
    const line = change.addGoods((await change.tx.get("items", input.itemId)) ?? undefined, input, input.by);
    change.sync();
    return line;
  });

export const recordDeposit = (store: Store, rentalId: number, input: MoneyDetails & { amount: Cents; at?: Date }) =>
  changeRental(store, rentalId, (change) => {
    const deposit = change.holdDeposit(input);
    change.sync();
    return deposit;
  });

export const settleDeposits = (store: Store, rentalId: number, by: number) => changeRental(store, rentalId, (change) => change.settleDeposits(by));

/** Works on the rental of a deposit that is still held. */
async function changeDeposit(store: Store, depositId: number, work: (change: RentalChange, deposit: Payment) => void) {
  await store.write(async (tx) => {
    const deposit = await tx.get("payments", depositId);
    if (!deposit || deposit.kind !== "deposit_held" || deposit.rental_id === null) throw new RuleError("deposit not found");
    if (deposit.voided) throw new RuleError("this deposit was voided");
    work(await RentalChange.load(tx, deposit.rental_id), deposit);
  });
}

export const applyDeposit = (store: Store, depositId: number, input: { amount: Cents; at?: Date | null; by: number; note?: string | null }) =>
  changeDeposit(store, depositId, (change, deposit) => change.applyDeposit(deposit, input));

export const refundDeposit = (store: Store, depositId: number, input: { reason: string; at?: Date | null; by: number }) =>
  changeDeposit(store, depositId, (change, deposit) => change.refundDeposit(deposit, input));

// ---- voiding, for the owner ----------------------------------------------------------------------------------------

function checkVoid(user: User, reason: string) {
  if (user.role !== "owner") throw new Forbidden("only the owner can void events");
  if (!reason.trim()) throw new RuleError("void reason is required");
}

export async function voidReturn(store: Store, returnId: number, input: { reason: string; user: User }) {
  checkVoid(input.user, input.reason);
  const { reason } = input;
  const by = input.user._id;
  await store.write(async (tx) => {
    const [found] = await tx.find("rentals", { "returns.id": returnId });
    const event = found?.returns.find((row) => row.id === returnId);
    if (!found || !event) throw new RuleError("return not found");
    if (event.voided) throw new RuleError("return is already voided");
    const change = await RentalChange.load(tx, found._id);
    const items = await tx.many("items", found.items.map((line) => line.item_id));
    event.voided = true;
    event.void_reason = reason;
    for (const line of event.lines) {
      const item = items.get(found.items.find((row) => row.id === line.rental_item_id)?.item_id ?? -1);
      if (!item) throw new RuleError("item not found");
      const back = line.condition === "ok";
      moveStock(tx, item, {
        delta: back ? -line.quantity : 0,
        reason: back ? "rent_return_void" : "damage_void",
        department: "rental",
        by,
        ref: ["rental_return_void", event.id],
        note: `Void ${back ? "" : `${line.condition} `}return: ${reason}`,
      });
    }
    audit(tx, { action: "void_return", type: "rental_return", id: event.id, reason, by, details: `rental=${found._id}, returned_at=${showTime(event.returned_at)}` });
    change.sync();
  });
}

export async function voidSaleLine(store: Store, lineId: number, input: { reason: string; user: User }) {
  checkVoid(input.user, input.reason);
  const { reason } = input;
  const by = input.user._id;
  await store.write(async (tx) => {
    const [found] = await tx.find("rentals", { "sale_lines.id": lineId });
    const line = found?.sale_lines.find((row) => row.id === lineId);
    if (!found || !line) throw new RuleError("sale line not found");
    if (line.voided) throw new RuleError("sale line is already voided");
    const change = await RentalChange.load(tx, found._id);
    const item = await tx.get("items", line.item_id);
    if (!item) throw new RuleError("item not found");
    line.voided = true;
    line.void_reason = reason;
    moveStock(tx, item, {
      delta: line.quantity, reason: "sale_void", department: "sales", by, ref: ["rental_sale_line_void", line.id], note: `Void rental sale line: ${reason}`,
    });
    audit(tx, {
      action: "void_rental_sale_line", type: "rental_sale_line", id: line.id, reason, by, details: `rental=${found._id}, item=${line.item_id}, qty=${line.quantity}`,
    });
    change.sync();
  });
}

/** Voids a payment on a rental or on a sale, with the other parts saved with it. */
export async function voidPayment(store: Store, paymentId: number, input: { reason: string; user: User }) {
  checkVoid(input.user, input.reason);
  const { reason } = input;
  const by = input.user._id;
  await store.write(async (tx) => {
    const payment = await tx.get("payments", paymentId);
    if (!payment) throw new RuleError("payment not found");
    if (payment.voided) throw new RuleError("payment is already voided");
    const { rental_id: rentalId, sale_id: saleId } = payment;
    const change = rentalId === null ? null : await RentalChange.load(tx, rentalId);
    const payments = change?.payments ?? (await tx.find("payments", { sale_id: saleId }));
    const rows = payments.filter((row) => row === payment || (payment.group_id !== null && row.group_id === payment.group_id));
    for (const row of rows) {
      row.voided = true;
      row.void_reason = reason;
      tx.save("payments", row);
    }
    audit(tx, {
      action: "void_payment", type: "payment", id: payment.group_id ?? payment._id, reason, by, details: `rental=${rentalId}, sale=${saleId}, amount=${showMoney(sum(rows.map((row) => row.amount)))}`,
    });
    if (change) change.sync();
    else if (saleId !== null) {
      const sale = await tx.get("sales", saleId);
      if (sale) syncSale(tx, sale, payments);
    }
  });
}
