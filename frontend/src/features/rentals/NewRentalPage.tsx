import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { PersonField } from "@/components/app/PersonField";
import { QueryView } from "@/components/app/QueryView";
import { ReferenceField } from "@/components/app/ReferenceField";
import { Section } from "@/components/app/Section";
import { FormSkeleton } from "@/components/app/Skeletons";
import { StepPanel, Stepper } from "@/components/app/Stepper";
import { Summary } from "@/components/app/Summary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useSteps, type StepDef } from "@/hooks/use-steps";
import { api, showServerErrors } from "@/lib/api";
import { fromInput, showDateTime, toInput } from "@/lib/dates";
import { clean, control, money, text } from "@/lib/forms";
import { hasReference, METHOD_LABELS } from "@/lib/labels";
import { emptyLine, lineCents, lineSchema, totalCents, type Line, type LineKind } from "@/lib/lines";
import { fromCents, rupees, toCents } from "@/lib/money";
import { useCustomers, useItems } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Item, Rental } from "@/lib/types";

const schema = z
  .object({
    customer_id: z.string().nullable().refine((id): boolean => id !== null, "Choose a customer."),
    rented_out_at: z.string().min(1, "Enter when the tools go out."),
    due_at: z.string(),
    taken_by: text(120),
    site_address: text(1000),
    items: z.array(lineSchema).min(1, "Add at least one tool."),
    sale_lines: z.array(lineSchema),
    deposit_amount: money,
    deposit_method: z.enum(["cash", "card", "bank"]),
    deposit_reference: text(100),
    note: text(255),
  })
  .refine((v) => !v.due_at || v.due_at > v.rented_out_at, { path: ["due_at"], message: "This must be after the tools go out." });
type Values = z.infer<typeof schema>;

const STEPS: StepDef<Values>[] = [
  { label: "Customer and dates", fields: ["customer_id", "taken_by", "rented_out_at", "due_at", "site_address"] },
  { label: "Tools", fields: ["items"] },
  { label: "Goods and deposit", fields: ["sale_lines", "deposit_amount", "deposit_method", "deposit_reference"] },
  { label: "Review", fields: ["note"] },
];

function RentalForm({ items }: { items: Item[] }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const customers = useCustomers();
  const [problem, setProblem] = useState("");
  const [startedAt] = useState(() => toInput(new Date()));
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      customer_id: params.get("customer"),
      rented_out_at: startedAt,
      due_at: "",
      taken_by: "",
      site_address: "",
      items: [emptyLine()],
      sale_lines: [],
      deposit_amount: "",
      deposit_method: "cash",
      deposit_reference: "",
      note: "",
    },
  });
  const errors = form.formState.errors;
  const [customerId, tools, goods, deposit, depositMethod] = useWatch({ control: form.control, name: ["customer_id", "items", "sale_lines", "deposit_amount", "deposit_method"] });
  const byId = new Map(items.map((item) => [item.id, item]));
  const suggested = tools.reduce((sum, line) => sum + (toCents(byId.get(line.item_id ?? "")?.deposit_amount) ?? 0) * (Number.parseInt(line.quantity, 10) || 0), 0);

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

  const { steps, onInvalid, onServerError } = useSteps(form, STEPS);
  const save = useMutation({
    mutationFn: (values: Values) =>
      api.post<Rental>("/rentals", {
        ...values,
        // Left as it was, it means "now", to the second.
        rented_out_at: values.rented_out_at === startedAt ? null : fromInput(values.rented_out_at),
        due_at: fromInput(values.due_at),
        deposit_amount: clean(values.deposit_amount),
        deposit_reference: hasReference(values.deposit_method) ? values.deposit_reference : "",
        items: values.items.map((line) => ({ item_id: line.item_id, quantity: line.quantity })),
        sale_lines: values.sale_lines.map((line) => ({ item_id: line.item_id, quantity: line.quantity, unit_price: clean(line.price) })),
      }),
    onMutate: () => setProblem(""),
    onSuccess: (rental) => {
      toast.success(`Rental ${rental.invoice_no} started.`);
      void navigate(`/rentals/${rental.id}`, { replace: true });
    },
    onError: (error) => {
      setProblem(showServerErrors(form, error, Object.keys(schema.shape)));
      onServerError(error);
    },
  });

  const itemsProblem = errors.items?.message ?? errors.items?.root?.message;
  const estimate = (
    <>
      <Summary
        rows={[
          ["Goods sold", rupees(totalCents(goods, byId, "sale"))],
          ["Deposit received", rupees(toCents(deposit) ?? 0)],
        ]}
        total={["Rent per day", rupees(totalCents(tools, byId, "rental"))]}
      />
      <p className="mt-2 text-xs text-muted-foreground">An estimate at the day rate. The bill is worked out when the tools come back.</p>
    </>
  );

  return (
    <form
      onSubmit={(e) => {
        if ((e.nativeEvent as SubmitEvent).submitter?.dataset.step === "next") {
          e.preventDefault();
          return steps.next();
        }
        void form.handleSubmit((values) => !save.isPending && save.mutate(values), onInvalid)(e);
      }}
      noValidate
    >
      <Stepper steps={steps} className="mb-6" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <StepPanel steps={steps} className="gap-6">
            {steps.index === 0 && (
              <>
                <Section title="Who is renting">
                  <div className="grid gap-5">
                    <Field id="rental-customer" label="Customer" error={errors.customer_id?.message}>
                      <Controller
                        control={form.control}
                        name="customer_id"
                        render={({ field }) => <CustomerPicker id="rental-customer" value={field.value} onChange={field.onChange} error={errors.customer_id?.message} />}
                      />
                    </Field>
                    <PersonField id="rental-person" label="Taken by (optional)" customerId={customerId} error={errors.taken_by?.message} {...form.register("taken_by")} />
                    <Field id="rental-site" label="Site address (optional)" hint="Where the tools will be used. Filled in from the customer when it is known." error={errors.site_address?.message}>
                      <Input {...control("rental-site", errors.site_address?.message)} {...form.register("site_address")} />
                    </Field>
                  </div>
                </Section>
                <Section title="Dates">
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field id="rental-start" label="Goes out" error={errors.rented_out_at?.message}>
                      <Input {...control("rental-start", errors.rented_out_at?.message)} type="datetime-local" {...form.register("rented_out_at")} />
                    </Field>
                    <Field id="rental-due" label="Due back (optional)" hint="Without one, the rental is never marked as overdue." error={errors.due_at?.message}>
                      <Input {...control("rental-due", errors.due_at?.message)} type="datetime-local" {...form.register("due_at")} />
                    </Field>
                  </div>
                </Section>
              </>
            )}
            {steps.index === 1 && (
              <Section title="Tools going out" description="Longer rentals are charged at the cheapest mix of day, week and month rates.">
                <Controller
                  control={form.control}
                  name="items"
                  render={({ field }) => (
                    <LinesEditor kind="rental" noun="Tool" lines={field.value} onChange={field.onChange} items={items} inUse={goods} errors={Array.isArray(errors.items) ? errors.items : undefined} />
                  )}
                />
                {itemsProblem && (
                  <p role="alert" className="mt-2 text-xs text-destructive">
                    {itemsProblem}
                  </p>
                )}
              </Section>
            )}
            {steps.index === 2 && (
              <>
                <Section title="Goods sold with this rental" description="Optional. Discs, fuel, bits: added to the same bill.">
                  <Controller
                    control={form.control}
                    name="sale_lines"
                    render={({ field }) => (
                      <LinesEditor kind="sale" noun="Item" priced lines={field.value} onChange={field.onChange} items={items} inUse={tools} errors={Array.isArray(errors.sale_lines) ? errors.sale_lines : undefined} />
                    )}
                  />
                </Section>
                <Section title="Money held" description="A deposit is held for the customer. It is not income until it is put towards the bill.">
                  <div className="grid gap-5 sm:grid-cols-2">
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
                    <ReferenceField id="rental-deposit-reference" method={depositMethod} error={errors.deposit_reference?.message} {...form.register("deposit_reference")} />
                  </div>
                </Section>
              </>
            )}
            {steps.last && (
              <Section title="Check before starting" description="The tools leave the stock when the rental starts.">
                <Review values={form.getValues()} startedAt={startedAt} customer={customer?.display_name} byId={byId} onEdit={steps.go} />
                <Field id="rental-note" label="Note (optional)" error={errors.note?.message} className="mt-5 border-t pt-5">
                  <Input {...control("rental-note", errors.note?.message)} {...form.register("note")} />
                </Field>
              </Section>
            )}
          </StepPanel>
          <ErrorMessage className="mb-0">{problem}</ErrorMessage>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" className="mr-auto">
              <Link href="/rentals">Cancel</Link>
            </Button>
            {steps.index > 0 && (
              <Button type="button" variant="outline" onClick={steps.back}>
                Back
              </Button>
            )}
            {steps.last ? (
              // The second half of a double click on Next must not start the rental.
              <Button key="save" type="submit" disabled={save.isPending} onClick={(e) => e.detail > 1 && e.preventDefault()}>
                {save.isPending ? "Saving…" : "Start rental"}
              </Button>
            ) : (
              <Button key="next" type="submit" data-step="next">
                Next
              </Button>
            )}
          </div>
        </div>
        <Section title="Summary" className="hidden lg:sticky lg:top-20 lg:block">
          {estimate}
        </Section>
        {steps.last && (
          <Section title="Estimate" className="lg:hidden">
            {estimate}
          </Section>
        )}
      </div>
    </form>
  );
}

/** Everything typed so far, each part with a way back to change it. */
function Review({ values, startedAt, customer, byId, onEdit }: { values: Values; startedAt: string; customer?: string; byId: Map<string, Item>; onEdit: (step: number) => void }) {
  const lines = (rows: Line[], kind: LineKind) => (
    <ul className="space-y-1">
      {rows.map((line, i) => {
        const item = byId.get(line.item_id ?? "");
        return (
          <li key={i} className="flex justify-between gap-4">
            <span className="min-w-0">
              {line.quantity} × {item?.name ?? "—"}
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {rupees(lineCents(line, item, kind))}
              {kind === "rental" && " / day"}
            </span>
          </li>
        );
      })}
    </ul>
  );
  const parts: { title: string; step: number; body: ReactNode }[] = [
    {
      title: "Customer and dates",
      step: 0,
      body: (
        <>
          <p className="font-medium">{customer ?? "—"}</p>
          {values.taken_by && <p>Taken by {values.taken_by}</p>}
          {values.site_address && <p>{values.site_address}</p>}
          <p className="text-muted-foreground">
            Out {values.rented_out_at === startedAt ? "now" : showDateTime(fromInput(values.rented_out_at))}, {values.due_at ? `due back ${showDateTime(fromInput(values.due_at))}` : "no due date"}
          </p>
        </>
      ),
    },
    { title: "Tools", step: 1, body: lines(values.items, "rental") },
    { title: "Goods", step: 2, body: values.sale_lines.length > 0 ? lines(values.sale_lines, "sale") : <p className="text-muted-foreground">None</p> },
    {
      title: "Deposit",
      step: 2,
      body: (toCents(values.deposit_amount) ?? 0) > 0 ? `${rupees(values.deposit_amount)}, ${(METHOD_LABELS[values.deposit_method] ?? "").toLowerCase()}` : <p className="text-muted-foreground">None</p>,
    },
  ];
  return (
    <dl className="divide-y">
      {parts.map((part) => (
        <div key={part.title} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
          <dt className="font-medium text-muted-foreground">{part.title}</dt>
          <dd className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">{part.body}</dd>
          <dd className="col-start-2 row-start-1 sm:col-start-3">
            <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={() => onEdit(part.step)}>
              Change<span className="sr-only"> {part.title.toLowerCase()}</span>
            </Button>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function NewRentalPage() {
  const items = useItems();
  return (
    <>
      <PageHeader title="New rental" description="Choose the customer and the tools going out." />
      <QueryView query={items} label="Loading items…" skeleton={<FormSkeleton label="Loading items…" />}>
        {(data) => <RentalForm items={data} />}
      </QueryView>
    </>
  );
}
