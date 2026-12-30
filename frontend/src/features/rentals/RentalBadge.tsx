import { StampMark } from "@/components/app/Stamp";
import { StatusBadge } from "@/components/app/StatusBadge";
import { STATUS, plural } from "@/lib/labels";
import type { RentalStatus } from "@/lib/types";

/** A rental's status; a late one says how late instead. */
export function RentalBadge({ status, overdue, overdue_days }: { status: RentalStatus; overdue: boolean; overdue_days: number }) {
  if (overdue) return <StatusBadge tone="danger">{plural(overdue_days, "day")} overdue</StatusBadge>;
  if (status === "paid") return <StampMark>{STATUS.paid.label}</StampMark>;
  return <StatusBadge tone={STATUS[status].tone}>{STATUS[status].label}</StatusBadge>;
}
