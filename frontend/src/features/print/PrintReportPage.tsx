import { useQuery } from "@tanstack/react-query";

import { LogoLoader } from "@/components/app/Logo";
import { QueryView } from "@/components/app/QueryView";
import { Paper } from "@/features/print/Paper";
import { isNumeric, shownColumns, showCell, showPeriod, useReportParams } from "@/features/reports/reports";
import { api } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import type { Report } from "@/lib/types";
import { cn } from "@/lib/utils";

/** "Rs." on every amount would not leave room for the columns, so the table says it once. */
const plain = (text: string) => text.replace("Rs. ", "");

export function PrintReportPage() {
  const { view, path, search } = useReportParams();
  const report = useQuery({ queryKey: ["reports", path], queryFn: () => api.get<Report>(path) });
  return (
    <QueryView query={report} label="Loading the report…" skeleton={<LogoLoader label="Loading the report…" className="min-h-svh" />}>
      {(data) => {
        const columns = shownColumns(data);
        const period = showPeriod(data);
        return (
          <Paper
            name={`${view.title} ${data.from} to ${data.to}`}
            back={`/reports${search}`}
            heading={
              <>
                <h1 className="text-2xl leading-tight font-semibold tracking-tight">{view.title}</h1>
                <p className="mt-1 text-sm font-medium tabular-nums">{period}</p>
              </>
            }
            footer={
              <>
                <span>
                  {view.title}, {period}
                </span>
                <span>Made {showDateTime(new Date(report.dataUpdatedAt).toISOString())}</span>
              </>
            }
          >
            <dl className="my-7 grid grid-cols-2 gap-x-8 gap-y-3 border-y border-neutral-200 py-5 sm:grid-cols-3 print:my-5 print:grid-cols-3 print:py-3.5">
              {data.totals.map((total) => (
                <div key={total.label}>
                  <dt className="text-xs text-neutral-600">{total.label}</dt>
                  <dd className="text-sm font-semibold tabular-nums">{showCell(total.type, total.value)}</dd>
                </div>
              ))}
            </dl>
            {data.rows.length === 0 ? (
              <p>Nothing in this period.</p>
            ) : (
              <div className="overflow-x-auto print:overflow-visible" tabIndex={0} role="region" aria-label={view.title}>
                <table className="w-full border-collapse text-[11px] leading-snug">
                  <caption className="pb-2 text-left text-xs text-neutral-600">Amounts in rupees</caption>
                  <thead>
                    <tr className="text-left">
                      {columns.map((column) => (
                        <th key={column.at} scope="col" className={cn("bg-neutral-100 px-1.5 py-1.5 align-bottom font-medium text-neutral-600", isNumeric(column.type) && "num")}>
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, i) => (
                      <tr key={i} className="break-inside-avoid border-b border-neutral-200 align-top">
                        {columns.map((column) => (
                          <td key={column.at} className={cn("px-1.5 py-1.5", isNumeric(column.type) ? "num whitespace-nowrap" : "break-words")}>
                            {plain(showCell(column.type, row.cells[column.at] ?? null))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <ul className="mt-5 grid gap-0.5 text-xs text-neutral-600">
              {data.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </Paper>
        );
      }}
    </QueryView>
  );
}
