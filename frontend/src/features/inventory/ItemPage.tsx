import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { History, Package, Pencil, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { Pagination } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { DetailSkeleton } from "@/components/app/Skeletons";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustDialog } from "@/features/inventory/AdjustDialog";
import { StockBadge } from "@/features/inventory/InventoryPage";
import { ItemDialog } from "@/features/inventory/ItemDialog";
import { api, query } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { itemToArchive } from "@/lib/archive";
import { reasonLabel } from "@/lib/labels";
import { rupees } from "@/lib/money";
import type { Item, Movement, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The rental or sale behind a movement, when it has a page the user may open. */
function Source({ movement }: { movement: Movement }) {
  const can = useCan();
  // Archived or deleted since.
  if (movement.ref_id === null) return null;
  if (movement.ref_type === "sale" && can("sales")) return <EntityLink href={`/sales/${movement.ref_id}`}>View sale</EntityLink>;
  if (movement.ref_type === "rental" && can("rentals")) return <EntityLink href={`/rentals/${movement.ref_id}`}>View rental</EntityLink>;
  return null;
}

function StockHistory({ item }: { item: Item }) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const history = useQuery({
    queryKey: ["movements", item.id, page, size],
    queryFn: () => api.get<Page<Movement>>(`/items/${item.id}/movements${query({ page, page_size: size })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <Section title="Stock history" description="Every change to the stock count, newest first." flush>
      <div className={cn(!history.data && "p-4")}>
        <QueryView query={history} label="Loading stock history…" rows={4}>
          {(data) =>
            data.total === 0 ? (
              <EmptyState icon={History} title="No stock movements yet" className="border-0" />
            ) : (
              <>
                <Table>
                  <TableCaption className="sr-only">Stock history</TableCaption>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">When</TableHead>
                      <TableHead scope="col">What happened</TableHead>
                      <TableHead scope="col" className="num">
                        Change
                      </TableHead>
                      <TableHead scope="col" className="hidden md:table-cell">
                        Note
                      </TableHead>
                      <TableHead scope="col" className="hidden sm:table-cell">
                        By
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((movement) => (
                      <TableRow key={movement.id}>
                        <TableCell className="text-muted-foreground">{showDateTime(movement.created_at)}</TableCell>
                        <TableCell>
                          <span className="font-medium">{reasonLabel(movement.reason)}</span>
                          <span className="ml-2 text-xs">
                            <Source movement={movement} />
                          </span>
                        </TableCell>
                        <TableCell className="num font-medium">
                          {movement.quantity_delta > 0 ? `+${movement.quantity_delta}` : movement.quantity_delta === 0 ? "0" : `−${-movement.quantity_delta}`}
                        </TableCell>
                        <TableCell className="hidden max-w-64 truncate text-muted-foreground md:table-cell">{movement.note}</TableCell>
                        <TableCell className="hidden sm:table-cell">{movement.created_by}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination
                  paged={{ page, pages: Math.max(1, Math.ceil(data.total / size)), size, total: data.total, setPage, setSize: (next) => (setSize(next), setPage(1)) }}
                  label="Stock history pages"
                  noun="changes"
                />
              </>
            )
          }
        </QueryView>
      </div>
    </Section>
  );
}

export function ItemPage() {
  const { id } = useParams();
  const can = useCan();
  const [dialog, setDialog] = useState<"edit" | "adjust">();
  const item = useQuery({ queryKey: ["items", id], queryFn: () => api.get<Item>(`/items/${id}`) });
  return (
    <QueryView query={item} label="Loading the item…" skeleton={<DetailSkeleton label="Loading the item…" />}>
      {(data) => (
        <>
          <DetailHeader
            icon={Package}
            title={data.name}
            status={<StockBadge item={data} />}
            meta={[<Code>{data.sku}</Code>, data.description]}
            actions={
              can("editStock") &&
              !data.archived && (
                <>
                  <ArchiveAction record={itemToArchive(data)} backTo="/inventory" />
                  <Button variant="outline" onClick={() => setDialog("edit")}>
                    <Pencil aria-hidden /> Edit
                  </Button>
                  {data.active && (
                    <Button onClick={() => setDialog("adjust")}>
                      <SlidersHorizontal aria-hidden /> Adjust stock
                    </Button>
                  )}
                </>
              )
            }
          />
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
            <div className="grid min-w-0 gap-6 lg:order-last">
              <Section title="On the shelf">
                <p className={cn("text-2xl font-semibold tracking-tight tabular-nums", data.active && data.stock_on_hand === 0 && "text-warning-foreground")}>{data.stock_on_hand}</p>
                <p className="mt-1 text-xs text-muted-foreground">Tools out on rentals are not counted.{data.can_sell && ` Listed as running low at ${data.low_stock_level} or fewer.`}</p>
              </Section>
              <Section title="Selling">
                {data.can_sell ? <FactList items={[["Sale price", rupees(data.sale_price)]]} /> : <p className="text-muted-foreground">Not for sale.</p>}
              </Section>
              <Section title="Renting">
                {data.can_rent ? (
                  <FactList
                    items={[
                      ["Day", rupees(data.rent_daily_rate)],
                      ["Week", rupees(data.rent_weekly_rate)],
                      ["Month", rupees(data.rent_monthly_rate)],
                      ["Suggested deposit", rupees(data.deposit_amount)],
                    ]}
                  />
                ) : (
                  <p className="text-muted-foreground">Not for rent.</p>
                )}
              </Section>
            </div>
            <StockHistory item={data} />
          </div>
          {dialog === "edit" && <ItemDialog item={data} onClose={() => setDialog(undefined)} />}
          {dialog === "adjust" && <AdjustDialog item={data} onClose={() => setDialog(undefined)} />}
        </>
      )}
    </QueryView>
  );
}
