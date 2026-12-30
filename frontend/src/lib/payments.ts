import { showDate } from "@/lib/dates";
import type { Payment } from "@/lib/types";

/** The day of the last payment that counts, for the "Paid" stamp. Null when there was nothing to pay. */
export function paidOn(payments: Payment[]): string | null {
  const times = payments.filter((payment) => !payment.voided && payment.kind === "payment").map((payment) => new Date(payment.paid_at).getTime());
  return times.length === 0 ? null : showDate(new Date(Math.max(...times)).toISOString());
}
