import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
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
import { Section } from "@/components/app/Section";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, showServerErrors } from "@/lib/api";
import { fromInput, toInput } from "@/lib/dates";
import { clean, control, money, text } from "@/lib/forms";
import { emptyLine, lineSchema, totalCents } from "@/lib/lines";
import { fromCents, rupees, toCents } from "@/lib/money";
import { useCustomers, useItems } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Item, Rental } from "@/lib/types";

const schema = z
  .object({
    customer_id: z.number().nullable().refine((id): boolean => id !== null, "Choose a customer."),
    rented_out_at: z.string().min(1, "Enter when the tools go out."),
    due_at: z.string(),
    site_address: text(1000),
    items: z.array(lineSchema).min(1, "Add at least one tool."),
    sale_lines: z.array(lineSchema),
    deposit_amount: money,
    deposit_method: z.enum(["cash", "card", "bank"]),
    note: text(255),
  })
  .refine((v) => !v.due_at || v.due_at > v.rented_out_at, { path: ["due_at"], message: "This must be after the tools go out." });
type Values = z.infer<typeof schema>;

function RentalForm({ items }: { items: Item[] }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const customers = useCustomers();
  const [problem, setProblem] = useState("");
  const [startedAt] = useState(() => toInput(new Date()));
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      customer_id: Number(params.get("customer")) || null,
      rented_out_at: startedAt,
      due_at: "",
      site_address: "",
      items: [emptyLine()],
      sale_lines: [],
      deposit_amount: "",
      deposit_method: "cash",
      note: "",
    },
  });
  const errors = form.formState.errors;
  const [customerId, tools, goods, deposit] = useWatch({ control: form.control, name: ["customer_id", "items", "sale_lines", "deposit_amount"] });
  const byId = new Map(items.map((item) => [item.id, item]));
  const suggested = tools.reduce((sum, line) => sum + (toCents(byId.get(line.item_id ?? 0)?.deposit_amount) ?? 0) * (Number.parseInt(line.quantity, 10) || 0), 0);

  // The customer's usual site is filled in when they are chosen, unless an address was typed by hand.
  const filled = useRef("");
  const customer = customers.data?.find((row) => row.id === customerId);
  useEffect(() => {
    if (!customer) return;
    const current = form.getValues("site_address");
    if (current && current !== filled.current) return;
    filled.current = customer.site_address ?? "";
    form.setValue("site_address", filled.current);
  }, [customer, form]);

  const save = useMutation({
    mutationFn: (values: Values) =>
      api.post<Rental>("/rentals", {
        ...values,
        // Left as it was, it means "now", to the second.
        rented_out_at: values.rented_out_at === startedAt ? null : fromInput(values.rented_out_at),
        due_at: fromInput(values.due_at),
        deposit_amount: clean(values.deposit_amount),
        items: values.items.map((line) => ({ item_id: line.item_id, quantity: line.quantity })),
        sale_lines: values.sale_lines.map((line) => ({ item_id: line.item_id, quantity: line.quantity, unit_price: clean(line.price) })),
      }),
    onMutate: () => setProblem(""),
    onSuccess: (rental) => {
      toast.success(`Rental ${rental.invoice_no} started.`);
      void navigate(`/rentals/${rental.id}`, { replace: true });
    },
    onError: (error) => setProblem(showServerErrors(form, error, Object.keys(schema.shape))),
  });

  return (
    <form onSubmit={form.handleSubmit((values) => !save.isPending && save.mutate(values))} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-6">
        <Section title="Customer and dates">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="rental-customer" label="Customer" error={errors.customer_id?.message} className="sm:col-span-2">
              <Controller
                control={form.control}
                name="customer_id"
                render={({ field }) => <CustomerPicker id="rental-customer" value={field.value} onChange={field.onChange} error={errors.customer_id?.message} />}
              />
            </Field>
            <Field id="rental-start" label="Goes out" error={errors.rented_out_at?.message}>
              <Input {...control("rental-start", errors.rented_out_at?.message)} type="datetime-local" {...form.register("rented_out_at")} />
            </Field>
            <Field id="rental-due" label="Due back (optional)" error={errors.due_at?.message}>
              <Input {...control("rental-due", errors.due_at?.message)} type="datetime-local" {...form.register("due_at")} />
            </Field>
            <Field id="rental-site" label="Site address (optional)" error={errors.site_address?.message} className="sm:col-span-2">
              <Input {...control("rental-site", errors.site_address?.message)} {...form.register("site_address")} />
            </Field>
          </div>
        </Section>
        <Section title="Tools" description="Longer rentals are charged at the cheapest mix of day, week and month rates.">
          <Controller
            control={form.control}
            name="items"
            render={({ field, fieldState }) => {
              const message = fieldState.error?.message ?? errors.items?.root?.message;
              return (
                <>
                  <LinesEditor kind="rental" noun="Tool" lines={field.value} onChange={field.onChange} items={items} inUse={goods} errors={Array.isArray(errors.items) ? errors.items : undefined} />
                  {message && (
                    <p role="alert" className="mt-2 text-xs text-destructive">
                      {message}
                    </p>
                  )}
                </>
              );
            }}
          />
        </Section>
        <Section title="Goods sold with this rental" description="Optional. Discs, fuel, bits: added to the same bill.">
          <Controller
            control={form.control}
            name="sale_lines"
            render={({ field }) => (
              <LinesEditor kind="sale" noun="Item" priced lines={field.value} onChange={field.onChange} items={items} inUse={tools} errors={Array.isArray(errors.sale_lines) ? errors.sale_lines : undefined} />
            )}
          />
        </Section>
        <Section title="Deposit and note" description="A deposit is held for the customer. It is not income until it is put towards the bill.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid content-start gap-1">
              <Field id="rental-deposit" label="Deposit received (Rs., optional)" error={errors.deposit_amount?.message}>
                <Input {...control("rental-deposit", errors.deposit_amount?.message)} {...form.register("deposit_amount")} inputMode="decimal" placeholder="0.00" />
              </Field>
              {suggested > 0 && (
                <Button type="button" variant="link" size="xs" className="h-auto justify-self-start px-0" onClick={() => form.setValue("deposit_amount", fromCents(suggested), { shouldValidate: true })}>
                  Use the suggested {rupees(suggested)}
                </Button>
              )}
            </div>
            <Field id="rental-deposit-method" label="Deposit method">
              <MethodSelect id="rental-deposit-method" {...form.register("deposit_method")} />
            </Field>
            <Field id="rental-note" label="Note (optional)" error={errors.note?.message} className="sm:col-span-2">
              <Input {...control("rental-note", errors.note?.message)} {...form.register("note")} />
            </Field>
          </div>
        </Section>
      </div>
      <Section title="Summary" className="lg:sticky lg:top-20">
        <Summary
          rows={[
            ["Goods sold", rupees(totalCents(goods, byId, "sale"))],
            ["Deposit received", rupees(toCents(deposit) ?? 0)],
          ]}
          total={["Rent per day", rupees(totalCents(tools, byId, "rental"))]}
        />
        <p className="mt-2 text-xs text-muted-foreground">An estimate at the day rate. The bill is worked out when the tools come back.</p>
        <ErrorMessage className="mt-4 mb-0">{problem}</ErrorMessage>
        <div className="mt-4 grid gap-2">
          <Button type="submit" size="lg" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Start rental"}
          </Button>
          <Button asChild variant="ghost">
            <Link href="/rentals">Cancel</Link>
          </Button>
        </div>
      </Section>
    </form>
  );
}

export function NewRentalPage() {
  const items = useItems();
  return (
    <>
      <PageHeader title="New rental" description="Choose the customer and the tools going out." />
      <QueryView query={items} label="Loading items…">
        {(data) => <RentalForm items={data} />}
      </QueryView>
    </>
  );
}
