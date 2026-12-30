import { useState } from "react";

import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dayMonth, weekday } from "@/lib/dates";
import { rupees, toCents } from "@/lib/money";
import type { Dashboard } from "@/lib/types";
import { cn } from "@/lib/utils";

type Day = Dashboard["week"]["daily"][number];

/** A round top for the axis, in cents: 1, 2, 2.5 or 5 times a power of ten rupees. */
export function axisTop(max: number): number {
  if (max <= 0) return 100_00;
  const rupee = max / 100;
  const power = 10 ** Math.floor(Math.log10(rupee));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power >= rupee) ?? 10;
  return Math.max(1, step * power) * 100;
}

const compact = (cents: number): string => new Intl.NumberFormat("en-GB", { notation: cents >= 10_000_00 ? "compact" : "standard", maximumFractionDigits: 1 }).format(cents / 100);

const SERIES = [
  { key: "rental", label: "Rental", fill: "bg-chart-1" },
  { key: "sales", label: "Sales", fill: "bg-chart-2" },
] as const;

/** Money received each day this week, rental and sales stacked. The same figures are in the table under it. */
export function WeekChart({ days, today }: { days: Day[]; today: string }) {
  const [shown, setShown] = useState<string>();
  const top = axisTop(Math.max(...days.map((day) => toCents(day.total) ?? 0)));
  // A day can be below zero when credit was given back; the bar is then empty and the figures tell the rest.
  const share = (value: string) => `${(Math.max(0, toCents(value) ?? 0) / top) * 100}%`;
  return (
    <div>
      <ul className="mb-4 flex gap-4 text-xs text-muted-foreground" aria-label="Legend">
        {SERIES.map((series) => (
          <li key={series.key} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2.5 rounded-[3px]", series.fill)} /> {series.label}
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-x-2">
        <div aria-hidden className="relative h-44 text-right text-2xs text-muted-foreground tabular-nums">
          {[1, 0.5, 0].map((part) => (
            <span key={part} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - part) * 100}%` }}>
              {compact(top * part)}
            </span>
          ))}
        </div>
        <div className="relative h-44">
          {[0, 50, 100].map((at) => (
            <span key={at} aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ top: `${at}%` }} />
          ))}
          <ul className="absolute inset-0 flex" aria-label="Money received per day">
            {days.map((day, i) => (
              <li key={day.date} className="relative flex-1">
                <button
                  type="button"
                  aria-label={`${weekday(day.date, "long")}: ${rupees(day.total)}. Rental ${rupees(day.rental)}, sales ${rupees(day.sales)}.`}
                  onPointerEnter={() => setShown(day.date)}
                  onPointerLeave={() => setShown(undefined)}
                  onFocus={() => setShown(day.date)}
                  onBlur={() => setShown(undefined)}
                  className="flex size-full flex-col items-center justify-end gap-0.5 rounded-md transition-colors hover:bg-muted/60 focus-visible:outline-offset-0"
                >
                  {/* Sales sit on top, so only the upper segment gets the rounded end. */}
                  {toCents(day.sales) ? <span className="w-5 max-w-3/5 rounded-t bg-chart-2" style={{ height: share(day.sales) }} /> : null}
                  {toCents(day.rental) ? <span className={cn("w-5 max-w-3/5 bg-chart-1", !toCents(day.sales) && "rounded-t")} style={{ height: share(day.rental) }} /> : null}
                </button>
                {shown === day.date && (
                  <div
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-lg border bg-popover px-3 py-2 text-xs shadow-lg",
                      i < 2 ? "left-0" : i > 4 ? "right-0" : "left-1/2 -translate-x-1/2",
                    )}
                  >
                    <p className="mb-1 text-muted-foreground">
                      {weekday(day.date)} {dayMonth(day.date)}
                    </p>
                    <p className="font-semibold tabular-nums">{rupees(day.total)}</p>
                    {SERIES.map((series) => (
                      <p key={series.key} className="flex items-center gap-1.5 tabular-nums">
                        <span className={cn("h-0.5 w-3 rounded-full", series.fill)} />
                        {rupees(day[series.key])} <span className="text-muted-foreground">{series.label}</span>
                      </p>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        <span />
        <div aria-hidden className="mt-2 flex text-center text-xs text-muted-foreground">
          {days.map((day) => (
            <span key={day.date} className={cn("flex-1", day.date === today && "font-semibold text-foreground")}>
              {weekday(day.date)}
            </span>
          ))}
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground">Show as a table</summary>
        <Table className="mt-2">
          <TableCaption className="sr-only">Money received per day this week</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Day</TableHead>
              <TableHead scope="col" className="num">
                Rental
              </TableHead>
              <TableHead scope="col" className="num">
                Sales
              </TableHead>
              <TableHead scope="col" className="num">
                Total
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {days.map((day) => (
              <TableRow key={day.date}>
                <TableCell>
                  {weekday(day.date)} {dayMonth(day.date)}
                </TableCell>
                <TableCell className="num">{rupees(day.rental)}</TableCell>
                <TableCell className="num">{rupees(day.sales)}</TableCell>
                <TableCell className="num font-medium">{rupees(day.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </div>
  );
}
