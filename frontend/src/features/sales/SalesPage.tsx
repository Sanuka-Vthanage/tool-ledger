import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChartColumn, Plus, Printer, Receipt } from "lucide-react";
import { useState } from "react";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { Pagination, TableFrame } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { Link } from "@/components/app/Link";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { Owed } from "@/components/app/Owed";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SaleBadge } from "@/features/sales/SaleBadge";
import { useDebounced, useListParams } from "@/hooks/use-list-params";
import { api, query } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { saleToArchive } from "@/lib/archive";
import { METHOD_LABELS } from "@/lib/labels";
import { rupees } from "@/lib/money";
import type { Page, SaleSummary } from "@/lib/types";

export function SalesPage() {
  const can = useCan();
  const list = useListParams();
  const [typed, setTyped] = useState(list.q);
  const q = useDebounced(typed.trim());
  const sales = useQuery({
    queryKey: ["sales", q, list.page, list.size],
    queryFn: () => api.get<Page<SaleSummary>>(`/sales${query({ q, page: list.page, page_size: list.size })}`),
    placeholderData: keepPreviousData,
  });
  const add = (
    <Button asChild>
      <Link href="/sales/new">
        <Plus aria-hidden /> New sale
      </Link>
    </Button>
  );
  return (
    <>
      <PageHeader
        title="Sales"
        description="Goods sold over the counter or on credit, newest first."
        actions={
          <>
            {can("reports") && (
              <Button asChild variant="outline">
                <Link href="/reports?report=sales">
                  <ChartColumn aria-hidden /> Report
                </Link>
              </Button>
            )}
            {add}
          </>
        }
      />
      <Toolbar>
        <SearchField
          label="Search by invoice or customer"
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            list.setQ(e.target.value);
          }}
          className="sm:max-w-md sm:flex-1"
        />
      </Toolbar>
      <QueryView query={sales} label="Loading sales…" skeleton={<TableSkeleton label="Loading sales…" />}>
        {(data) =>
          data.total === 0 ? (
            q ? (
              <EmptyState icon={Receipt} title="No sales match">
                Try the invoice number or part of the customer's name.
              </EmptyState>
            ) : (
              <EmptyState icon={Receipt} title="No sales yet" action={add} />
            )
          ) : (
            <TableFrame footer={<Pagination paged={list.paged(data.total)} label="Sale pages" noun="sales" />}>
              <RecordCards label="Sales">
                {data.items.map((sale) => (
                  <RecordCard
                    key={sale.id}
                    href={`/sales/${sale.id}`}
                    title={sale.customer?.display_name ?? "Walk-in customer"}
                    sub={<Code>{sale.invoice_no}</Code>}
                    badge={<SaleBadge sale={sale} />}
                    facts={[
                      ["Total", <span key="total" className="font-medium">{rupees(sale.total)}</span>],
                      ["Owed", <Owed key="owed" amount={sale.balance} />],
                      ["Date", showDateTime(sale.created_at)],
                      ["Method", METHOD_LABELS[sale.payment_method] ?? sale.payment_method],
                    ]}
                  />
                ))}
              </RecordCards>
              <div className="hidden sm:block">
                <Table>
                  <TableCaption className="sr-only">Sales</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Customer</TableHead>
                      <TableHead scope="col">Status</TableHead>
                      <TableHead scope="col" className="hidden md:table-cell">
                        Date
                      </TableHead>
                      <TableHead scope="col" className="hidden lg:table-cell">
                        Method
                      </TableHead>
                      <TableHead scope="col" className="num">
                        Total
                      </TableHead>
                      <TableHead scope="col" className="num">
                        Owed
                      </TableHead>
                      <ActionsHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((sale) => (
                      <TableRow key={sale.id} className="relative">
                        <EntityCell icon={Receipt} href={`/sales/${sale.id}`} sub={<Code>{sale.invoice_no}</Code>} stretch>
                          {sale.customer?.display_name ?? "Walk-in customer"}
                        </EntityCell>
                        <TableCell>
                          <SaleBadge sale={sale} />
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground md:table-cell">{showDateTime(sale.created_at)}</TableCell>
                        <TableCell className="hidden lg:table-cell">{METHOD_LABELS[sale.payment_method] ?? sale.payment_method}</TableCell>
                        <TableCell className="num font-medium">{rupees(sale.total)}</TableCell>
                        <TableCell className="num">
                          <Owed amount={sale.balance} />
                        </TableCell>
                        <RowActions>
                          <IconAction icon={Printer} label={`Print ${sale.invoice_no}`} tip="Print invoice" href={`/sales/${sale.id}/print`} />
                          <ArchiveAction record={saleToArchive(sale)} />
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
