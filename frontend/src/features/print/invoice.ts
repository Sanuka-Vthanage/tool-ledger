/** What an invoice says, ready to read. The standard design and the shop's own design both show exactly this. */
import { showDate, showDateTime } from "@/lib/dates";
import { CONDITION_LABELS, METHOD_LABELS, plural } from "@/lib/labels";
import { isPositive, rupees, toCents } from "@/lib/money";
import { paidOn } from "@/lib/payments";
import type { CustomerRef, Payment, Rental, Sale } from "@/lib/types";

export type Status = { label: string; tone: "good" | "due" | "plain"; stamp?: { date: string | null } };
export type Row = { key: string; name: string; detail?: string; quantity: number; price: string; amount: string };
export type Group = { caption: string; priceLabel: string; rows: Row[] };
type Pair = [label: string, value: string];

export type InvoiceView = {
  title: string;
  number: string;
  status: Status;
  /** Who to send it to. Null for a walk-in customer. */
  customer: CustomerRef | null;
  billedTo: { name: string; address: string | null; phone: string | null };
  facts: Pair[];
  /** Only groups that have rows. */
  groups: Group[];
  totals: Pair[];
  /** The last and most important amount: what is still owed, or in credit. */
  balance: Pair;
  note?: string;
  payments: { key: string; label: string; detail: string; amount: string }[];
  /** What to tell the customer on WhatsApp. Without it, the invoice cannot be sent. */
  message?: { amounts: Pair[]; note?: string };
};

/** How far a bill has been paid. A paid one is stamped with the day of the last payment. */
function paidStatus(balance: string, paid: string, payments: Payment[]): Status {
  if ((toCents(balance) ?? 0) <= 0) return { label: "Paid", tone: "good", stamp: { date: paidOn(payments) } };
  return { label: isPositive(paid) ? "Part paid" : "Unpaid", tone: "due" };
}

const billedTo = (customer: CustomerRef | null, address: string | null): InvoiceView["billedTo"] => ({
  name: customer?.display_name ?? "Walk-in customer",
  address,
  // A customer without a name is shown by their number, which is not repeated.
  phone: customer && customer.phone !== customer.display_name ? customer.phone : null,
});

function paymentLabel(payment: Payment): string {
  if (payment.kind === "deposit_held") return "Deposit held";
  if (payment.kind === "deposit_refund") return "Deposit given back";
  if (payment.kind === "refund") return "Credit given back";
  return payment.from_deposit ? "From deposit" : "Payment";
}

const showPayments = (payments: Payment[]): InvoiceView["payments"] =>
  payments
    .filter((payment) => !payment.voided)
    .map((payment) => ({
      key: String(payment.id),
      label: paymentLabel(payment),
      detail: [showDate(payment.paid_at), METHOD_LABELS[payment.method] ?? payment.method, payment.reference && `Ref ${payment.reference}`, payment.paid_by && `${payment.kind === "refund" ? "To" : "By"} ${payment.paid_by}`]
        .filter(Boolean)
        .join(" · "),
      amount: rupees(payment.amount),
    }));

const withRows = (groups: Group[]) => groups.filter((group) => group.rows.length > 0);

export function saleInvoice(sale: Sale): InvoiceView {
  const cancelled = sale.status === "cancelled";
  const balance: Pair = ["Balance due", rupees(sale.balance)];
  return {
    title: "Invoice",
    number: sale.invoice_no,
    status: cancelled ? { label: "Cancelled", tone: "plain" } : paidStatus(sale.balance, sale.paid, sale.payments),
    customer: sale.customer,
    billedTo: billedTo(sale.customer, sale.customer_address),
    facts: [
      ["Date", showDate(sale.created_at)],
      ["Payment", METHOD_LABELS[sale.payment_method] ?? sale.payment_method],
      ...(sale.created_by ? ([["Served by", sale.created_by]] as Pair[]) : []),
    ],
    groups: withRows([
      {
        caption: "Items",
        priceLabel: "Unit price",
        rows: sale.items.map((line) => ({ key: String(line.id), name: line.name, detail: line.sku, quantity: line.quantity, price: rupees(line.unit_price), amount: rupees(line.line_total) })),
      },
    ]),
    totals: [
      ["Subtotal", rupees(sale.subtotal)],
      ...(isPositive(sale.discount) ? ([["Discount", rupees(-(toCents(sale.discount) ?? 0))]] as Pair[]) : []),
      ["Total", rupees(sale.total)],
      ["Paid", rupees(sale.paid)],
    ],
    balance,
    payments: showPayments(sale.payments),
    ...(cancelled ? {} : { message: { amounts: [["Total", rupees(sale.total)], ["Paid", rupees(sale.paid)], balance] } }),
  };
}

export function rentalInvoice(rental: Rental): InvoiceView {
  const { totals } = rental;
  const out = rental.items.filter((item) => item.remaining > 0);
  const inCredit = isPositive(totals.credit);
  const bill: Pair[] = [
    ["Billed", rupees(totals.billed)],
    ["Paid", rupees(totals.paid)],
  ];
  const balance: Pair = inCredit ? ["In credit", rupees(totals.credit)] : ["Balance due", rupees(totals.balance)];
  const note = out.length > 0 ? { note: `${plural(totals.items_out, "tool")} still out. Rent so far: ${rupees(totals.running_charge)}, billed on return.` } : {};
  return {
    title: "Rental invoice",
    number: rental.invoice_no,
    status: out.length > 0 ? { label: "Tools out", tone: "plain" } : inCredit ? { label: "In credit", tone: "good" } : paidStatus(totals.balance, totals.paid, rental.payments),
    customer: rental.customer,
    billedTo: billedTo(rental.customer, rental.customer_address),
    facts: [
      ["Taken", showDateTime(rental.rented_out_at)],
      ...(rental.taken_by ? ([["Taken by", rental.taken_by]] as Pair[]) : []),
      ["Due back", rental.due_at ? showDateTime(rental.due_at) : "No due date"],
      ...(rental.site_address ? ([["Site", rental.site_address]] as Pair[]) : []),
    ],
    groups: withRows([
      {
        caption: "Tools returned",
        priceLabel: "Days",
        rows: rental.returns
          .filter((event) => !event.voided)
          .flatMap((event) =>
            event.lines.map((line) => ({
              key: `${event.id}-${line.id}`,
              name: line.name,
              detail: [`Returned ${showDate(event.returned_at)}${event.returned_by ? ` by ${event.returned_by}` : ""}`, line.condition !== "ok" && `${CONDITION_LABELS[line.condition]}: ${rupees(line.damage_charge)}`]
                .filter(Boolean)
                .join(" · "),
              quantity: line.quantity,
              price: String(line.days_charged),
              amount: rupees((toCents(line.charge) ?? 0) + (toCents(line.damage_charge) ?? 0)),
            })),
          ),
      },
      {
        caption: "Goods sold",
        priceLabel: "Unit price",
        rows: rental.sale_lines
          .filter((line) => !line.voided)
          .map((line) => ({ key: String(line.id), name: line.name, detail: line.sku, quantity: line.quantity, price: rupees(line.unit_price), amount: rupees(line.line_total) })),
      },
      {
        caption: "Tools still out",
        priceLabel: "Day rate",
        rows: out.map((item) => ({ key: String(item.id), name: item.name, detail: item.sku, quantity: item.remaining, price: rupees(item.daily_rate), amount: "On return" })),
      },
    ]),
    totals: bill,
    balance,
    ...note,
    payments: showPayments(rental.payments),
    ...(totals.status === "cancelled" ? {} : { message: { amounts: [...bill, balance], ...note } }),
  };
}
