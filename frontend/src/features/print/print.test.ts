import { drawInvoice } from "@/features/print/draw";
import { rentalInvoice, saleInvoice } from "@/features/print/invoice";
import { EXAMPLE, PROMPT } from "@/features/print/prompt";
import { SAMPLES } from "@/features/print/sample";
import { checkTemplate, type Data, fillTemplate } from "@/features/print/template";
import type { Rental, Sale } from "@/lib/types";

const SHOP = { name: "Perera & Sons", address: "1 Galle Road\nColombo", phone: "011 222 3333" };
const LOGO = "data:image/png;base64,iVBORw0KGgo=";
const sample = (value: string) => SAMPLES.find((one) => one.value === value)!.view;
const text = (root: HTMLElement) => root.querySelector("body")!.textContent.replace(/\s+/g, " ");

const SALE: Sale = {
  id: "a", invoice_no: "S-1", customer: null, customer_address: null, status: "completed", payment_method: "cash", created_at: "2026-03-03T05:00:00Z", created_by: null, note: null,
  subtotal: "10.00", discount: "0.00", total: "10.00", paid: "0.00", balance: "10.00", items: [{ id: 1, item_id: "i", sku: "X", name: "Nail", quantity: 1, unit_price: "10.00", line_total: "10.00" }], payments: [],
};
const RENTAL: Rental = {
  id: "r", invoice_no: "R-1", customer: { id: "c", display_name: "+94770000000", phone: "+94770000000", whatsapp: null }, customer_address: null, rented_out_at: "2026-03-01T03:30:00Z", due_at: null, created_at: "2026-03-01T03:30:00Z",
  created_by: null, site_address: null, taken_by: null, note: null, suggested_deposit: "0.00", deposits: [], returns: [], sale_lines: [], payments: [],
  items: [{ id: 1, item_id: "a", sku: "RH-1", name: "Hammer", quantity: 2, remaining: 0, daily_rate: "5.00", weekly_rate: null, monthly_rate: null, sale_price: "0.00" }],
  totals: { billed: "10.00", rental_charges: "10.00", sale_charges: "0.00", damage_charges: "0.00", paid: "15.00", balance: "0.00", credit: "5.00", running_charge: "0.00", items_out: 0, status: "paid", overdue: false, overdue_days: 0 },
};

describe("what an invoice says", () => {
  test("a sale: unpaid, part paid, paid and cancelled", () => {
    expect(saleInvoice(SALE)).toMatchObject({ status: { label: "Unpaid" }, billedTo: { name: "Walk-in customer", phone: null }, balance: ["Balance due", "Rs. 10.00"], payments: [] });
    expect(saleInvoice(SALE).totals.map(([label]) => label)).toEqual(["Subtotal", "Total", "Paid"]);
    expect(sample("part").status).toEqual({ label: "Part paid", tone: "due" });
    expect(sample("paid")).toMatchObject({ status: { label: "Paid", stamp: { date: "3 Mar 2026" } }, totals: [["Subtotal", "Rs. 47,100.00"], ["Discount", "−Rs. 1,100.00"], ["Total", "Rs. 46,000.00"], ["Paid", "Rs. 46,000.00"]] });
    const cancelled = saleInvoice({ ...SALE, status: "cancelled" });
    expect([cancelled.status.label, cancelled.message]).toEqual(["Cancelled", undefined]);
  });

  test("a rental: tools out, and in credit", () => {
    const out = sample("rental");
    expect(out.status.label).toBe("Tools out");
    expect(out.groups.map((group) => group.caption)).toEqual(["Tools returned", "Goods sold", "Tools still out"]);
    expect(out.note).toBe("1 tool still out. Rent so far: Rs. 1,500.00, billed on return.");
    expect(out.message?.note).toBe(out.note);
    const credit = rentalInvoice(RENTAL);
    expect(credit).toMatchObject({ status: { label: "In credit" }, balance: ["In credit", "Rs. 5.00"], groups: [], billedTo: { phone: null } });
    expect(credit.note).toBeUndefined();
  });
});

describe("filling in a template", () => {
  test("values are escaped, lists repeat and empty parts are left out", () => {
    const data: Data = { a: "<b>\"&'", none: "", list: [{ x: "1" }, { x: "2", a: "in" }], empty: [] };
    expect(fillTemplate("{{a}}|{{#none}}no{{/none}}{{^none}}yes{{/none}}|{{#list}}{{ x }}{{a}};{{/list}}|{{#empty}}no{{/empty}}{{^empty}}-{{/empty}}", data)).toBe("&lt;b&gt;&quot;&amp;&#39;|yes|1&lt;b&gt;&quot;&amp;&#39;;2in;|-");
  });

  test("placeholders in a value are not filled in again", () => {
    expect(fillTemplate("{{a}}", { a: "{{b}}", b: "secret" })).toBe("{{b}}");
  });
});

describe("checking a design", () => {
  const change = (from: string, to: string) => {
    expect(EXAMPLE).toContain(from);
    return checkTemplate(EXAMPLE.replace(from, to)).join("\n");
  };
  test("the example in the prompt passes", () => {
    expect(checkTemplate(EXAMPLE)).toEqual([]);
    expect(PROMPT).toContain(EXAMPLE);
    expect(change("th, td {", "@media (min-width: 800px) { p { max-width: 900px; border-width: 2px } } th, td {")).toBe("");
  });

  test.each([
    ["{{balance}}", "", "{{balance}} is missing"],
    ["{{balance}}", "<!-- {{balance}} -->", "{{balance}} is missing"],
    ["{{balance}}", "{{#note}}{{balance}}{{/note}}", "{{balance}} is missing"],
    ["{{amount}}</td></tr>\n      {{/rows}}", "</td></tr>\n      {{/rows}}", "{{amount}} is missing inside {{#rows}}"],
    ["{{title}}", "{{customer_email}}", "{{customer_email}} is not known"],
    ["{{title}}", "{{ invoice.title }}", "is not a placeholder"],
    ["{{title}}", "{{quantity}}", "{{quantity}} is not known"],
    ["{{title}}", "{{facts}}", "{{facts}} is a list"],
    ["{{/rows}}", "", "{{#rows}} is never closed"],
    ["{{/note}}", "", "{{/note}}"],
    ["</body>", "<script>alert(1)</script></body>", "Remove <script>"],
    ["<header>", '<header onclick="x()">', "Scripts are not allowed"],
    ["</body>", '<img src="https://example.com/a.png"></body>', "Pictures must be inside the file"],
    ["</body>", '<img src="logo.png"></body>', "Pictures must be inside the file"],
    ["<style>", '<link rel="stylesheet" href="https://example.com/a.css"><style>', "Remove <link>"],
    ["<style>", "<style>@import 'https://example.com/a.css';", "@import"],
    ["<style>", "<style>p { background: url( 'https://example.com/a.png' ) }", "url()"],
    ["<style>", "<style>footer { position: fixed }", "position"],
    ["<style>", "<style>.page { width: 210mm }", "width: 210mm"],
    ["<style>", "<style>.page { min-height: 100vh }", "min-height: 100vh"],
    ["<style>", "<style>p { color: {{status}} }", "inside <style>"],
  ])("%j as %j is refused", (from, to, problem) => {
    expect(change(from, to)).toContain(problem);
  });

  test("other files are refused", () => {
    expect(checkTemplate("just text")).toEqual(["This is not an HTML file."]);
    expect(checkTemplate(`<p>${"x".repeat(310 * 1024)}</p>`)[0]).toContain("too large");
  });
});

describe("drawing a design", () => {
  test.each(SAMPLES.map(({ value, view }) => [value, view] as const))("all lines and amounts are there: %s", (_, view) => {
    const root = drawInvoice(EXAMPLE, view, SHOP, LOGO);
    for (const value of [view.number, "Perera & Sons", view.status.label, ...view.balance, ...view.totals.flat(), ...view.groups.flatMap((group) => [group.caption, ...group.rows.map((row) => row.amount)]), ...view.payments.map((one) => one.amount)])
      expect(text(root)).toContain(value);
    // The lists stay inside their tables.
    expect(root.querySelectorAll("tbody tr").length).toBeGreaterThanOrEqual(view.groups.flatMap((group) => group.rows).length);
    expect(root.querySelector("img")?.getAttribute("src")).toBe(LOGO);
    expect(root.querySelector("style")?.textContent).toContain("border-collapse");
  });

  test("a name cannot add anything to the page", () => {
    const view = { ...sample("paid"), billedTo: { name: '<img src=x onerror="alert(1)"><script>alert(1)</script>', address: null, phone: null } };
    const root = drawInvoice(EXAMPLE, view, SHOP, null);
    expect(root.querySelectorAll("img, script")).toHaveLength(0);
    expect(text(root)).toContain("<script>alert(1)</script>");
  });

  test("links go, and a design that hides lines in an attribute is refused", () => {
    const linked = drawInvoice(EXAMPLE.replace("{{shop_phone}}", '<a href="https://example.com">{{shop_phone}}</a>'), sample("paid"), SHOP, null);
    expect(linked.querySelector("a")).toBeNull();
    expect(text(linked)).toContain(SHOP.phone);
    expect(() => drawInvoice(EXAMPLE.replace("<strong>{{balance}}</strong>", '<i title="{{balance}}"></i>'), sample("part"), SHOP, null)).toThrow();
    expect(() => drawInvoice(EXAMPLE.replace("{{balance}}", ""), sample("part"), SHOP, null)).toThrow();
  });
});
