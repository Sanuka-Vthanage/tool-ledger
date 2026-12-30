import { StampMark } from "@/components/app/Stamp";
import { StatusBadge } from "@/components/app/StatusBadge";
import { isPositive } from "@/lib/money";
import type { SaleSummary } from "@/lib/types";

/** Whether a sale is settled. */
export function SaleBadge({ sale }: { sale: Pick<SaleSummary, "status" | "balance" | "paid"> }) {
  if (sale.status === "cancelled") return <StatusBadge tone="muted">Cancelled</StatusBadge>;
  if (!isPositive(sale.balance)) return <StampMark>Paid</StampMark>;
  return <StatusBadge tone="warning">{isPositive(sale.paid) ? "Partly paid" : "Unpaid"}</StatusBadge>;
}
