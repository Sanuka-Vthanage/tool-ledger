import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { History, Package, Pencil, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { useParams } from "react-router";

import { useCan } from "@/app/session";
import { Pagination } from "@/components/app/DataTable";
import { DetailHeader } from "@/components/app/DetailHeader";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityLink } from "@/components/app/EntityCell";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { StatGrid } from "@/components/app/StatGrid";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustDialog } from "@/features/inventory/AdjustDialog";
import { StockBadge } from "@/features/inventory/InventoryPage";
import { ItemDialog } from "@/features/inventory/ItemDialog";
import { api, query } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { reasonLabel } from "@/lib/labels";
import { rupees } from "@/lib/money";
import type { Item, Movement, Page } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The rental or sale behind a movement, when it has a page the user may open. */
function Source({ movement }: { movement: Movement }) {
  const can = useCan();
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
    <QueryView query={item} label="Loading the item…">
      {(data) => (
        <>
          <DetailHeader
            icon={Package}
            title={data.name}
            status={<StockBadge item={data} />}
            meta={[data.sku, data.description]}
            actions={
              can("editStock") && (
                <>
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
          <StatGrid
            items={[
              { label: "In stock", value: data.stock_on_hand, tone: data.active && data.stock_on_hand === 0 ? "warning" : "default" },
              { label: "Sale price", value: data.can_sell ? rupees(data.sale_price) : "Not for sale" },
              { label: "Rent per day", value: data.can_rent ? rupees(data.rent_daily_rate) : "Not for rent" },
            ]}
          />
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <StockHistory item={data} />
            <Section title="Rental rates">
              <FactList
                items={[
                  ["Day", rupees(data.rent_daily_rate)],
                  ["Week", rupees(data.rent_weekly_rate)],
                  ["Month", rupees(data.rent_monthly_rate)],
                  ["Suggested deposit", rupees(data.deposit_amount)],
                ]}
              />
            </Section>
          </div>
          {dialog === "edit" && <ItemDialog item={data} onClose={() => setDialog(undefined)} />}
          {dialog === "adjust" && <AdjustDialog item={data} onClose={() => setDialog(undefined)} />}
        </>
      )}
    </QueryView>
  );
}
