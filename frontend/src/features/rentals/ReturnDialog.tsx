import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog, FormSection } from "@/components/app/FormDialog";
import { MethodSelect } from "@/components/app/MethodSelect";
import { SwitchRow } from "@/components/app/SwitchRow";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, showServerErrors } from "@/lib/api";
import { fromInput, toInput } from "@/lib/dates";
import { clean, control, money, text } from "@/lib/forms";
import { CONDITION_LABELS } from "@/lib/labels";
import { fromCents, rupees, toCents } from "@/lib/money";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/types";

const schema = z.object({
  returned_at: z.string().min(1, "Enter when the tools came back."),
  lines: z.array(z.object({ quantity: z.string().trim().regex(/^\d{0,6}$/, "Enter a whole number."), condition: z.enum(["ok", "damaged", "lost"]), damage_charge: money })),
  return_note: text(1000),
  pay_full: z.boolean(),
  amount: money,
  method: z.enum(["cash", "card", "bank"]),
  payment_note: text(1000),
});
type Values = z.infer<typeof schema>;

/** Takes tools back, alone or together with a payment. Both are saved together, or neither is. */
export function ReturnDialog({ rental, pay, onClose }: { rental: Rental; pay: boolean; onClose: () => void }) {
  const [problem, setProblem] = useState("");
  const [openedAt] = useState(() => toInput(new Date()));
  const out = rental.items.filter((item) => item.remaining > 0);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      returned_at: openedAt,
      lines: out.map((item) => ({ quantity: String(item.remaining), condition: "ok", damage_charge: "" })),
      return_note: "",
      pay_full: true,
      amount: "",
      method: "cash",
      payment_note: "",
    },
  });
  const errors = form.formState.errors;
  const rows = useFieldArray({ control: form.control, name: "lines" }).fields;
  const [lines, payFull, returnedAt] = useWatch({ control: form.control, name: ["lines", "pay_full", "returned_at"] });
  const held = rental.deposits.reduce((sum, deposit) => sum + (toCents(deposit.remaining) ?? 0), 0);
  const everything = out.every((item, i) => Number(lines[i]?.quantity) === item.remaining);
  const damage = lines.reduce((sum, line) => sum + (line.condition === "ok" ? 0 : (toCents(line.damage_charge) ?? 0)), 0);
  // Only when everything comes back now is the running charge the final charge.
  const estimate = everything && returnedAt === openedAt ? (toCents(rental.totals.balance) ?? 0) + (toCents(rental.totals.running_charge) ?? 0) + damage : null;

  const save = useMutation({
    mutationFn: (values: Values) => {
      const body = {
        // Left as it was, it means "now", to the second.
        returned_at: values.returned_at === openedAt ? null : fromInput(values.returned_at),
        lines: out.flatMap((item, i) => {
          const line = values.lines[i];
          if (!line || !Number(line.quantity)) return [];
          return [{ rental_item_id: item.id, quantity: line.quantity, condition: line.condition, damage_charge: line.condition === "ok" ? "0" : clean(line.damage_charge) || "0" }];
        }),
      };
      return pay
        ? api.post<Rental>(`/rentals/${rental.id}/activity`, {
            ...body,
            return_note: values.return_note,
            payment_note: values.payment_note,
            method: values.method,
            pay_full: values.pay_full,
            amount: values.pay_full ? undefined : clean(values.amount),
          })
        : api.post<Rental>(`/rentals/${rental.id}/returns`, { ...body, note: values.return_note });
    },
    onMutate: () => setProblem(""),
    onSuccess: (after) => {
      const owed = toCents(after.totals.balance) ?? 0;
      toast.success(`${pay ? "Return and payment" : "Return"} saved. ${owed > 0 ? `${rupees(owed)} is still owed.` : "Nothing is owed."}`);
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["returned_at", "return_note", "amount", "method", "payment_note"])),
  });

  const submit = (values: Values) => {
    let ok = true;
    out.forEach((item, i) => {
      if (Number(values.lines[i]?.quantity) > item.remaining) {
        form.setError(`lines.${i}.quantity`, { message: `Only ${item.remaining} out.` });
        ok = false;
      }
    });
    if (!values.lines.some((line) => Number(line.quantity) > 0)) {
      setProblem("Enter how many tools came back.");
      ok = false;
    }
    if (ok) save.mutate(values);
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={pay ? "Return and pay" : "Record return"}
      description="Tools in good condition go back into stock. Damaged and lost ones do not."
      submitLabel={pay ? "Save return and payment" : "Save return"}
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit(submit)}
      size="lg"
    >
      <FormSection title="Tools coming back">
        {rows.map((row, i) => {
          const item = out[i];
          if (!item) return null;
          const line = lines[i];
          const bad = errors.lines?.[i];
          return (
            <div key={row.id} role="group" aria-label={item.name} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_5rem_8rem_8rem] sm:items-start">
              <div className="min-w-0 self-center">
                <p className="truncate font-medium">{item.name}</p>
                <p className="text-xs text-muted-foreground">{item.remaining} out</p>
              </div>
              <Field id={`return-${i}-quantity`} label="Quantity" error={bad?.quantity?.message}>
                <Input {...control(`return-${i}-quantity`, bad?.quantity?.message)} {...form.register(`lines.${i}.quantity`)} inputMode="numeric" />
              </Field>
              <Field id={`return-${i}-condition`} label="Condition">
                <NativeSelect
                  id={`return-${i}-condition`}
                  className="w-full"
                  {...form.register(`lines.${i}.condition`, {
                    onChange: (e: { target: { value: string } }) => {
                      // A lost tool is normally charged at its sale price; it can be changed.
                      const each = (toCents(item.sale_price) ?? 0) * (Number(form.getValues(`lines.${i}.quantity`)) || 0);
                      form.setValue(`lines.${i}.damage_charge`, e.target.value === "lost" ? fromCents(each) : "");
                    },
                  })}
                >
                  {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                    <NativeSelectOption key={value} value={value}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              {line && line.condition !== "ok" && (
                <Field id={`return-${i}-damage`} label="Charge (Rs.)" error={bad?.damage_charge?.message}>
                  <Input {...control(`return-${i}-damage`, bad?.damage_charge?.message)} {...form.register(`lines.${i}.damage_charge`)} inputMode="decimal" placeholder="0.00" />
                </Field>
              )}
            </div>
          );
        })}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="return-at" label="Came back" error={errors.returned_at?.message}>
            <Input {...control("return-at", errors.returned_at?.message)} type="datetime-local" {...form.register("returned_at")} />
          </Field>
          <Field id="return-note" label="Note (optional)" error={errors.return_note?.message}>
            <Input {...control("return-note", errors.return_note?.message)} {...form.register("return_note")} />
          </Field>
        </div>
      </FormSection>
      {pay && (
        <FormSection title="Payment">
          <SwitchRow
            id="pay-full"
            label="Pay the full balance"
            hint={estimate === null ? "The exact amount is worked out when you save." : `About ${rupees(Math.max(0, estimate))}, worked out exactly when you save.`}
            checked={payFull}
            onChange={(on) => form.setValue("pay_full", on)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {!payFull && (
              <Field id="pay-amount" label="Amount paid now (Rs.)" error={errors.amount?.message}>
                <Input {...control("pay-amount", errors.amount?.message)} {...form.register("amount")} inputMode="decimal" placeholder="0.00" />
              </Field>
            )}
            <Field id="pay-method" label="Method">
              <MethodSelect id="pay-method" {...form.register("method")} />
            </Field>
            <Field id="pay-note" label="Payment note (optional)" error={errors.payment_note?.message}>
              <Input {...control("pay-note", errors.payment_note?.message)} {...form.register("payment_note")} />
            </Field>
          </div>
        </FormSection>
      )}
      {held > 0 && (
        <p className="rounded-lg border bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{rupees(held)} deposit held. </span>
          {pay && payFull
            ? "The customer pays the whole bill, so the deposit is given back once every tool is returned. To use it for the bill, record the return without a payment."
            : `It is put towards ${pay ? "what is left of the bill" : "the bill"}, and anything left over is given back once every tool is returned.`}
        </p>
      )}
    </FormDialog>
  );
}
