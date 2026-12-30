import { Eye, Package, Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";

import { useCan } from "@/app/session";
import { Pagination, SortHeader, TableFrame, usePaged, useSorted, type Sort } from "@/components/app/DataTable";
import { EmptyState } from "@/components/app/EmptyState";
import { EntityCell } from "@/components/app/EntityCell";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { StatusBadge } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCaption, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { AdjustDialog } from "@/features/inventory/AdjustDialog";
import { ItemDialog } from "@/features/inventory/ItemDialog";
import { rupees, toCents } from "@/lib/money";
import { useItems } from "@/lib/queries";
import type { Item } from "@/lib/types";

type Column = "name" | "stock" | "sale" | "daily";
type Show = "active" | "out" | "inactive" | "all";

const sortValue = (item: Item, column: Column) =>
  column === "name" ? item.name : column === "stock" ? item.stock_on_hand : column === "sale" ? toCents(item.sale_price) : toCents(item.rent_daily_rate);

const SHOW: Record<Show, (item: Item) => boolean> = {
  active: (item) => item.active,
  out: (item) => item.active && item.stock_on_hand === 0,
  inactive: (item) => !item.active,
  all: () => true,
};

export function StockBadge({ item }: { item: Item }) {
  if (!item.active) return <StatusBadge tone="muted">Inactive</StatusBadge>;
  if (item.stock_on_hand === 0) return <StatusBadge tone="warning">None in stock</StatusBadge>;
  return <StatusBadge tone="success">In stock</StatusBadge>;
}

function ItemTable({ items, onEdit, onAdjust }: { items: Item[]; onEdit: (item: Item) => void; onAdjust: (item: Item) => void }) {
  const can = useCan();
  const [sort, setSort] = useState<Sort<Column>>();
  const paged = usePaged(useSorted(items, sort, sortValue), 25);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Item pages" noun="items" />}>
      <Table>
        <TableCaption className="sr-only">Items</TableCaption>
        <TableHeader>
          <TableRow>
            <SortHeader k="name" sort={sort} onSort={setSort}>
              Item
            </SortHeader>
            <SortHeader k="stock" sort={sort} onSort={setSort} className="num">
              In stock
            </SortHeader>
            <SortHeader k="sale" sort={sort} onSort={setSort} className="num hidden md:table-cell">
              Sale price
            </SortHeader>
            <SortHeader k="daily" sort={sort} onSort={setSort} className="num hidden md:table-cell">
              Rent per day
            </SortHeader>
            <th scope="col" className="hidden px-4 text-left text-xs font-medium text-muted-foreground sm:table-cell">
              Status
            </th>
            <ActionsHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.items.map((item) => (
            <TableRow key={item.id}>
              <EntityCell icon={Package} href={`/inventory/${item.id}`} sub={item.sku}>
                {item.name}
              </EntityCell>
              <TableCell className="num font-medium">{item.stock_on_hand}</TableCell>
              <TableCell className="num hidden md:table-cell">{item.can_sell ? rupees(item.sale_price) : <span className="text-muted-foreground">Not for sale</span>}</TableCell>
              <TableCell className="num hidden md:table-cell">{item.can_rent ? rupees(item.rent_daily_rate) : <span className="text-muted-foreground">Not for rent</span>}</TableCell>
              <TableCell className="hidden sm:table-cell">
                <StockBadge item={item} />
              </TableCell>
              <RowActions>
                {can("editStock") ? (
                  <>
                    {item.active && <IconAction icon={SlidersHorizontal} label={`Adjust stock of ${item.name}`} tip="Adjust stock" onClick={() => onAdjust(item)} />}
                    <IconAction icon={Pencil} label={`Edit ${item.name}`} tip="Edit" onClick={() => onEdit(item)} />
                  </>
                ) : (
                  <IconAction icon={Eye} label={`Open ${item.name}`} tip="Open" href={`/inventory/${item.id}`} />
                )}
              </RowActions>
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
  const add = (
    <Button onClick={() => setDialog({ kind: "new" })}>
      <Plus aria-hidden /> Add item
    </Button>
  );

  return (
    <>
      <PageHeader title="Inventory" description="Everything you sell and rent out, with what is on the shelf now." actions={can("editStock") && add} />
      <Toolbar>
        <SearchField label="Search by name or SKU" value={q} onChange={(e) => setQ(e.target.value)} className="sm:max-w-md sm:flex-1" />
        <NativeSelect aria-label="Which items" className="w-full sm:w-44" value={show} onChange={(e) => setShow(e.target.value as Show)}>
          <NativeSelectOption value="active">Active items</NativeSelectOption>
          <NativeSelectOption value="out">None in stock</NativeSelectOption>
          <NativeSelectOption value="inactive">Inactive items</NativeSelectOption>
          <NativeSelectOption value="all">All items</NativeSelectOption>
        </NativeSelect>
      </Toolbar>
      <QueryView query={items} label="Loading items…">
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
