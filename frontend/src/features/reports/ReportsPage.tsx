import { useMutation, useQuery } from "@tanstack/react-query";
import { ChartColumn, Download, Printer } from "lucide-react";
import { useState } from "react";

import { Pagination, TableFrame, usePaged } from "@/components/app/DataTable";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { FilterTabs } from "@/components/app/FilterTabs";
import { Link } from "@/components/app/Link";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { TableSkeleton } from "@/components/app/Skeletons";
import { StatGrid } from "@/components/app/StatGrid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isNumeric, REPORTS, shownColumns, showCell, useReportParams } from "@/features/reports/reports";
import { api } from "@/lib/api";
import { periods } from "@/lib/dates";
import type { Report } from "@/lib/types";
import { cn } from "@/lib/utils";

/** A day. What is half typed, such as the year 0002, stays in the box and is not asked for. */
function DayInput({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  const [typed, setTyped] = useState({ text: value, from: value });
  if (typed.from !== value) setTyped({ text: value, from: value });
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm text-muted-foreground max-sm:w-10">
        {label}
      </Label>
      <Input
        id={id}
        type="date"
        value={typed.text}
        onChange={(event) => {
          const text = event.target.value;
          setTyped({ text, from: value });
          if (text >= "2000-01-01" && text.length === 10) onChange(text);
        }}
        className="w-40"
      />
    </div>
  );
}

function ReportTable({ report, title }: { report: Report; title: string }) {
  const paged = usePaged(report.rows, 25);
  const columns = shownColumns(report);
  // The first text names the row, and opens the invoice or item when there is one.
  const name = columns.find((column) => column.type === "text") ?? columns[0];
  const href = ({ link }: Report["rows"][number]) => (link ? `/${link.area}/${link.id}` : undefined);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Report pages" />}>
      <RecordCards label={title}>
        {paged.items.map((row, i) => (
          <RecordCard
            key={i}
            href={href(row)}
            title={name ? showCell(name.type, row.cells[name.at] ?? null) : ""}
            facts={columns.filter((column) => column !== name).map((column) => [column.label, showCell(column.type, row.cells[column.at] ?? null)])}
          />
        ))}
      </RecordCards>
      <div className="hidden sm:block">
        <Table>
          <TableCaption className="sr-only">{title}</TableCaption>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.at} scope="col" className={cn(isNumeric(column.type) && "num")}>
                  {column.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.items.map((row, i) => (
              <TableRow key={i}>
                {columns.map((column) => {
                  const text = showCell(column.type, row.cells[column.at] ?? null);
                  const to = column === name ? href(row) : undefined;
                  return (
                    <TableCell key={column.at} className={cn(isNumeric(column.type) ? "num" : "max-w-64 truncate")}>
                      {to ? <EntityLink href={to}>{text}</EntityLink> : text}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

export function ReportsPage() {
  const { report, view, from, to, change, path, file, search } = useReportParams();
  const data = useQuery({ queryKey: ["reports", path], queryFn: () => api.get<Report>(path) });
  const download = useMutation({ mutationFn: () => api.download(file), meta: { errors: "toast" } });
  const choices = Object.entries(periods()).map(([value, period]) => ({ value, ...period }));
  const chosen = choices.find((period) => period.from === from && period.to === to)?.value ?? "";
  return (
    <>
      <PageHeader
        title="Reports"
        description="What the shop sold, rented and was paid, for any days you choose."
        actions={
          <>
            {data.data ? (
              <Button asChild variant="outline">
                <Link href={`/reports/print${search}`}>
                  <Printer aria-hidden /> Print
                </Link>
              </Button>
            ) : (
              <Button variant="outline" disabled>
                <Printer aria-hidden /> Print
              </Button>
            )}
            <Button onClick={() => download.mutate()} disabled={!data.data || download.isPending}>
              <Download aria-hidden /> {download.isPending ? "Preparing…" : "Download CSV"}
            </Button>
          </>
        }
      />
      <div className="mb-6 grid gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <FilterTabs label="Report" options={REPORTS.map(({ kind, label }) => ({ value: kind as string, label }))} value={report.kind} onChange={(kind) => change({ report: kind, view: "" })} />
          {report.views.length > 1 && (
            <FilterTabs label="Rows" options={report.views.map((one) => ({ value: one.view as string, label: one.label }))} value={view.view} onChange={(next) => change({ view: next })} />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <FilterTabs
            label="Period"
            options={choices}
            value={chosen}
            onChange={(value) => {
              const period = choices.find((one) => one.value === value);
              if (period) change({ from: period.from, to: period.to });
            }}
          />
          <DayInput id="report-from" label="From" value={from} onChange={(day) => change({ from: day, to })} />
          <DayInput id="report-to" label="To" value={to} onChange={(day) => change({ from, to: day })} />
        </div>
      </div>
      <QueryView query={data} label="Loading the report…" skeleton={<TableSkeleton label="Loading the report…" />}>
        {(found) => (
          <>
            <h2 className="sr-only">{view.title}</h2>
            <StatGrid items={found.totals.map((total) => ({ label: total.label, value: total.type === "count" ? total.value : showCell(total.type, total.value) }))} className={found.totals.length === 6 ? "md:grid-cols-3" : undefined} />
            {found.rows.length === 0 ? (
              <EmptyState icon={ChartColumn} title="Nothing in this period">
                Choose other days, or another report.
              </EmptyState>
            ) : (
              <ReportTable key={path} report={found} title={view.title} />
            )}
            <ul className="mt-4 grid gap-1 text-xs text-muted-foreground">
              {found.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
              {found.columns.some((column) => column.csv_only) && <li>The CSV file has more columns than are shown here.</li>}
            </ul>
          </>
        )}
      </QueryView>
    </>
  );
}
