import DOMPurify from "dompurify";

import type { InvoiceView } from "@/features/print/invoice";
import { checkTemplate, type Data, fillTemplate } from "@/features/print/template";
import type { Shop } from "@/lib/types";

/** The values of the placeholders, which are described in template.ts. */
export function invoiceData(view: InvoiceView, shop: Shop, logo: string | null): Data {
  const pairs = (list: [string, string][]) => list.map(([label, value]) => ({ label, value }));
  return {
    shop_name: shop.name,
    shop_address: shop.address ?? "",
    shop_phone: shop.phone ?? "",
    shop_logo: logo ?? "",
    title: view.title,
    invoice_no: view.number,
    status: view.status.label,
    paid_stamp_date: view.status.stamp?.date ?? "",
    customer_name: view.billedTo.name,
    customer_address: view.billedTo.address ?? "",
    customer_phone: view.billedTo.phone ?? "",
    facts: pairs(view.facts),
    groups: view.groups.map((group) => ({
      caption: group.caption,
      price_label: group.priceLabel,
      rows: group.rows.map((row) => ({ name: row.name, detail: row.detail ?? "", quantity: String(row.quantity), price: row.price, amount: row.amount })),
    })),
    totals: pairs(view.totals),
    balance_label: view.balance[0],
    balance: view.balance[1],
    note: view.note ?? "",
    has_payments: view.payments.length > 0 ? "yes" : "",
    payments: view.payments.map(({ label, detail, amount }) => ({ label, detail, amount })),
  };
}

const cleanCss = (css: string) =>
  css
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\((?!\s*['"]?\s*(data:image\/|#))[^)]*\)/gi, "none")
    // The page's own root is not part of the invoice.
    .replace(/:root\b/g, ":host");

/** Nothing in a design may run or load anything. The file comes from outside, so this is done each time it is shown. */
function clean(html: string): HTMLElement {
  const root = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    ADD_TAGS: ["style"],
    FORBID_TAGS: ["a", "form", "input", "button", "select", "textarea", "video", "audio", "source", "picture", "dialog"],
    FORBID_ATTR: ["srcset", "background", "poster", "action", "tabindex", "autofocus", "contenteditable", "popover"],
  }) as HTMLElement | null;
  if (!root) throw new Error("The design is empty.");
  for (const element of root.querySelectorAll("*")) {
    for (const name of ["src", "href", "xlink:href"]) if (element.hasAttribute(name) && !/^(data:image\/|#)/.test(element.getAttribute(name) ?? "")) element.removeAttribute(name);
    const style = element.getAttribute("style");
    if (style) element.setAttribute("style", cleanCss(style));
    if (element.localName === "style") element.textContent = cleanCss(element.textContent);
    if (element.localName === "img") {
      if (!element.hasAttribute("src")) element.remove();
      else if (!element.hasAttribute("alt")) element.setAttribute("alt", "");
    }
  }
  return root;
}

const squash = (text: string) => text.replace(/\s+/g, "");

/** The invoice in the shop's own design, as an <html> element. Throws when the design cannot be used. */
export function drawInvoice(html: string, view: InvoiceView, shop: Shop, logo: string | null): HTMLElement {
  if (checkTemplate(html).length > 0) throw new Error("The design does not pass the checks.");
  const root = clean(fillTemplate(html, invoiceData(view, shop, logo)));
  // An invoice without its number, lines or amounts is worse than one in the standard design.
  const text = squash(root.querySelector("body")?.textContent ?? "");
  const needed = [view.number, view.balance[1], ...view.totals.map(([, value]) => value), ...view.groups.flatMap((group) => group.rows.flatMap((row) => [row.name, row.amount]))];
  if (needed.some((value) => !text.includes(squash(value)))) throw new Error("The design leaves something out.");
  return root;
}

/** The same, or null when the design cannot be used. */
export function tryDraw(...design: Parameters<typeof drawInvoice>): HTMLElement | null {
  try {
    return drawInvoice(...design);
  } catch {
    return null;
  }
}
