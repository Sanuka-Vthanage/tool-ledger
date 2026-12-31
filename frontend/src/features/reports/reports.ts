import { useSearchParams } from "react-router";

import { query } from "@/lib/api";
import { periods, shopDay, showDateTime } from "@/lib/dates";
import { rupees } from "@/lib/money";
import type { Report, ReportCell } from "@/lib/types";

/** The reports the server makes (server/src/services/reports.ts), and the ways to look at each. The first view is the usual one. */
export const REPORTS = [
  { kind: "sales", label: "Sales", views: [{ view: "", label: "By sale", title: "Sales report" }, { view: "items", label: "By item sold", title: "Items sold on sales" }] },
  { kind: "rentals", label: "Rentals", views: [{ view: "", label: "By rental", title: "Rentals report" }] },
  { kind: "income", label: "Income", views: [{ view: "", label: "By day", title: "Income report" }, { view: "payments", label: "By payment", title: "Payments report" }] },
  { kind: "items", label: "Items", views: [{ view: "", label: "By item", title: "Items report" }] },
] as const;

/** Which report is open and for which days, kept in the address so that Back, reload and printing show the same one. */
export function useReportParams() {
  const [params, setParams] = useSearchParams();
  const report = REPORTS.find((one) => one.kind === params.get("report")) ?? REPORTS[0];
  const view = report.views.find((one) => one.view === params.get("view")) ?? report.views[0];
  const month = periods().month;
  const from = params.get("from") || month.from;
  const to = params.get("to") || month.to;
  const change = (changes: Record<string, string>) => setParams((current) => new URLSearchParams({ ...Object.fromEntries(current), ...changes }), { replace: true });
  const { kind } = report;
  const period = query({ view: view.view, from, to });
  return {
    report,
    view,
    from,
    to,
    change,
    /** Where the server has it. */
    path: `/reports/${kind}${period}`,
    file: `/reports/${kind}/csv${period}`,
    /** The same report on another page of the app. */
    search: query({ report: kind, view: view.view, from, to }),
  };
}

/** The columns shown on the screen and on paper. The rest are in the CSV file only. */
export const shownColumns = (report: Report) => report.columns.map((column, at) => ({ ...column, at })).filter((column) => !column.csv_only);

export const isNumeric = (type: Report["columns"][number]["type"]) => type === "money" || type === "count";

export function showCell(type: Report["columns"][number]["type"], value: ReportCell): string {
  if (value === null || value === "") return "—";
  if (type === "money") return rupees(value);
  if (type === "date") return shopDay(String(value));
  if (type === "time") return showDateTime(String(value));
  return String(value);
}

export const showPeriod = ({ from, to }: { from: string; to: string }) => (from === to ? shopDay(from) : `${shopDay(from)} – ${shopDay(to)}`);
