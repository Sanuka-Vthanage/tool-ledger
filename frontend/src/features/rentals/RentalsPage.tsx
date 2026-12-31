import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChartColumn, Plus, Printer, Wrench } from "lucide-react";
import { useState } from "react";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { Pagination, TableFrame } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { FilterTabs } from "@/components/app/FilterTabs";
import { Link } from "@/components/app/Link";
import { Owed } from "@/components/app/Owed";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { StatGrid } from "@/components/app/StatGrid";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RentalBadge } from "@/features/rentals/RentalBadge";
import { useDebounced, useListParams } from "@/hooks/use-list-params";
import { api, query } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { rentalToArchive } from "@/lib/archive";
import { plural } from "@/lib/labels";
import { isPositive, rupees } from "@/lib/money";
import type { Dashboard, Page, RentalSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const FILTERS = [
  { value: "", label: "All" },
  { value: "out", label: "Out now" },
  { value: "overdue", label: "Overdue" },
  { value: "returned_unpaid", label: "Returned, unpaid" },
  { value: "paid", label: "Paid" },
];

/** What is out and what is waiting, across every rental. */
function Figures() {
  const figures = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<Dashboard>("/dashboard") });
  const board = figures.data;
  const late = board?.overdue.length ?? 0;
  const unpaid = board?.returned_unpaid ?? 0;
  return (
    <StatGrid
      loading={figures.isPending}
      items={[
        { label: "Rentals out", value: board?.rentals_out ?? "—", hint: board ? plural(board.tools_out, "tool") : "…" },
        { label: "Overdue", value: board ? late : "—", tone: late > 0 ? "danger" : "default", hint: !board ? "…" : late > 0 ? "Past the due date" : "Nothing is late" },
        { label: "Returned, unpaid", value: board ? unpaid : "—", tone: unpaid > 0 ? "warning" : "default", hint: !board ? "…" : unpaid > 0 ? "Waiting for payment" : "Nothing is waiting" },
        { label: "Owed on overdue rentals", value: board ? rupees(board.owed.overdue) : "—", tone: isPositive(board?.owed.overdue) ? "warning" : "default", hint: "Billed so far" },
      ]}
    />
  );
}

export function RentalsPage() {
  const can = useCan();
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
      <PageHeader
        title="Rentals"
        description="Tools that are out, due back and settled, newest first."
        actions={
          <>
            {can("reports") && (
              <Button asChild variant="outline">
                <Link href="/reports?report=rentals">
                  <ChartColumn aria-hidden /> Report
                </Link>
              </Button>
            )}
            {add}
          </>
        }
      />
      <Figures />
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
        <FilterTabs label="Show" options={FILTERS} value={list.status} onChange={list.setStatus} />
      </Toolbar>
      <QueryView query={rentals} label="Loading rentals…" skeleton={<TableSkeleton label="Loading rentals…" />}>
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
              <RecordCards label="Rentals">
                {data.items.map((rental) => (
                  <RecordCard
                    key={rental.id}
                    href={`/rentals/${rental.id}`}
                    title={rental.customer.display_name}
                    sub={<Code>{rental.invoice_no}</Code>}
                    badge={<RentalBadge {...rental.totals} />}
                    facts={[
                      ["Due", rental.due_at ? showDate(rental.due_at) : "No due date"],
                      ["Owed", <Owed key="owed" amount={rental.totals.balance} />],
                      ["Taken", showDate(rental.rented_out_at)],
                      ["Tools out", rental.totals.items_out],
                    ]}
                  />
                ))}
              </RecordCards>
              <div className="hidden sm:block">
                <Table>
                  <TableCaption className="sr-only">Rentals</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Customer</TableHead>
                      <TableHead scope="col">Status</TableHead>
                      <TableHead scope="col" className="hidden lg:table-cell">
                        Taken
                      </TableHead>
                      <TableHead scope="col">Due</TableHead>
                      <TableHead scope="col" className="num hidden md:table-cell">
                        Tools out
                      </TableHead>
                      <TableHead scope="col" className="num">
                        Owed
                      </TableHead>
                      <ActionsHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((rental) => (
                      <TableRow key={rental.id} className="relative">
                        <EntityCell icon={Wrench} href={`/rentals/${rental.id}`} sub={<Code>{rental.invoice_no}</Code>} stretch>
                          {rental.customer.display_name}
                        </EntityCell>
                        <TableCell>
                          <RentalBadge {...rental.totals} />
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground lg:table-cell">{showDate(rental.rented_out_at)}</TableCell>
                        <TableCell className={cn(!rental.due_at && "text-muted-foreground", rental.totals.overdue && "font-medium text-destructive")}>
                          {rental.due_at ? showDate(rental.due_at) : "No due date"}
                        </TableCell>
                        <TableCell className="num hidden md:table-cell">{rental.totals.items_out || <span className="text-muted-foreground">0</span>}</TableCell>
                        <TableCell className="num">
                          <Owed amount={rental.totals.balance} />
                        </TableCell>
                        <RowActions>
                          <IconAction icon={Printer} label={`Print ${rental.invoice_no}`} tip="Print invoice" href={`/rentals/${rental.id}/print`} />
                          <ArchiveAction record={rentalToArchive(rental)} />
                        </RowActions>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TableFrame>
          )
        }
      </QueryView>
    </>
  );
}
