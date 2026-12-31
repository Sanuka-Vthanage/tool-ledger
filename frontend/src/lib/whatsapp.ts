import type { CustomerRef } from "@/lib/types";

/** Opens a chat with this number, with the text typed in but not sent. A link cannot attach a file. */
export function whatsappLink(phone: string, text?: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** The message that goes with an invoice. */
export function invoiceMessage({ customer, number, shop, amounts, note }: { customer: CustomerRef; number: string; shop: string; amounts: [string, string][]; note?: string }): string {
  // A customer without a name is shown by their number.
  const named = customer.display_name !== customer.phone;
  return [
    named ? `Hello ${customer.display_name},` : "Hello,",
    `Your invoice ${number} from ${shop}.`,
    ...amounts.map(([label, amount]) => `${label}: ${amount}`),
    ...(note ? [note] : []),
    "Thank you.",
  ].join("\n");
}
