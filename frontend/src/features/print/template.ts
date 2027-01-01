/**
 * The files shops make for their own invoice design: HTML with placeholders.
 *   {{name}}              a value, always escaped
 *   {{#name}}…{{/name}}   repeated for each entry of a list, or shown once when a value is there
 *   {{^name}}…{{/name}}   shown when a list or value is empty
 * They are filled in as text, before the browser reads the HTML: it would move a loose {{#rows}} out of its table.
 */
export type Data = { [name: string]: string | Data[] };

/** In bytes. The server has the same limit. */
export const MAX_DESIGN = 300 * 1024;

type Spec = { [name: string]: { about: string; required?: true; always?: true; list?: Spec } };

/** Every placeholder there is. The checks and the prompt for the AI are both made from this. */
export const PLACEHOLDERS: Spec = {
  shop_name: { about: "the shop's name", required: true, always: true },
  shop_address: { about: "the shop's address, can have several lines" },
  shop_phone: { about: "the shop's phone number" },
  shop_logo: { about: 'the shop\'s logo, only for the src of an <img>: {{#shop_logo}}<img src="{{shop_logo}}" alt="">{{/shop_logo}}' },
  title: { about: '"Invoice" or "Rental invoice"', always: true },
  invoice_no: { about: 'the invoice number, for example "S-2026-0042"', required: true, always: true },
  status: { about: '"Paid", "Part paid", "Unpaid", "Cancelled", "Tools out" or "In credit"', required: true, always: true },
  paid_stamp_date: { about: "the day it was fully paid; empty when it is not paid" },
  customer_name: { about: "the customer's name", required: true, always: true },
  customer_address: { about: "the customer's address, can have several lines" },
  customer_phone: { about: "the customer's phone number" },
  facts: {
    about: "details of the invoice, such as Date, Payment, Served by, Taken, Due back and Site",
    list: { label: { about: 'for example "Date"', always: true }, value: { about: 'for example "3 Mar 2026"', always: true } },
  },
  groups: {
    about: 'the tables of the invoice. A sale has one, "Items". A rental can have "Tools returned", "Goods sold" and "Tools still out"',
    required: true,
    list: {
      caption: { about: 'the name of the table, for example "Items"', always: true },
      price_label: { about: 'the heading of the price column: "Unit price", "Days" or "Day rate"', always: true },
      rows: {
        about: "the lines of this table",
        required: true,
        list: {
          name: { about: "what was sold or rented", required: true, always: true },
          detail: { about: "a smaller second line, such as the item code or the day it came back" },
          quantity: { about: "how many", required: true, always: true },
          price: { about: "the price of one, the number of days, or the rate for a day", always: true },
          amount: { about: 'the amount of the line, for example "Rs. 1,500.00"', required: true, always: true },
        },
      },
    },
  },
  totals: {
    about: "the amounts under the tables, such as Subtotal, Discount, Total, Billed and Paid",
    required: true,
    list: { label: { about: 'for example "Total"', required: true, always: true }, value: { about: 'for example "Rs. 1,500.00"', required: true, always: true } },
  },
  balance_label: { about: '"Balance due" or "In credit"', required: true, always: true },
  balance: { about: "the final amount, the most important one on the page", required: true, always: true },
  note: { about: "a sentence about tools that are still out" },
  has_payments: { about: "filled when there are payments; use it to show a heading above them once" },
  payments: {
    about: "the payments and deposits so far",
    list: {
      label: { about: 'for example "Payment" or "Deposit held"', always: true },
      detail: { about: "the day, the method and the reference", always: true },
      amount: { about: 'for example "Rs. 500.00"', always: true },
    },
  },
};

type Node = { kind: "text"; text: string } | { kind: "value"; name: string } | { kind: "part"; name: string; empty: boolean; nodes: Node[] };

const TAG = /\{\{([^{}]*)\}\}/g;

/** The template as a tree. What cannot be read is added to `problems`. */
function parse(source: string, problems: string[]): Node[] {
  const root: Node[] = [];
  const open: { name: string; nodes: Node[] }[] = [{ name: "", nodes: root }];
  const top = () => open[open.length - 1]!;
  let from = 0;
  for (const match of source.matchAll(TAG)) {
    top().nodes.push({ kind: "text", text: source.slice(from, match.index) });
    from = match.index + match[0].length;
    const [, sign = "", name] = /^\s*([#^/]?)\s*([a-z_]+)\s*$/.exec(match[1] ?? "") ?? [];
    if (!name) problems.push(`${match[0]} is not a placeholder.`);
    else if (sign === "") top().nodes.push({ kind: "value", name });
    else if (sign === "/") {
      if (open.length > 1 && top().name === name) open.pop();
      else problems.push(`{{/${name}}} closes something that is not open there.`);
    } else {
      const nodes: Node[] = [];
      top().nodes.push({ kind: "part", name, empty: sign === "^", nodes });
      open.push({ name, nodes });
    }
  }
  root.push({ kind: "text", text: source.slice(from) });
  for (const { name } of open.slice(1)) problems.push(`{{#${name}}} is never closed with {{/${name}}}.`);
  return root;
}

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string) => text.replace(/[&<>"']/g, (one) => ENTITIES[one] ?? one);

/** Fills in a template that passed checkTemplate(). A name is looked for in the innermost list first. */
export function fillTemplate(source: string, data: Data): string {
  const write = (nodes: Node[], scopes: Data[]): string =>
    nodes
      .map((node) => {
        if (node.kind === "text") return node.text;
        const value = scopes.find((scope) => Object.hasOwn(scope, node.name))?.[node.name] ?? "";
        if (node.kind === "value") return typeof value === "string" ? escape(value) : "";
        if (node.empty) return value.length === 0 ? write(node.nodes, scopes) : "";
        if (typeof value === "string") return value ? write(node.nodes, scopes) : "";
        return value.map((entry) => write(node.nodes, [entry, ...scopes])).join("");
      })
      .join("");
  return write(parse(source, []), [data]);
}

/** Checks the names, and returns the required ones that would not always be shown. */
function checkNames(nodes: Node[], problems: string[]): string[] {
  const shown = new Set<string>();
  const walk = (list: Node[], scopes: { path: string; spec: Spec }[], sure: boolean) => {
    for (const node of list) {
      if (node.kind === "text") continue;
      const scope = scopes.find(({ spec }) => Object.hasOwn(spec, node.name));
      const found = scope?.spec[node.name];
      if (!scope || !found) {
        problems.push(`{{${node.name}}} is not known${scopes.length > 1 ? ` inside {{#${scopes[0]?.path.split("/").at(-2)}}}` : " there"}.`);
        continue;
      }
      const path = scope.path + node.name;
      if (node.kind === "value") {
        if (found.list) problems.push(`{{${node.name}}} is a list, so it needs {{#${node.name}}} and {{/${node.name}}}.`);
        else if (sure) shown.add(path);
      } else if (node.empty || !found.list) walk(node.nodes, scopes, sure && !node.empty && found.always === true);
      else if (scopes.some((outer) => outer.path === `${path}/`)) problems.push(`{{#${node.name}}} is inside itself.`);
      else {
        if (sure) shown.add(path);
        walk(node.nodes, [{ path: `${path}/`, spec: found.list }, ...scopes], sure);
      }
    }
  };
  walk(nodes, [{ path: "", spec: PLACEHOLDERS }], true);

  const missing = (spec: Spec, path: string): string[] =>
    Object.entries(spec).flatMap(([name, { required, list }]) => {
      if (!required) return [];
      if (!shown.has(path + name)) return [path + name];
      return list ? missing(list, `${path}${name}/`) : [];
    });
  return missing(PLACEHOLDERS, "");
}

const MM: Record<string, number> = { mm: 1, cm: 10, in: 25.4, px: 25.4 / 96, pt: 25.4 / 72 };
/** What fits on A4 inside the margins that printing adds. */
const ROOM = { width: 182, height: 250 };

function checkStyles(css: string, problems: string[]) {
  if (/position\s*:\s*(fixed|sticky)/i.test(css)) problems.push("Do not use position: fixed or position: sticky.");
  if (/@import/i.test(css)) problems.push("Do not use @import. Put all CSS in the file.");
  if (/url\((?!\s*['"]?\s*(data:image\/|#))/i.test(css)) problems.push("Do not load files with url(). Everything must be inside the file.");
  for (const match of css.matchAll(/(?<![\w-])(?:min-)?(width|height)\s*:\s*([\d.]+)(mm|cm|in|px|pt|vh)(?![\w%])/gi)) {
    const [all, side = "", size, unit = ""] = match;
    const most = side.toLowerCase() === "width" ? ROOM.width : ROOM.height;
    // @media (min-width: 800px) is a condition, not a size.
    if (css[match.index - 1] === "(") continue;
    if (unit.toLowerCase() === "vh" || Number(size) * (MM[unit.toLowerCase()] ?? 0) > most + 1)
      problems.push(`Remove "${all}". Use width: 100% and no fixed page height: the app adds the page and its margins, and the page has room for ${ROOM.width}mm.`);
  }
}

const BANNED = "script, link, iframe, frame, object, embed, base, form, input, button, select, textarea, video, audio";

/** What is wrong with a design, in words that can also be given back to the AI. Empty when it can be used. */
export function checkTemplate(source: string): string[] {
  if (new Blob([source]).size > MAX_DESIGN) return ["The file is too large. Use at most 300 KB, and no photos."];
  // Something only in a comment is not on the invoice.
  const html = source.replace(/<!--[\s\S]*?-->/g, "");
  if (!/<[a-z]/i.test(html)) return ["This is not an HTML file."];
  const problems: string[] = [];

  const page = new DOMParser().parseFromString(html, "text/html");
  for (const name of new Set([...page.querySelectorAll(BANNED)].map((element) => element.localName))) problems.push(`Remove <${name}>. Only plain HTML and CSS can be used.`);
  const styles = [...page.querySelectorAll("style")].map((style) => style.textContent);
  if (styles.some((css) => css.includes("{{"))) problems.push("Do not put placeholders inside <style>.");
  for (const element of page.querySelectorAll("*")) {
    for (const { name, value } of element.attributes) {
      if (name.startsWith("on")) problems.push(`Remove ${name}="…". Scripts are not allowed.`);
      if (name === "style") styles.push(value);
      if (["src", "srcset", "background", "poster"].includes(name) && !/^\s*(data:image\/|\{\{\s*shop_logo\s*\}\}\s*$)/.test(value))
        problems.push(`Remove ${name}="${value.slice(0, 60)}". Pictures must be inside the file, and the logo is {{shop_logo}}.`);
    }
  }
  checkStyles(styles.join("\n"), problems);

  const missing = checkNames(parse(html, problems), problems);
  for (const path of missing) {
    const [name, ...lists] = path.split("/").reverse();
    problems.push(`{{${name}}} is missing${lists.length > 0 ? ` inside {{#${lists[0]}}}` : ""}. It must be on every invoice.`);
  }
  return [...new Set(problems)];
}
