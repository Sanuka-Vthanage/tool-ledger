import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog, FormSection } from "@/components/app/FormDialog";
import { MethodSelect } from "@/components/app/MethodSelect";
import { PersonField } from "@/components/app/PersonField";
import { ReferenceField } from "@/components/app/ReferenceField";
import { Summary } from "@/components/app/Summary";
import { SwitchRow } from "@/components/app/SwitchRow";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useSteps, type StepDef } from "@/hooks/use-steps";
import { api, showServerErrors } from "@/lib/api";
import { fromInput, showDateTime, toInput } from "@/lib/dates";
import { clean, control, money, text } from "@/lib/forms";
import { CONDITION_LABELS, hasReference, METHOD_LABELS } from "@/lib/labels";
import { fromCents, rupees, toCents } from "@/lib/money";
import { toast } from "@/lib/toast";
import type { Rental } from "@/lib/types";
import { cn } from "@/lib/utils";

const schema = z.object({
  returned_at: z.string().min(1, "Enter when the tools came back."),
  lines: z.array(z.object({ quantity: z.string().trim().regex(/^\d{0,6}$/, "Enter a whole number."), condition: z.enum(["ok", "damaged", "lost"]), damage_charge: money })),
  person: text(120),
  return_note: text(1000),
  pay_full: z.boolean(),
  amount: money,
  method: z.enum(["cash", "card", "bank"]),
  reference: text(100),
  payment_note: text(1000),
});
type Values = z.infer<typeof schema>;

const STEPS: StepDef<Values>[] = [
  { label: "Tools", fields: ["lines", "returned_at", "person", "return_note"] },
  { label: "Payment", fields: ["pay_full", "amount", "method", "reference", "payment_note"] },
  { label: "Review", fields: [] },
];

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
      person: "",
      return_note: "",
      pay_full: true,
      amount: "",
      method: "cash",
      reference: "",
      payment_note: "",
    },
  });
  const errors = form.formState.errors;
  const rows = useFieldArray({ control: form.control, name: "lines" }).fields;
  const [lines, payFull, returnedAt, method, amount, person, reference] = useWatch({ control: form.control, name: ["lines", "pay_full", "returned_at", "method", "amount", "person", "reference"] });
  const held = rental.deposits.reduce((sum, deposit) => sum + (toCents(deposit.remaining) ?? 0), 0);
  const everything = out.every((item, i) => Number(lines[i]?.quantity) === item.remaining);
  const damage = lines.reduce((sum, line) => sum + (line.condition === "ok" ? 0 : (toCents(line.damage_charge) ?? 0)), 0);
  // Only when everything comes back now is the running charge the final charge.
  const estimate = everything && returnedAt === openedAt ? (toCents(rental.totals.balance) ?? 0) + (toCents(rental.totals.running_charge) ?? 0) + damage : null;

  /** What the schema cannot know: how many are out, and that something came back. */
  const checkTools = () => {
    const values = form.getValues();
    let ok = true;
    out.forEach((item, i) => {
      if (Number(values.lines[i]?.quantity) > item.remaining) {
        form.setError(`lines.${i}.quantity`, { message: `Only ${item.remaining} out.` });
        ok = false;
      }
    });
    const some = values.lines.some((line) => Number(line.quantity) > 0);
    setProblem(some ? "" : "Enter how many tools came back.");
    return ok && some;
  };
  const { steps, onInvalid, onServerError } = useSteps(form, STEPS, { check: (step) => step !== 0 || checkTools() });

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
            person: values.person,
            method: values.method,
            reference: hasReference(values.method) ? values.reference : "",
            pay_full: values.pay_full,
            amount: values.pay_full ? undefined : clean(values.amount),
          })
        : api.post<Rental>(`/rentals/${rental.id}/returns`, { ...body, returned_by: values.person, note: values.return_note });
    },
    onMutate: () => setProblem(""),
    onSuccess: (after) => {
      const owed = toCents(after.totals.balance) ?? 0;
      toast.success(`${pay ? "Return and payment" : "Return"} saved. ${owed > 0 ? `${rupees(owed)} is still owed.` : owed < 0 ? `${rupees(-owed)} is in credit.` : "Nothing is owed."}`);
      onClose();
    },
    onError: (error) => {
      setProblem(showServerErrors(form, error, ["returned_at", "person", "return_note", "amount", "method", "reference", "payment_note"]));
      if (pay) onServerError(error);
    },
  });

  const submit = (values: Values) => {
    if (checkTools()) save.mutate(values);
    else if (pay) steps.go(0);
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
      onSubmit={form.handleSubmit(submit, onInvalid)}
      size="lg"
      steps={pay ? steps : undefined}
    >
      {(!pay || steps.index === 0) && (
      <FormSection title="Tools coming back">
        {rows.map((row, i) => {
          const item = out[i];
          if (!item) return null;
          const line = lines[i];
          const bad = errors.lines?.[i];
          return (
            <div key={row.id} role="group" aria-label={item.name} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_5.5rem_8rem_8rem] sm:items-start">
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
          <PersonField id="return-person" label={pay ? "Who came (optional)" : "Brought by (optional)"} customerId={rental.customer.id} error={errors.person?.message} {...form.register("person")} />
          <Field id="return-note" label="Note (optional)" error={errors.return_note?.message} className="sm:col-span-2">
            <Input {...control("return-note", errors.return_note?.message)} {...form.register("return_note")} />
          </Field>
        </div>
      </FormSection>
      )}
      {pay && steps.index === 1 && (
        <FormSection title="Taking the money">
          <SwitchRow
            id="pay-full"
            label="Pay the full balance"
            hint={estimate === null ? "The exact amount is worked out when you save." : `About ${rupees(Math.max(0, estimate))}, worked out exactly when you save.`}
            checked={payFull}
            onChange={(on) => form.setValue("pay_full", on)}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {!payFull && (
              <Field id="pay-amount" label="Amount paid now (Rs.)" hint={everything ? undefined : "Anything above what is owed is kept as credit."} error={errors.amount?.message}>
                <Input {...control("pay-amount", errors.amount?.message)} {...form.register("amount")} inputMode="decimal" placeholder="0.00" />
              </Field>
            )}
            <Field id="pay-method" label="Method">
              <MethodSelect id="pay-method" {...form.register("method")} />
            </Field>
            <ReferenceField id="pay-reference" method={method} error={errors.reference?.message} {...form.register("reference")} />
            <Field id="pay-note" label="Payment note (optional)" error={errors.payment_note?.message}>
              <Input {...control("pay-note", errors.payment_note?.message)} {...form.register("payment_note")} />
            </Field>
          </div>
        </FormSection>
      )}
      {pay && steps.last && (
        <>
          <FormSection title="Coming back">
            <ul className="divide-y rounded-lg border">
              {out.map((item, i) => {
                const line = lines[i];
                if (!line || !Number(line.quantity)) return null;
                return (
                  <li key={item.id} className="flex items-baseline justify-between gap-4 px-3 py-2.5">
                    <span className="min-w-0 font-medium">
                      {line.quantity} × {item.name}
                    </span>
                    <span className={cn("shrink-0 text-right", line.condition === "ok" ? "text-muted-foreground" : "text-destructive")}>
                      {CONDITION_LABELS[line.condition]}
                      {line.condition !== "ok" && `, ${rupees(toCents(line.damage_charge) ?? 0)}`}
                    </span>
                  </li>
                );
              })}
            </ul>
          </FormSection>
          <FormSection title="Payment and time">
            <Summary
              rows={[
                ["Came back", returnedAt === openedAt ? "Now" : showDateTime(fromInput(returnedAt))],
                ...(person.trim() ? [["Who came", person.trim()] as [string, string]] : []),
                ["Method", METHOD_LABELS[method]],
                ...(hasReference(method) && reference.trim() ? [["Reference", reference.trim()] as [string, string]] : []),
              ]}
              total={["Paid now", payFull ? (estimate === null ? "Full balance" : `About ${rupees(Math.max(0, estimate))}`) : rupees(toCents(amount) ?? 0)]}
            />
            {payFull && <p className="text-xs text-muted-foreground">The exact amount is worked out when you save.</p>}
          </FormSection>
        </>
      )}
      {held > 0 && (!pay || steps.index > 0) && (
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
