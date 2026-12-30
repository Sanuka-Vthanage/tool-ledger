import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, showServerErrors } from "@/lib/api";
import { control, text } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { Item } from "@/lib/types";

const schema = z.object({
  quantity_delta: z.string().trim().regex(/^[+-]?0*[1-9]\d{0,5}$/, "Enter a whole number, for example 5 or -2."),
  department: z.enum(["sales", "rental"]),
  note: text(255),
});

/** Adds or removes stock by hand, for a delivery, a count or a loss. */
export function AdjustDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const [problem, setProblem] = useState("");
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { quantity_delta: "", department: "sales", note: "" } });
  const errors = form.formState.errors;
  const typed = useWatch({ control: form.control, name: "quantity_delta" });
  const after = item.stock_on_hand + (Number.parseInt(typed, 10) || 0);
  const save = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => api.post<Item>(`/items/${item.id}/adjust`, values),
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      toast.success(`${saved.name}: ${saved.stock_on_hand} in stock now.`);
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, Object.keys(schema.shape))),
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Adjust stock: ${item.name}`}
      description="Every change is kept in the item's stock history."
      submitLabel="Adjust stock"
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      <Field
        id="adjust-quantity"
        label="Change"
        hint={`Now ${item.stock_on_hand}, afterwards ${after}. Use a minus sign to remove stock.`}
        error={errors.quantity_delta?.message ?? (after < 0 ? `Only ${item.stock_on_hand} in stock.` : undefined)}
      >
        <Input {...control("adjust-quantity", errors.quantity_delta?.message)} {...form.register("quantity_delta")} placeholder="5 or -2" autoFocus />
      </Field>
      <Field id="adjust-department" label="Department">
        <NativeSelect id="adjust-department" className="w-full" {...form.register("department")}>
          <NativeSelectOption value="sales">Sales</NativeSelectOption>
          <NativeSelectOption value="rental">Rental</NativeSelectOption>
        </NativeSelect>
      </Field>
      <Field id="adjust-note" label="Reason (optional)" error={errors.note?.message}>
        <Input {...control("adjust-note", errors.note?.message)} {...form.register("note")} placeholder="New delivery, stock count…" />
      </Field>
    </FormDialog>
  );
}
