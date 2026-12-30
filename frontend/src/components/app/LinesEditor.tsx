import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";

import { useCan } from "@/app/session";
import { Picker, type PickerOption } from "@/components/app/Picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ItemDialog } from "@/features/inventory/ItemDialog";
import { emptyLine, lineCents, shortages, type Line, type LineKind } from "@/lib/lines";
import { rupees } from "@/lib/money";
import type { Item } from "@/lib/types";
import { cn } from "@/lib/utils";

type LineErrors = { item_id?: { message?: string }; quantity?: { message?: string }; price?: { message?: string } } | undefined;

/**
 * The item rows of a sale or a rental: item, quantity, price or day rate, and what the row comes to.
 * `inUse` holds rows elsewhere on the page that draw on the same stock.
 */
export function LinesEditor({
  kind,
  noun,
  lines,
  onChange,
  items,
  errors,
  priced = false,
  inUse = [],
}: {
  kind: LineKind;
  /** What a row is called, for labels: "Item 1", "Tool 2". */
  noun: string;
  lines: Line[];
  onChange: (lines: Line[]) => void;
  items: Item[];
  errors?: LineErrors[];
  /** Lets the price of a row be changed. */
  priced?: boolean;
  inUse?: Line[];
}) {
  const base = useId();
  const can = useCan();
  const [creating, setCreating] = useState<{ row: number; name: string }>();
  const byId = new Map(items.map((item) => [item.id, item]));
  const short = shortages([...lines, ...inUse], byId);
  const options: PickerOption[] = items
    .filter((item) => item.active && (kind === "rental" ? item.can_rent : item.can_sell))
    .map((item) => ({
      value: item.id,
      label: item.name,
      sub: `${item.sku} · ${item.stock_on_hand > 0 ? `${item.stock_on_hand} in stock` : "none in stock"}`,
      right: kind === "rental" ? `${rupees(item.rent_daily_rate)} / day` : rupees(item.sale_price),
      disabled: item.stock_on_hand <= 0,
    }));
  const change = (row: number, changes: Partial<Line>) => onChange(lines.map((line, i) => (i === row ? { ...line, ...changes } : line)));

  return (
    <div className="space-y-2">
      <div
        aria-hidden
        className={cn("hidden gap-3 text-xs font-medium text-muted-foreground sm:grid", lines.length === 0 && "sm:hidden", priced ? "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_8rem_2rem]" : "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_2rem]")}
      >
        <span>{noun}</span>
        <span>Quantity</span>
        {priced && <span>Unit price</span>}
        <span className="text-right">{kind === "rental" ? "Per day" : "Amount"}</span>
        <span />
      </div>
      {lines.map((line, row) => {
        const item = byId.get(line.item_id ?? "");
        const problem = errors?.[row];
        const stock = line.item_id === null ? undefined : short.get(line.item_id);
        const message = problem?.item_id?.message ?? problem?.quantity?.message ?? problem?.price?.message ?? (stock !== undefined ? `Only ${stock} in stock.` : undefined);
        const messageId = `${base}-${row}-error`;
        const name = `${noun} ${row + 1}`;
        return (
          <div key={row} role="group" aria-label={name} className="rounded-lg border p-3 sm:border-0 sm:p-0">
            <div className={cn("grid grid-cols-[minmax(0,1fr)_2.25rem] gap-2 sm:gap-3", priced ? "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_8rem_2rem]" : "sm:grid-cols-[minmax(0,1fr)_5rem_8rem_2rem]")}>
              <Picker
                id={`${base}-${row}-item`}
                label={name}
                options={options}
                value={line.item_id}
                onChange={(item_id) => change(row, { item_id, price: priced ? (byId.get(item_id ?? "")?.sale_price ?? "") : "" })}
                placeholder={`Choose ${kind === "rental" ? "a tool" : "an item"}`}
                searchLabel="Search by name or SKU"
                empty={`No ${kind === "rental" ? "rentable tools" : "items for sale"} match.`}
                invalid={Boolean(problem?.item_id)}
                describedBy={message ? messageId : undefined}
                create={can("editStock") ? { label: "Add a new item", onSelect: (typed) => setCreating({ row, name: typed }) } : undefined}
              />
              <div className="col-start-1 flex items-center gap-2 sm:contents">
                <Input
                  aria-label={`${name}: quantity`}
                  inputMode="numeric"
                  value={line.quantity}
                  onChange={(e) => change(row, { quantity: e.target.value })}
                  aria-invalid={Boolean(problem?.quantity) || stock !== undefined || undefined}
                  aria-describedby={message ? messageId : undefined}
                  className="w-20 sm:w-full"
                />
                {priced && (
                  <Input
                    aria-label={`${name}: unit price`}
                    inputMode="decimal"
                    value={line.price}
                    onChange={(e) => change(row, { price: e.target.value })}
                    aria-invalid={Boolean(problem?.price) || undefined}
                    className="w-28 sm:w-full"
                  />
                )}
                <span className="ml-auto self-center text-right font-medium tabular-nums">{item ? rupees(lineCents(line, item, kind)) : "—"}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${name.toLowerCase()}`}
                onClick={() => onChange(lines.filter((_, i) => i !== row))}
                className="col-start-2 row-start-1 self-center text-muted-foreground hover:text-destructive sm:col-start-auto sm:row-start-auto"
              >
                <Trash2 aria-hidden />
              </Button>
            </div>
            {message && (
              <p id={messageId} className="mt-1 text-xs text-destructive">
                {message}
              </p>
            )}
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, emptyLine()])}>
        <Plus aria-hidden /> Add {noun.toLowerCase()}
      </Button>
      {creating && (
        <ItemDialog
          name={creating.name}
          onClose={() => setCreating(undefined)}
          onSaved={(saved) => change(creating.row, { item_id: saved.id, price: priced ? saved.sale_price : "" })}
        />
      )}
    </div>
  );
}
