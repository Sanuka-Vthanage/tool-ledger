import { isPositive, rupees } from "@/lib/money";
import type { ArchiveKind, Customer, Item, RentalSummary, SaleSummary, User } from "@/lib/types";

/** What can be archived, and what the popup says will happen. */
export interface Archivable {
  kind: ArchiveKind;
  id: string | number;
  name: string;
  effect: string;
}

export const archivePath = ({ kind, id }: Pick<Archivable, "kind" | "id">) => `/archive/${kind}/${id}`;

const income = (paid: string) => (isPositive(paid) ? ` The ${rupees(paid)} paid no longer counts as income.` : "");

export const saleToArchive = (sale: SaleSummary): Archivable => ({
  kind: "sales",
  id: sale.id,
  name: sale.invoice_no,
  effect: `What was sold goes back in stock.${income(sale.paid)}`,
});

export const rentalToArchive = ({ id, invoice_no, totals }: RentalSummary): Archivable => ({
  kind: "rentals",
  id,
  name: invoice_no,
  effect: `Tools still out and goods sold go back in stock, but not tools that came back damaged or lost.${income(totals.paid)}`,
});

export const customerToArchive = (customer: Pick<Customer, "id" | "display_name">): Archivable => ({
  kind: "customers",
  id: customer.id,
  name: customer.display_name,
  effect: "They can no longer be chosen for a sale or rental. The ones they have stay as they are.",
});

export const itemToArchive = (item: Item): Archivable => ({
  kind: "items",
  id: item.id,
  name: item.name,
  effect: "It can no longer be sold or rented. Older sales and rentals still show it.",
});

export const userToArchive = (user: User): Archivable => ({
  kind: "users",
  id: user.id,
  name: user.full_name,
  effect: "They are signed out and can no longer sign in. What they recorded stays.",
});
