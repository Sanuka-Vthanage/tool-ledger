import type { ReactNode } from "react";
import { useLocation } from "react-router";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// Placeholders in the shape of the page that is coming, so nothing jumps when it arrives. The label is announced; the
// shapes are hidden from assistive technology.

function Loading({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p role="status" className="sr-only">
        {label}
      </p>
      <div aria-hidden>{children}</div>
    </div>
  );
}

const Line = ({ className }: { className?: string }) => <Skeleton className={cn("h-3", className)} />;

const WIDTHS = ["w-40", "w-32", "w-44", "w-36"];

function Rows({ rows }: { rows: number }) {
  return (
    <div className="divide-y">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <Line className={cn("max-w-full", WIDTHS[i % WIDTHS.length])} />
            <Line className="h-2.5 w-20" />
          </div>
          <Line className="hidden w-24 sm:block" />
          <Line className="hidden w-16 md:block" />
          <Skeleton className="h-5 w-16 rounded-full" />
          <Line className="hidden w-20 sm:block" />
        </div>
      ))}
    </div>
  );
}

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      <div className="flex h-11 items-center border-b px-4">
        <Line className="h-3.5 w-28" />
      </div>
      {children}
    </div>
  );
}

function Facts({ rows }: { rows: number }) {
  return (
    <div className="space-y-4 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex justify-between gap-4">
          <Line className="w-20" />
          <Line className="w-24" />
        </div>
      ))}
    </div>
  );
}

function Fields({ rows }: { rows: number }) {
  return (
    <div className="grid gap-5 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2">
          <Line className="w-24" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

function Figures() {
  return (
    <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-2.5 bg-card px-4 py-4">
          <Line className="w-20" />
          <Line className="h-4 w-24" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ label, rows = 8 }: { label: string; rows?: number }) {
  return (
    <Loading label={label}>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="hidden h-10 items-center border-b bg-muted/40 px-4 sm:flex">
          <Line className="h-2.5 w-24" />
        </div>
        <Rows rows={rows} />
      </div>
    </Loading>
  );
}

/** One record: its header, the figures, and a main and a side column. */
export function DetailSkeleton({ label }: { label: string }) {
  return (
    <Loading label={label}>
      <div className="mb-6 flex items-center gap-3.5">
        <Skeleton className="size-10 rounded-xl" />
        <div className="flex-1 space-y-2.5">
          <Line className="h-4 w-40" />
          <Line className="w-28" />
        </div>
        <Skeleton className="hidden h-9 w-32 sm:block" />
      </div>
      <Figures />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel>
          <Rows rows={5} />
        </Panel>
        <Panel>
          <Facts rows={5} />
        </Panel>
      </div>
    </Loading>
  );
}

export function FormSkeleton({ label }: { label: string }) {
  return (
    <Loading label={label}>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Panel>
          <Fields rows={3} />
        </Panel>
        <Panel className="hidden lg:block">
          <Facts rows={3} />
        </Panel>
      </div>
    </Loading>
  );
}

const BARS = ["h-1/3", "h-2/3", "h-1/2", "h-5/6", "h-2/5", "h-3/5", "h-1/4"];

export function DashboardSkeleton({ label }: { label: string }) {
  return (
    <Loading label={label}>
      <Figures />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Panel>
          <div className="flex h-60 items-end justify-around gap-3 p-4">
            {BARS.map((height) => (
              <Skeleton key={height} className={cn("w-5 rounded-b-none", height)} />
            ))}
          </div>
        </Panel>
        <Panel>
          <Rows rows={4} />
        </Panel>
      </div>
    </Loading>
  );
}

/** While a page's code loads, only its address is known: enough to tell a list from a form or a record. */
export function PageSkeleton() {
  const [first, second] = useLocation().pathname.split("/").filter(Boolean);
  const label = "Loading…";
  if (second && second !== "new") return <DetailSkeleton label={label} />;
  return (
    <>
      <div aria-hidden className="mb-6 space-y-3 border-b pb-6">
        <Line className="h-4 w-36" />
        <Line className="w-64 max-w-full" />
      </div>
      {!first ? <DashboardSkeleton label={label} /> : second ? <FormSkeleton label={label} /> : <TableSkeleton label={label} />}
    </>
  );
}
