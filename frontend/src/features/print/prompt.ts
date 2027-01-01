import { PLACEHOLDERS } from "@/features/print/template";

function describe(spec: typeof PLACEHOLDERS, indent = ""): string[] {
  return Object.entries(spec).flatMap(([name, { about, required, list }]) => {
    const must = required ? " (must be used)" : "";
    if (!list) return [`${indent}- {{${name}}}: ${about}${must}`];
    return [`${indent}- {{#${name}}} … {{/${name}}}: a list, ${about}${must}. Inside it:`, ...describe(list, `${indent}  `)];
  });
}

/** A whole design that works. It is part of the prompt, and can be uploaded as it is. */
export const EXAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Invoice</title>
<style>
  body { margin: 0; font-family: Arial, sans-serif; font-size: 13px; color: #222; }
  header { display: flex; justify-content: space-between; margin-bottom: 24px; }
  header img { max-width: 160px; max-height: 64px; }
  .lines { white-space: pre-line; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
  caption { text-align: left; font-weight: bold; padding-bottom: 6px; }
  th, td { text-align: left; padding: 6px; border-bottom: 1px solid #ddd; }
  tr { break-inside: avoid; }
  .amount { text-align: right; white-space: nowrap; }
  small { display: block; color: #555; }
</style>
</head>
<body>
  <header>
    <div>
      {{#shop_logo}}<img src="{{shop_logo}}" alt="">{{/shop_logo}}
      <strong>{{shop_name}}</strong>
      <div class="lines">{{shop_address}}</div>
      <div>{{shop_phone}}</div>
    </div>
    <div>
      <h2>{{title}}</h2>
      <div>{{invoice_no}}</div>
      <div>{{status}} {{paid_stamp_date}}</div>
    </div>
  </header>
  <p><strong>{{customer_name}}</strong></p>
  <p class="lines">{{customer_address}}</p>
  <p>{{customer_phone}}</p>
  {{#facts}}<div>{{label}}: {{value}}</div>{{/facts}}
  {{#groups}}
  <table>
    <caption>{{caption}}</caption>
    <thead><tr><th>Item</th><th class="amount">Qty</th><th class="amount">{{price_label}}</th><th class="amount">Amount</th></tr></thead>
    <tbody>
      {{#rows}}
      <tr><td>{{name}}{{#detail}}<small>{{detail}}</small>{{/detail}}</td><td class="amount">{{quantity}}</td><td class="amount">{{price}}</td><td class="amount">{{amount}}</td></tr>
      {{/rows}}
    </tbody>
  </table>
  {{/groups}}
  <table>
    {{#totals}}<tr><td>{{label}}</td><td class="amount">{{value}}</td></tr>{{/totals}}
    <tr><td><strong>{{balance_label}}</strong></td><td class="amount"><strong>{{balance}}</strong></td></tr>
  </table>
  {{#note}}<p>{{note}}</p>{{/note}}
  {{#has_payments}}<h3>Payments and deposits</h3>{{/has_payments}}
  {{#payments}}<div>{{label}} ({{detail}}): {{amount}}</div>{{/payments}}
</body>
</html>`;

/** What the owner pastes into an AI of their choice. */
export const PROMPT = `Design an invoice for my shop as one complete HTML file. My app fills in the real values, so use the placeholders below and never invent names or amounts.

If I attached a picture or a PDF, copy its layout, colours and fonts as closely as you can. If I did not, first ask me which style and colours I want.

RULES
- Reply with the whole file, from <!DOCTYPE html> to </html>, in one code block. If you can make files, give it to me as invoice.html.
- Only HTML and CSS, with all CSS in one <style> in the file. No JavaScript, no links to other files, no web fonts and no pictures from the internet. Use fonts that Windows has.
- It is printed on A4. The app adds the page and its margins, which leaves 182mm of width. Use width: 100%, no page margins, no fixed page height, no vh units and no position: fixed or sticky.
- A long invoice runs over several pages. Put break-inside: avoid on table rows and on the block with the totals.
- Use a white background and text that is easy to read when printed in black and white.
- Do not put placeholders inside <style>.
- The same file is used for sales and for rentals, so never assume that there is only one table. Do not write fixed texts such as "Items" or "PAID": they come from the placeholders.
- Leave out the labels of values that can be empty, by wrapping them as shown below.
- Addresses can have several lines, so give them white-space: pre-line.

PLACEHOLDERS
- {{name}} is replaced with the value.
- {{#name}} … {{/name}} repeats for each entry of a list. Around a single value, it shows the part only when that value is there.
- {{^name}} … {{/name}} shows the part only when the value is empty.
- No others exist, and there is no other logic.

${describe(PLACEHOLDERS).join("\n")}

A WORKING EXAMPLE, which shows how the placeholders are used. Make your design look much better than this.

${EXAMPLE}
`;
