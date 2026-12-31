import { Package, Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import { useCan } from "@/app/session";
import { Code } from "@/components/app/Code";
import { Pagination, SortHeader, TableFrame, usePaged, useSorted, type Sort } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { FilterTabs } from "@/components/app/FilterTabs";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { StatGrid } from "@/components/app/StatGrid";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustDialog } from "@/features/inventory/AdjustDialog";
import { ItemDialog } from "@/features/inventory/ItemDialog";
import { itemToArchive } from "@/lib/archive";
import { rupees, toCents } from "@/lib/money";
import { useItems } from "@/lib/queries";
import type { Item } from "@/lib/types";

type Column = "name" | "stock" | "sale" | "daily";
type Show = "active" | "low" | "out" | "inactive" | "all";

const sortValue = (item: Item, column: Column) =>
  column === "name" ? item.name : column === "stock" ? item.stock_on_hand : column === "sale" ? toCents(item.sale_price) : toCents(item.rent_daily_rate);

/** For sale and at or below its own level. The dashboard lists the same items. */
const isLow = (item: Item): boolean => item.active && item.can_sell && item.stock_on_hand <= item.low_stock_level;

const SHOW: Record<Show, (item: Item) => boolean> = {
  active: (item) => item.active,
  low: isLow,
  out: (item) => item.active && item.stock_on_hand === 0,
  inactive: (item) => !item.active,
  all: () => true,
};

export function StockBadge({ item }: { item: Item }) {
  if (item.archived) return <StatusBadge tone="muted">Archived</StatusBadge>;
  if (!item.active) return <StatusBadge tone="muted">Inactive</StatusBadge>;
  if (item.stock_on_hand === 0) return <StatusBadge tone="warning">None in stock</StatusBadge>;
  if (isLow(item)) return <StatusBadge tone="warning">Running low</StatusBadge>;
  return <StatusBadge tone="success">In stock</StatusBadge>;
}

function ItemTable({ items, onEdit, onAdjust }: { items: Item[]; onEdit: (item: Item) => void; onAdjust: (item: Item) => void }) {
  const can = useCan();
  const [sort, setSort] = useState<Sort<Column>>();
  const paged = usePaged(useSorted(items, sort, sortValue), 25);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Item pages" noun="items" />}>
      <RecordCards label="Items">
        {paged.items.map((item) => (
          <RecordCard
            key={item.id}
            href={`/inventory/${item.id}`}
            title={item.name}
            sub={<Code>{item.sku}</Code>}
            badge={<StockBadge item={item} />}
            facts={[
              ["In stock", <span key="stock" className="font-semibold">{item.stock_on_hand}</span>],
              ["Sale price", item.can_sell ? rupees(item.sale_price) : "Not for sale"],
              ["Rent per day", item.can_rent ? rupees(item.rent_daily_rate) : "Not for rent"],
            ]}
            action={
              can("editStock") && (
                <>
                  {item.active && (
                    <Button variant="outline" size="xs" aria-label={`Adjust stock of ${item.name}`} onClick={() => onAdjust(item)}>
                      <SlidersHorizontal aria-hidden /> Adjust stock
                    </Button>
                  )}
                  <Button variant="ghost" size="xs" aria-label={`Edit ${item.name}`} onClick={() => onEdit(item)}>
                    <Pencil aria-hidden /> Edit
                  </Button>
                </>
              )
            }
          />
        ))}
      </RecordCards>
      <div className="hidden sm:block">
        <Table>
          <TableCaption className="sr-only">Items</TableCaption>
          <TableHeader>
            <TableRow>
              <SortHeader k="name" sort={sort} onSort={setSort}>
                Item
              </SortHeader>
              <TableHead scope="col">Status</TableHead>
              <SortHeader k="stock" sort={sort} onSort={setSort} className="num">
                In stock
              </SortHeader>
              <SortHeader k="sale" sort={sort} onSort={setSort} className="num hidden md:table-cell">
                Sale price
              </SortHeader>
              <SortHeader k="daily" sort={sort} onSort={setSort} className="num hidden md:table-cell">
                Rent per day
              </SortHeader>
              {can("editStock") && <ActionsHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.items.map((item) => (
              <TableRow key={item.id} className="relative">
                <EntityCell icon={Package} href={`/inventory/${item.id}`} sub={<Code>{item.sku}</Code>} stretch>
                  {item.name}
                </EntityCell>
                <TableCell>
                  <StockBadge item={item} />
                </TableCell>
                <TableCell className="num font-semibold">{item.stock_on_hand}</TableCell>
                <TableCell className="num hidden md:table-cell">{item.can_sell ? rupees(item.sale_price) : <span className="text-muted-foreground">Not for sale</span>}</TableCell>
                <TableCell className="num hidden md:table-cell">{item.can_rent ? rupees(item.rent_daily_rate) : <span className="text-muted-foreground">Not for rent</span>}</TableCell>
                {can("editStock") && (
                  <RowActions>
                    {item.active && <IconAction icon={SlidersHorizontal} label={`Adjust stock of ${item.name}`} tip="Adjust stock" onClick={() => onAdjust(item)} />}
                    <IconAction icon={Pencil} label={`Edit ${item.name}`} tip="Edit" onClick={() => onEdit(item)} />
                    <ArchiveAction record={itemToArchive(item)} />
                  </RowActions>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

export function InventoryPage() {
  const can = useCan();
  const items = useItems();
  const [q, setQ] = useState("");
  const [show, setShow] = useState<Show>("active");
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "adjust"; item: Item }>();
  const matches = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items.data ?? []).filter((item) => SHOW[show](item) && `${item.name} ${item.sku}`.toLowerCase().includes(needle));
  }, [items.data, q, show]);
  const count = (test: (item: Item) => boolean) => items.data?.filter(test).length;
  const none = count(SHOW.out) ?? 0;
  const low = count(SHOW.low) ?? 0;
  const add = (
    <Button onClick={() => setDialog({ kind: "new" })}>
      <Plus aria-hidden /> Add item
    </Button>
  );

  return (
    <>
      <PageHeader title="Inventory" description="Everything you sell and rent out, with what is on the shelf now." actions={can("editStock") && add} />
      <StatGrid
        loading={items.isPending}
        items={[
          { label: "Active items", value: count(SHOW.active) ?? "—" },
          { label: "Running low", value: items.data ? low : "—", tone: low > 0 ? "warning" : "default" },
          { label: "None in stock", value: items.data ? none : "—", tone: none > 0 ? "warning" : "default" },
          { label: "For sale", value: count((item) => item.active && item.can_sell) ?? "—" },
          { label: "For rent", value: count((item) => item.active && item.can_rent) ?? "—" },
        ]}
      />
      <Toolbar>
        <SearchField label="Search by name or SKU" value={q} onChange={(e) => setQ(e.target.value)} className="sm:max-w-md sm:flex-1" />
        <FilterTabs
          label="Which items"
          value={show}
          onChange={setShow}
          options={[
            { value: "active", label: "Active", count: count(SHOW.active) },
            { value: "low", label: "Running low", count: count(SHOW.low) },
            { value: "out", label: "None in stock", count: count(SHOW.out) },
            { value: "inactive", label: "Inactive", count: count(SHOW.inactive) },
            { value: "all", label: "All", count: count(SHOW.all) },
          ]}
        />
      </Toolbar>
      <QueryView query={items} label="Loading items…" skeleton={<TableSkeleton label="Loading items…" />}>
        {(all) =>
          all.length === 0 ? (
            <EmptyState icon={Package} title="No items yet" action={can("editStock") && add}>
              Add the tools and goods you sell or rent out.
            </EmptyState>
          ) : matches.length === 0 ? (
            <EmptyState icon={Package} title="No items match">
              Try a different search or filter.
            </EmptyState>
          ) : (
            <ItemTable items={matches} onEdit={(item) => setDialog({ kind: "edit", item })} onAdjust={(item) => setDialog({ kind: "adjust", item })} />
          )
        }
      </QueryView>
      {dialog?.kind === "new" && <ItemDialog onClose={() => setDialog(undefined)} />}
      {dialog?.kind === "edit" && <ItemDialog item={dialog.item} onClose={() => setDialog(undefined)} />}
      {dialog?.kind === "adjust" && <AdjustDialog item={dialog.item} onClose={() => setDialog(undefined)} />}
    </>
  );
}
