import type { Tx } from "../db/store.js";
import type { Department, Payment, PaymentKind } from "../db/types.js";
import type { Cents } from "../money.js";

export interface MoneyDetails {
  method: string;
  by: number;
  paidBy?: string | null;
  reference?: string | null;
  note?: string | null;
}

interface NewPayment extends MoneyDetails {
  rentalId?: number;
  saleId?: number;
  amount: Cents;
  department: Department;
  kind?: PaymentKind;
  at: Date;
  sourceId?: number;
  withSale?: boolean;
}

export function addPayment(tx: Tx, payment: NewPayment): Payment {
  return tx.add("payments", {
    rental_id: payment.rentalId ?? null,
    sale_id: payment.saleId ?? null,
    amount: payment.amount,
    method: payment.method,
    department: payment.department,
    kind: payment.kind ?? "payment",
    with_sale: payment.withSale ?? false,
    paid_by: payment.paidBy || null,
    reference: payment.reference || null,
    note: payment.note || null,
    paid_at: payment.at,
    source_payment_id: payment.sourceId ?? null,
    group_id: null,
    created_by_id: payment.by,
    created_at: tx.now,
    voided: false,
    void_reason: null,
  });
}
