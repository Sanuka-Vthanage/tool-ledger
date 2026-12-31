import type { Filter } from "mongodb";

import type { Store, Tx } from "../db/store.js";
import { newPublicId } from "../db/store.js";
import type { Payment, Sale } from "../db/types.js";
import { RuleError } from "../errors.js";
import { type Cents, max, showMoney, sum, times, ZERO } from "../money.js";
import { checkCustomer } from "./customers.js";
import { moveStock } from "./inventory.js";
import { addPayment, type MoneyDetails } from "./payments.js";

/** Works out what is paid and owed. Call it after any change to the sale's payments, in the same Tx. */
export function syncSale(tx: Tx, sale: Sale, payments: Payment[]) {
  sale.paid = sum(payments.filter((payment) => !payment.voided).map((payment) => payment.amount));
  sale.balance = sale.total - sale.paid;
  tx.save("sales", sale);
}

export interface NewSale {
  customerId: number | null;
  items: { itemId: number; quantity: number }[];
  /** "credit" is paid later. */
  method: string;
  discount?: Cents;
  reference?: string | null;
  note?: string | null;
  by: number;
}

export async function createSale(store: Store, input: NewSale): Promise<Sale> {
  if (input.items.length === 0) throw new RuleError("sale must have at least one item");
  return store.write(async (tx) => {
    const items = await tx.many("items", input.items.map((line) => line.itemId));
    if (input.customerId !== null) await checkCustomer(tx, input.customerId);
    const discount = input.discount ?? ZERO;
    const credit = input.method === "credit";
    const sale = tx.add("sales", {
      public_id: newPublicId(),
      invoice_no: tx.nextInvoice("S"),
      customer_id: input.customerId,
      status: "completed",
      subtotal: ZERO,
      discount,
      total: ZERO,
      paid: ZERO,
      balance: ZERO,
      payment_method: input.method,
      note: input.note || null,
      items: [],
      paid_at: tx.now,
      created_by_id: input.by,
      created_at: tx.now,
    });
    for (const { itemId, quantity } of input.items) {
      const item = items.get(itemId);
      if (!item) throw new RuleError("item not found");
      if (!item.can_sell) throw new RuleError(`${item.name} is not for sale`);
      if (quantity <= 0) throw new RuleError("quantity must be positive");
      sale.items.push({ id: tx.nextId("sale_items"), item_id: itemId, quantity, unit_price: item.sale_price, line_total: times(item.sale_price, quantity) });
      moveStock(tx, item, { delta: -quantity, reason: "sale", department: "sales", by: input.by, ref: ["sale", sale._id] });
    }
    sale.subtotal = sum(sale.items.map((line) => line.line_total));
    sale.total = max(ZERO, sale.subtotal - discount);
    const payment = {
      saleId: sale._id, method: input.method, department: "sales" as const, at: tx.now, by: input.by, withSale: true, reference: input.reference, note: "Sale payment",
    };
    syncSale(tx, sale, credit || sale.total === ZERO ? [] : [addPayment(tx, { ...payment, amount: sale.total })]);
    return sale;
  });
}

/** Money received against a sale that still has a balance. */
export async function recordSalePayment(store: Store, saleId: number, input: MoneyDetails & { amount: Cents }): Promise<void> {
  await store.write(async (tx) => {
    const sale = await tx.get("sales", saleId);
    if (!sale) throw new RuleError("sale not found");
    if (sale.status === "cancelled") throw new RuleError("cannot take payment for a cancelled sale");
    if (input.amount <= ZERO) throw new RuleError("payment amount must be positive");
    if (input.amount > sale.balance) throw new RuleError(`payment exceeds balance of ${showMoney(sale.balance)}`);
    const payments = await tx.find("payments", { sale_id: saleId });
    payments.push(addPayment(tx, { ...input, saleId, department: "sales", at: tx.now }));
    syncSale(tx, sale, payments);
  });
}

/** Completed sales with money still owed on them. */
export const unpaidSales: Filter<Sale> = { status: "completed", balance: { $gt: 0n } };
