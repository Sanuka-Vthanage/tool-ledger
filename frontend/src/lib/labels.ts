import type { Tone } from "@/components/app/StatusBadge";
import type { Condition, Method, RentalStatus, Role, SaleStatus } from "@/lib/types";

export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", cashier: "Cashier", rental_clerk: "Rental clerk", storekeeper: "Storekeeper" };
export const ROLE_HINTS: Record<Role, string> = {
  owner: "Everything, including staff accounts and voiding.",
  cashier: "Sales and customers.",
  rental_clerk: "Rentals and customers.",
  storekeeper: "Inventory and stock adjustments.",
};
export const METHOD_LABELS: Record<Method, string> = { cash: "Cash", card: "Card", bank: "Bank transfer", credit: "Credit" };
export const CONDITION_LABELS: Record<Condition, string> = { ok: "Good", damaged: "Damaged", lost: "Lost" };

export const STATUS: Record<RentalStatus | SaleStatus, { label: string; tone: Tone }> = {
  active: { label: "Out", tone: "info" },
  partially_returned: { label: "Partly returned", tone: "warning" },
  returned_unpaid: { label: "Returned, unpaid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  cancelled: { label: "Cancelled", tone: "muted" },
  completed: { label: "Completed", tone: "success" },
};

const REASONS: Record<string, string> = {
  purchase: "Purchase",
  opening_stock: "Opening stock",
  sale: "Sold",
  rent_out: "Rented out",
  rent_return: "Returned",
  rent_return_void: "Return voided",
  damage: "Damaged or lost",
  damage_void: "Damage voided",
  adjustment: "Adjustment",
  sale_void: "Sale voided",
  archived: "Archived",
  restored: "Restored from the archive",
};
export const reasonLabel = (reason: string): string => REASONS[reason] ?? reason.replace(/_/g, " ");

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Card and bank payments have a slip or receipt number; cash and credit do not. */
export const hasReference = (method: string): boolean => method === "card" || method === "bank";
