/** Invented invoices to preview a design with. */
import { type InvoiceView, rentalInvoice, saleInvoice } from "@/features/print/invoice";
import type { Payment, Rental, Sale } from "@/lib/types";

const CUSTOMER = { id: "sample", display_name: "Nimal Perera", phone: "+94771234567", whatsapp: null };
const ADDRESS = "25 Temple Road\nNugegoda";

const payment = (id: number, amount: string, more: Partial<Payment> = {}): Payment => ({
  id, amount, method: "cash", kind: "payment", department: "sales", paid_at: "2026-03-03T05:00:00Z", paid_by: null, reference: null, note: null, from_deposit: false, voided: false, void_reason: null, created_by: "Kamal Silva", ...more,
});

const PAID: Sale = {
  id: "sample", invoice_no: "S-2026-0042", customer: CUSTOMER, customer_address: ADDRESS, status: "completed", payment_method: "cash", created_at: "2026-03-03T05:00:00Z", created_by: "Kamal Silva", note: null,
  subtotal: "47100.00", discount: "1100.00", total: "46000.00", paid: "46000.00", balance: "0.00",
  items: [
    { id: 1, item_id: "a", sku: "RH-1", name: "Rotary hammer", quantity: 1, unit_price: "45000.00", line_total: "45000.00" },
    { id: 2, item_id: "b", sku: "CD-9", name: "Cutting disc 230 mm, for stone and concrete", quantity: 6, unit_price: "350.00", line_total: "2100.00" },
  ],
  payments: [payment(1, "46000.00")],
};

const PART_PAID: Sale = { ...PAID, invoice_no: "S-2026-0043", customer: null, customer_address: null, payment_method: "credit", paid: "20000.00", balance: "26000.00", payments: [payment(1, "20000.00", { method: "bank", reference: "TR-5521" })] };

const RENTAL: Rental = {
  id: "sample", invoice_no: "R-2026-0017", customer: CUSTOMER, customer_address: ADDRESS, rented_out_at: "2026-03-01T03:30:00Z", due_at: "2026-03-08T03:30:00Z", created_at: "2026-03-01T03:30:00Z", created_by: "Kamal Silva",
  site_address: "Site 4, Galle Road", taken_by: "Sunil Fernando", note: null, suggested_deposit: "5000.00", deposits: [],
  totals: { billed: "4850.00", rental_charges: "4500.00", sale_charges: "350.00", damage_charges: "0.00", paid: "3000.00", balance: "1850.00", credit: "0.00", running_charge: "1500.00", items_out: 1, status: "partially_returned", overdue: false, overdue_days: 0 },
  items: [{ id: 1, item_id: "a", sku: "RH-1", name: "Rotary hammer", quantity: 2, remaining: 1, daily_rate: "1500.00", weekly_rate: null, monthly_rate: null, sale_price: "45000.00" }],
  sale_lines: [{ id: 1, item_id: "b", sku: "CD-9", name: "Cutting disc 230 mm", quantity: 1, unit_price: "350.00", line_total: "350.00", created_at: "2026-03-01T03:30:00Z", created_by: "Kamal Silva", voided: false, void_reason: null }],
  returns: [
    {
      id: 1, returned_at: "2026-03-04T03:30:00Z", returned_by: "Sunil Fernando", note: null, created_by: "Kamal Silva", voided: false, void_reason: null,
      lines: [{ id: 1, name: "Rotary hammer", quantity: 1, condition: "ok", days_charged: 3, charge: "4500.00", damage_charge: "0.00" }],
    },
  ],
  payments: [payment(1, "5000.00", { kind: "deposit_held", department: "rental" }), payment(2, "3000.00", { department: "rental", method: "card", reference: "4411" })],
};

export const SAMPLES: { value: string; label: string; view: InvoiceView }[] = [
  { value: "paid", label: "Paid sale", view: saleInvoice(PAID) },
  { value: "part", label: "Part-paid sale", view: saleInvoice(PART_PAID) },
  { value: "rental", label: "Rental", view: rentalInvoice(RENTAL) },
];
