import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { MethodSelect } from "@/components/app/MethodSelect";
import { PersonField } from "@/components/app/PersonField";
import { ReferenceField } from "@/components/app/ReferenceField";
import { Input } from "@/components/ui/input";
import { api, showServerErrors } from "@/lib/api";
import { clean, control, positiveMoney, text } from "@/lib/forms";
import { hasReference } from "@/lib/labels";
import { rupees, toCents } from "@/lib/money";
import { toast } from "@/lib/toast";

/** Records one amount: a payment, a deposit held, credit given back, or part of a deposit put towards the bill. */
export function MoneyDialog({
  title,
  description,
  path,
  submitLabel,
  done,
  amount,
  max,
  hint,
  fixed = false,
  withMethod = true,
  personLabel = "Paid by (optional)",
  customerId,
  onClose,
}: {
  title: string;
  description?: string;
  path: string;
  submitLabel: string;
  done: (amount: string) => string;
  /** The amount filled in to start with. */
  amount: string;
  /** The most that makes sense, as an amount. */
  max?: string;
  hint?: string;
  /** The amount is settled, so it is only named in the description. */
  fixed?: boolean;
  /** Off when no money changes hands: then method, person and reference are left out. */
  withMethod?: boolean;
  personLabel?: string;
  /** Whose earlier names are suggested. */
  customerId?: number;
  onClose: () => void;
}) {
  const [problem, setProblem] = useState("");
  const schema = z.object({
    amount: positiveMoney.refine((v) => max === undefined || (toCents(v) ?? 0) <= (toCents(max) ?? 0), `Enter ${rupees(max)} or less.`),
    method: z.enum(["cash", "card", "bank"]),
    paid_by: text(120),
    reference: text(100),
    note: text(500),
  });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { amount, method: "cash", paid_by: "", reference: "", note: "" } });
  const errors = form.formState.errors;
  const method = useWatch({ control: form.control, name: "method" });
  const save = useMutation({
    mutationFn: ({ method, paid_by, reference, ...values }: z.infer<typeof schema>) =>
      api.post(path, { ...values, amount: clean(values.amount), ...(withMethod ? { method, paid_by, reference: hasReference(method) ? reference : "" } : {}) }),
    onMutate: () => setProblem(""),
    onSuccess: (_, values) => {
      toast.success(done(rupees(values.amount)));
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["amount", "method", "paid_by", "reference", "note"])),
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      description={description}
      submitLabel={submitLabel}
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      {!fixed && (
        <Field id="money-amount" label="Amount (Rs.)" hint={hint} error={errors.amount?.message}>
          <Input {...control("money-amount", errors.amount?.message)} {...form.register("amount")} inputMode="decimal" placeholder="0.00" autoFocus />
        </Field>
      )}
      {withMethod && (
        <>
          <Field id="money-method" label="Method">
            <MethodSelect id="money-method" {...form.register("method")} />
          </Field>
          <ReferenceField id="money-reference" method={method} error={errors.reference?.message} {...form.register("reference")} />
          <PersonField id="money-person" label={personLabel} customerId={customerId} error={errors.paid_by?.message} {...form.register("paid_by")} />
        </>
      )}
      <Field id="money-note" label="Note (optional)" error={errors.note?.message}>
        <Input {...control("money-note", errors.note?.message)} {...form.register("note")} />
      </Field>
    </FormDialog>
  );
}
