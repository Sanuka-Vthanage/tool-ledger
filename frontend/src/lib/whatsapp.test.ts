import type { CustomerRef } from "@/lib/types";
import { invoiceMessage, whatsappLink } from "@/lib/whatsapp";

const customer: CustomerRef = { id: "a", display_name: "Mr. Perera", phone: "+94771234567", whatsapp: null };

test("a link has only the digits of the number, and keeps every character of the text", () => {
  expect(whatsappLink("+94 77-123 4567")).toBe("https://wa.me/94771234567");
  const text = "Silva & Sons #1?\nනිමල් பெரேரா 100%";
  const link = new URL(whatsappLink("+94771234567", text));
  expect(link.pathname).toBe("/94771234567");
  expect([...link.searchParams]).toEqual([["text", text]]);
});

test("the message has the amounts, and a note when there is one", () => {
  const amounts: [string, string][] = [["Billed", "Rs. 50.00"], ["In credit", "Rs. 10.00"]];
  const invoice = { customer, number: "INV-0012", shop: "Perera Tools", amounts };
  expect(invoiceMessage(invoice)).toBe("Hello Mr. Perera,\nYour invoice INV-0012 from Perera Tools.\nBilled: Rs. 50.00\nIn credit: Rs. 10.00\nThank you.");
  expect(invoiceMessage({ ...invoice, note: "1 tool still out." })).toContain("In credit: Rs. 10.00\n1 tool still out.\nThank you.");
});

test("a customer without a name is not greeted by their number", () => {
  expect(invoiceMessage({ customer: { ...customer, display_name: "+94771234567" }, number: "INV-1", shop: "Shop", amounts: [] })).toMatch(/^Hello,\n/);
});
