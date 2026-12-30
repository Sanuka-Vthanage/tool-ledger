import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { FormDialog } from "@/components/app/FormDialog";
import { LoadingState } from "@/components/app/Feedback";
import { Field } from "@/components/app/Field";
import { Picker } from "@/components/app/Picker";
import { Input } from "@/components/ui/input";
import { api, messageOf } from "@/lib/api";
import { clean, control } from "@/lib/forms";
import { emptyLine, lineCents, lineSchema, shortages } from "@/lib/lines";
import { rupees } from "@/lib/money";
import { listProblem, useItems } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/types";

/** Sells something to the customer on the rental's bill. */
export function AddSaleItemDialog({ rental, onClose }: { rental: Rental; onClose: () => void }) {
  const items = useItems();
  const [line, setLine] = useState(emptyLine);
  const [checked, setChecked] = useState(false);
  const forSale = (items.data ?? []).filter((item) => item.active && item.can_sell);
  const byId = new Map(forSale.map((item) => [item.id, item]));
  const item = byId.get(line.item_id ?? "");
  const result = lineSchema.safeParse(line);
  const issue = (field: string) => (checked && !result.success ? result.error.issues.find((i) => i.path[0] === field)?.message : undefined);
  const stock = line.item_id === null ? undefined : shortages([line], byId).get(line.item_id);
  const quantityError = issue("quantity") ?? (stock !== undefined ? `Only ${stock} in stock.` : undefined);
  const save = useMutation({
    mutationFn: () => api.post<Rental>(`/rentals/${rental.id}/sale-lines`, { item_id: line.item_id, quantity: line.quantity, unit_price: clean(line.price) }),
    onSuccess: () => {
      toast.success(`${item?.name ?? "Item"} added to the bill.`);
      onClose();
    },
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Sell an item on this rental"
      description="It is added to the rental's bill and taken out of stock."
      submitLabel="Add to bill"
      busyLabel="Adding…"
      busy={save.isPending}
      error={save.error ? messageOf(save.error) : ""}
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (result.success && stock === undefined) save.mutate();
      }}
    >
      {items.isPending ? (
        <LoadingState label="Loading items…" rows={2} />
      ) : (
        <Field id="sell-item" label="Item" error={issue("item_id")}>
          <Picker
            id="sell-item"
            options={forSale.map((row) => ({
              value: row.id,
              label: row.name,
              sub: `${row.sku} · ${row.stock_on_hand} in stock`,
              right: rupees(row.sale_price),
              disabled: row.stock_on_hand <= 0,
            }))}
            value={line.item_id}
            onChange={(id) => setLine({ ...line, item_id: id, price: byId.get(id ?? "")?.sale_price ?? "" })}
            placeholder={items.isError && !items.data ? "Items could not be loaded" : "Choose an item"}
            problem={listProblem(items)}
            searchLabel="Search by name or SKU"
            invalid={Boolean(issue("item_id"))}
          />
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="sell-quantity" label="Quantity" error={quantityError}>
          <Input {...control("sell-quantity", quantityError)} inputMode="numeric" value={line.quantity} onChange={(e) => setLine({ ...line, quantity: e.target.value })} />
        </Field>
        <Field id="sell-price" label="Unit price (Rs.)" error={issue("price")}>
          <Input {...control("sell-price", issue("price"))} inputMode="decimal" value={line.price} onChange={(e) => setLine({ ...line, price: e.target.value })} />
        </Field>
      </div>
      <p className="text-right font-medium tabular-nums">{rupees(lineCents(line, item, "sale"))}</p>
    </FormDialog>
  );
}
