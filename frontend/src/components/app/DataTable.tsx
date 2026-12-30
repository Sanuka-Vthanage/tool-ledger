
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronsUpDown, ChevronUp } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

// Presentation only: these sort and page rows the server already sent. They never compute a value.

export type Sort<K extends string> = { key: K; dir: "asc" | "desc" } | undefined;

/** Rows sorted by the chosen column; values are compared as the server gave them (text, number or ISO date). */
export function useSorted<T, K extends string>(rows: readonly T[], sort: Sort<K>, value: (row: T, key: K) => string | number | null | undefined): T[] {
  return useMemo(() => {
    if (!sort) return [...rows];
    const out = [...rows];
    const coll = new Intl.Collator("en-GB", { numeric: true, sensitivity: "base" });
    out.sort((a, b) => {
      const x = value(a, sort.key);
      const y = value(b, sort.key);
      const c = x == null ? 1 : y == null ? -1 : typeof x === "number" && typeof y === "number" ? x - y : coll.compare(String(x), String(y));
      return sort.dir === "asc" ? c : -c;
    });
    return out;
  }, [rows, sort, value]);
}

/** A column header that sorts its column: click once for ascending, again for descending. */
export function SortHeader<K extends string>({
  k,
  sort,
  onSort,
  children,
  className,
}: {
  k: K;
  sort: Sort<K>;
  onSort: (s: Sort<K>) => void;
  children: ReactNode;
  className?: string;
}) {
  const dir = sort?.key === k ? sort.dir : undefined;
  const Icon = dir === "asc" ? ChevronUp : dir === "desc" ? ChevronDown : ChevronsUpDown;
  return (
    <TableHead scope="col" className={className} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}>
      <button
        type="button"
        onClick={() => onSort({ key: k, dir: dir === "asc" ? "desc" : "asc" })}
        className="-mx-1 inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        {children}
        <Icon className={cn("size-3.5", dir ? "text-foreground" : "opacity-60")} aria-hidden />
      </button>
    </TableHead>
  );
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;

/** The rows of the current page, and the paging state. Goes back to page 1 when the rows or the page size change. */
export function usePaged<T>(rows: readonly T[], initialSize: number = 10) {
  const [state, setState] = useState({ page: 1, rows, size: initialSize });
  const size = state.size;
  const page = state.rows === rows ? state.page : 1;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages);
  return {
    page: current,
    pages,
    size,
    total: rows.length,
    items: rows.slice((current - 1) * size, current * size),
    setPage: (p: number) => setState((st) => ({ ...st, page: p, rows })),
    setSize: (n: number) => setState({ page: 1, rows, size: n }),
  };
}

export type Paged = Pick<ReturnType<typeof usePaged>, "page" | "pages" | "size" | "total" | "setPage" | "setSize">;

/** A bordered frame for a list table, with its pagination footer. */
export function TableFrame({ children, footer, className }: { children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card", className)}>
      {children}
      {footer}
    </div>
  );
}

/**
 * The footer under a list table: which rows are shown, rows per page, and first / previous / page numbers / next /
 * last.
 */
export function Pagination({ paged, label = "Pages", noun = "rows", className }: { paged: Paged; label?: string; noun?: string; className?: string }) {
  const { page, pages, size, total, setPage, setSize } = paged;
  const from = total === 0 ? 0 : (page - 1) * size + 1;
  const to = Math.min(page * size, total);
  const sizeId = `${label.replace(/\W+/g, "-").toLowerCase()}-size`;
  return (
    <div className={cn("flex flex-col gap-3 border-t px-4 py-2.5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between", className)}>
      <p aria-live="polite">
        Showing <span className="font-medium text-foreground tabular-nums">{from}–{to}</span> of{" "}
        <span className="font-medium text-foreground tabular-nums">{total}</span> {noun}
      </p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2">
          <label htmlFor={sizeId}>Rows per page</label>
          <NativeSelect id={sizeId} size="sm" value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-20">
            {PAGE_SIZES.map((n) => (
              <NativeSelectOption key={n} value={n}>
                {n}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <nav aria-label={label} className="flex items-center gap-1">
          <Button variant="outline" size="icon-xs" aria-label="First page" onClick={() => setPage(1)} disabled={page === 1}>
            <ChevronsLeft aria-hidden />
          </Button>
          <Button variant="outline" size="icon-xs" aria-label="Previous page" onClick={() => setPage(page - 1)} disabled={page === 1}>
            <ChevronLeft aria-hidden />
          </Button>
          <ul className="flex items-center gap-1">
            {pageNumbers(page, pages).map((n, i) =>
              n === 0 ? (
                <li key={`gap-${i}`} className="px-0.5" aria-hidden>
                  …
                </li>
              ) : (
                <li key={n}>
                  <Button
                    variant={n === page ? "secondary" : "ghost"}
                    size="icon-xs"
                    aria-label={`Page ${n}`}
                    aria-current={n === page ? "page" : undefined}
                    onClick={() => setPage(n)}
                    className={cn("min-w-7 tabular-nums", n !== page && "text-foreground")}
                  >
                    {n}
                  </Button>
                </li>
              ),
            )}
          </ul>
          <Button variant="outline" size="icon-xs" aria-label="Next page" onClick={() => setPage(page + 1)} disabled={page === pages}>
            <ChevronRight aria-hidden />
          </Button>
          <Button variant="outline" size="icon-xs" aria-label="Last page" onClick={() => setPage(pages)} disabled={page === pages}>
            <ChevronsRight aria-hidden />
          </Button>
        </nav>
      </div>
    </div>
  );
}

/** Page numbers to show: first, last and the current one with its neighbours; 0 marks a gap. */
export function pageNumbers(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: number[] = [];
  for (const n of sorted) {
    const prev = out[out.length - 1];
    if (prev !== undefined && n - prev > 1) out.push(0);
    out.push(n);
  }
  return out;
}

