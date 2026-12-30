import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router";
import { z } from "zod";

import { CustomerPicker } from "@/components/app/CustomerPicker";
import { ErrorMessage } from "@/components/app/Feedback";
import { Field } from "@/components/app/Field";
import { LinesEditor } from "@/components/app/LinesEditor";
import { Link } from "@/components/app/Link";
import { MethodSelect } from "@/components/app/MethodSelect";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { ReferenceField } from "@/components/app/ReferenceField";
import { Section } from "@/components/app/Section";
import { FormSkeleton } from "@/components/app/Skeletons";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, showServerErrors } from "@/lib/api";
import { clean, control, money, text } from "@/lib/forms";
import { hasReference } from "@/lib/labels";
import { emptyLine, lineSchema, totalCents } from "@/lib/lines";
import { rupees, toCents } from "@/lib/money";
import { useItems } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Item, Sale } from "@/lib/types";

const schema = z
  .object({
    customer_id: z.string().nullable(),
    items: z.array(lineSchema).min(1, "Add at least one item."),
    payment_method: z.enum(["cash", "card", "bank", "credit"]),
    reference: text(100),
    discount: money,
    note: text(255),
  })
  .refine((v) => v.payment_method !== "credit" || v.customer_id !== null, { path: ["customer_id"], message: "Choose a customer for a credit sale." });
type Values = z.infer<typeof schema>;

function SaleForm({ items }: { items: Item[] }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [problem, setProblem] = useState("");
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { customer_id: params.get("customer"), items: [emptyLine()], payment_method: "cash", reference: "", discount: "", note: "" },
  });
  const errors = form.formState.errors;
  const [lines, discount, method] = useWatch({ control: form.control, name: ["items", "discount", "payment_method"] });
  const subtotal = totalCents(lines, new Map(items.map((item) => [item.id, item])), "sale");
  const total = Math.max(0, subtotal - (toCents(discount) ?? 0));
  const save = useMutation({
    mutationFn: (values: Values) =>
      api.post<Sale>("/sales", {
        ...values,
        reference: hasReference(values.payment_method) ? values.reference : "",
        discount: clean(values.discount),
        items: values.items.map((line) => ({ item_id: line.item_id, quantity: line.quantity })),
      }),
    onMutate: () => setProblem(""),
    onSuccess: (sale) => {
      toast.success(`Sale ${sale.invoice_no} saved.`);
      void navigate(`/sales/${sale.id}`, { replace: true });
    },
    onError: (error) => setProblem(showServerErrors(form, error, Object.keys(schema.shape))),
  });

  return (
    <form onSubmit={form.handleSubmit((values) => !save.isPending && save.mutate(values))} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid min-w-0 gap-6">
        <Section title="Items" description="Add a row for each item being sold.">
          <Controller
            control={form.control}
            name="items"
            render={({ field, fieldState }) => (
              <>
                <LinesEditor kind="sale" noun="Item" lines={field.value} onChange={field.onChange} items={items} errors={Array.isArray(errors.items) ? errors.items : undefined} />
                {(fieldState.error?.message ?? errors.items?.root?.message) && (
                  <p role="alert" className="mt-2 text-xs text-destructive">
                    {fieldState.error?.message ?? errors.items?.root?.message}
                  </p>
                )}
              </>
            )}
          />
        </Section>
        {/* Named so that no heading repeats the label of a field inside it. */}
        <Section title="Who is buying" description="Leave it as a walk-in customer unless the sale is on credit or you want it in their history.">
          <Field id="sale-customer" label="Customer" error={errors.customer_id?.message}>
            <Controller
              control={form.control}
              name="customer_id"
              render={({ field }) => <CustomerPicker id="sale-customer" value={field.value} onChange={field.onChange} walkIn error={errors.customer_id?.message} />}
            />
          </Field>
        </Section>
        <Section title="How they pay">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field id="sale-method" label="Payment" hint={method === "credit" ? "Nothing is taken now. Record payments on the sale later." : undefined}>
              <MethodSelect id="sale-method" credit {...form.register("payment_method")} />
            </Field>
            <ReferenceField id="sale-reference" method={method} error={errors.reference?.message} {...form.register("reference")} />
            <Field id="sale-discount" label="Discount (Rs., optional)" error={errors.discount?.message}>
              <Input {...control("sale-discount", errors.discount?.message)} {...form.register("discount")} inputMode="decimal" placeholder="0.00" />
            </Field>
            <Field id="sale-note" label="Note (optional)" error={errors.note?.message} className="sm:col-span-2">
              <Input {...control("sale-note", errors.note?.message)} {...form.register("note")} />
            </Field>
          </div>
        </Section>
      </div>
      <Section title="Summary" className="lg:sticky lg:top-20">
        <Summary
          rows={[
            ["Subtotal", rupees(subtotal)],
            ["Discount", rupees(-(toCents(discount) ?? 0))],
          ]}
          total={[method === "credit" ? "Owed" : "To pay", rupees(total)]}
        />
        <ErrorMessage className="mt-4 mb-0">{problem}</ErrorMessage>
        <div className="mt-4 grid gap-2">
          <Button type="submit" size="lg" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save sale"}
          </Button>
          <Button asChild variant="ghost">
            <Link href="/sales">Cancel</Link>
          </Button>
        </div>
      </Section>
    </form>
  );
}

export function NewSalePage() {
  const items = useItems();
  return (
    <>
      <PageHeader title="New sale" description="Choose the items and how the customer pays." />
      <QueryView query={items} label="Loading items…" skeleton={<FormSkeleton label="Loading items…" />}>
        {(data) => <SaleForm items={data} />}
      </QueryView>
    </>
  );
}
