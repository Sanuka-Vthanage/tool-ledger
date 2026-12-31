/** A report as a CSV file, made to open well in Excel and Google Sheets. */
import { showMoney } from "../money.js";
import { shopDateTime } from "../time.js";
import type { Cell, Report } from "./reports.js";

/** Tells Excel that the file is UTF-8. Without it, Sinhala and Tamil names come out as nonsense. */
const BOM = "\uFEFF";

function text(cell: Cell): string {
  if (cell === null) return "";
  if (typeof cell === "bigint") return showMoney(cell);
  if (typeof cell === "number") return String(cell);
  if (cell instanceof Date) return shopDateTime(cell);
  // A spreadsheet would run text such as a customer called "=1+1" as a formula. The quote makes it plain text.
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
}

const quoted = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value);

/** The headings and the rows. No totals, so that the columns can be sorted and added up. */
export const toCsv = ({ columns, rows }: Report): string =>
  BOM + [columns.map((column) => column.label), ...rows.map((row) => row.cells.map(text))].map((line) => `${line.map(quoted).join(",")}\r\n`).join("");
