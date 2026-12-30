import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Eye, Plus, Printer, Wrench } from "lucide-react";
import { useState } from "react";

import { Pagination, TableFrame } from "@/components/app/DataTable";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { Link } from "@/components/app/Link";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RentalBadge } from "@/features/rentals/RentalBadge";
import { useDebounced, useListParams } from "@/hooks/use-list-params";
import { api, query } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { rupees } from "@/lib/money";
import type { Page, RentalSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const FILTERS = [
  { value: "", label: "All" },
  { value: "out", label: "Out now" },
  { value: "overdue", label: "Overdue" },
  { value: "returned_unpaid", label: "Returned, unpaid" },
  { value: "paid", label: "Paid" },
];

export function RentalsPage() {
  const list = useListParams();
  const [typed, setTyped] = useState(list.q);
  const q = useDebounced(typed.trim());
  const rentals = useQuery({
    queryKey: ["rentals", q, list.status, list.page, list.size],
    queryFn: () => api.get<Page<RentalSummary>>(`/rentals${query({ q, status: list.status, page: list.page, page_size: list.size })}`),
    placeholderData: keepPreviousData,
  });
  const add = (
    <Button asChild>
      <Link href="/rentals/new">
        <Plus aria-hidden /> New rental
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader title="Rentals" description="Tools that are out, due back and settled, newest first." actions={add} />
      <Toolbar>
        <SearchField
          label="Search by invoice or customer"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            list.setQ(e.target.value);
          }}
          className="sm:max-w-sm sm:flex-1"
        />
        <div role="group" aria-label="Show" className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1">
          {FILTERS.map((filter) => {
            const on = list.status === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={on}
                onClick={() => list.setStatus(filter.value)}
                className={cn(
                  "h-7 rounded-md border border-transparent px-2.5 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-offset-0",
                  on && "border-border bg-background text-foreground",
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </Toolbar>
      <QueryView query={rentals} label="Loading rentals…">
        {(data) =>
          data.total === 0 ? (
            q || list.status ? (
              <EmptyState icon={Wrench} title="No rentals match">
                Try a different search or filter.
              </EmptyState>
            ) : (
              <EmptyState icon={Wrench} title="No rentals yet" action={add}>
                Start one when a customer takes a tool.
              </EmptyState>
            )
          ) : (
            <TableFrame footer={<Pagination paged={list.paged(data.total)} label="Rental pages" noun="rentals" />}>
              <Table>
                <TableCaption className="sr-only">Rentals</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Rental</TableHead>
                    <TableHead scope="col">Status</TableHead>
                    <TableHead scope="col" className="hidden lg:table-cell">
                      Taken
                    </TableHead>
                    <TableHead scope="col" className="hidden md:table-cell">
                      Due
                    </TableHead>
                    <TableHead scope="col" className="num hidden sm:table-cell">
                      Tools out
                    </TableHead>
                    <TableHead scope="col" className="num">
                      Owed
                    </TableHead>
                    <ActionsHead className="hidden sm:table-cell" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((rental) => (
                    <TableRow key={rental.id}>
                      <EntityCell icon={Wrench} href={`/rentals/${rental.id}`} sub={rental.customer.display_name} className="max-w-48">
                        {rental.invoice_no}
                      </EntityCell>
                      <TableCell>
                        <RentalBadge {...rental.totals} />
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">{showDate(rental.rented_out_at)}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{rental.due_at ? showDate(rental.due_at) : "No due date"}</TableCell>
                      <TableCell className="num hidden sm:table-cell">{rental.totals.items_out}</TableCell>
                      <TableCell className="num font-medium">{rupees(rental.totals.balance)}</TableCell>
                      <RowActions className="hidden sm:table-cell">
                        <IconAction icon={Eye} label={`Open ${rental.invoice_no}`} tip="Open" href={`/rentals/${rental.id}`} />
                        <IconAction icon={Printer} label={`Print ${rental.invoice_no}`} tip="Print invoice" href={`/rentals/${rental.id}/print`} />
                      </RowActions>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          )
        }
      </QueryView>
    </>
  );
}
