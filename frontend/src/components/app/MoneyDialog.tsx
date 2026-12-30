import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { MethodSelect } from "@/components/app/MethodSelect";
import { Input } from "@/components/ui/input";
import { api, showServerErrors } from "@/lib/api";
import { clean, control, positiveMoney, text } from "@/lib/forms";
import { rupees, toCents } from "@/lib/money";
import { toast } from "@/lib/toast";

/** Records one amount: a payment, a deposit held, or part of a deposit put towards the bill. */
export function MoneyDialog({
  title,
  description,
  path,
  submitLabel,
  done,
  amount,
  max,
  withMethod = true,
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
  withMethod?: boolean;
  onClose: () => void;
}) {
  const [problem, setProblem] = useState("");
  const schema = z.object({
    amount: positiveMoney.refine((v) => max === undefined || (toCents(v) ?? 0) <= (toCents(max) ?? 0), `Enter ${rupees(max)} or less.`),
    method: z.enum(["cash", "card", "bank"]),
    note: text(500),
  });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { amount, method: "cash", note: "" } });
  const errors = form.formState.errors;
  const save = useMutation({
    mutationFn: ({ method, ...values }: z.infer<typeof schema>) => api.post(path, { ...values, amount: clean(values.amount), ...(withMethod ? { method } : {}) }),
    onMutate: () => setProblem(""),
    onSuccess: (_, values) => {
      toast.success(done(rupees(values.amount)));
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["amount", "method", "note"])),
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
      <Field id="money-amount" label="Amount (Rs.)" error={errors.amount?.message}>
        <Input {...control("money-amount", errors.amount?.message)} {...form.register("amount")} inputMode="decimal" placeholder="0.00" autoFocus />
      </Field>
      {withMethod && (
        <Field id="money-method" label="Method">
          <MethodSelect id="money-method" {...form.register("method")} />
        </Field>
      )}
      <Field id="money-note" label="Note (optional)" error={errors.note?.message}>
        <Input {...control("money-note", errors.note?.message)} {...form.register("note")} />
      </Field>
    </FormDialog>
  );
}
