import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog, FormSection } from "@/components/app/FormDialog";
import { SwitchRow } from "@/components/app/SwitchRow";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useSteps, type StepDef } from "@/hooks/use-steps";
import { api, showServerErrors } from "@/lib/api";
import { clean, control, money, requiredText, text } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { Item, WithWarnings } from "@/lib/types";

const schema = z.object({
  name: requiredText(160, "Enter a name."),
  sku: text(60),
  description: text(2000),
  sale_price: money,
  rent_daily_rate: money,
  rent_weekly_rate: money,
  rent_monthly_rate: money,
  deposit_amount: money,
  stock_on_hand: z.string().trim().regex(/^\d{0,6}$/, "Enter a whole number, 0 or more."),
  low_stock_level: z.string().trim().regex(/^\d{1,6}$/, "Enter a whole number, 0 or more."),
  can_sell: z.boolean(),
  can_rent: z.boolean(),
  active: z.boolean(),
});
type Values = z.infer<typeof schema>;

/** The amounts that only matter while a switch is on. */
const PRICES = {
  can_sell: ["sale_price"],
  can_rent: ["rent_daily_rate", "rent_weekly_rate", "rent_monthly_rate", "deposit_amount"],
} as const;

const STEPS: StepDef<Values>[] = [
  { label: "Item and stock", fields: ["name", "sku", "description", "stock_on_hand", "low_stock_level", "active"] },
  { label: "Selling", fields: ["can_sell", ...PRICES.can_sell] },
  { label: "Renting", fields: ["can_rent", ...PRICES.can_rent] },
];

/** Adds an item, or edits one. */
export function ItemDialog({ item, name = "", onClose, onSaved }: { item?: Item; name?: string; onClose: () => void; onSaved?: (item: Item) => void }) {
  const [problem, setProblem] = useState("");
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: item?.name ?? name,
      sku: item?.sku ?? "",
      description: item?.description ?? "",
      sale_price: item?.sale_price ?? "",
      rent_daily_rate: item?.rent_daily_rate ?? "",
      rent_weekly_rate: item?.rent_weekly_rate ?? "",
      rent_monthly_rate: item?.rent_monthly_rate ?? "",
      deposit_amount: item?.deposit_amount ?? "",
      stock_on_hand: "",
      low_stock_level: String(item?.low_stock_level ?? 5),
      can_sell: item?.can_sell ?? true,
      can_rent: item?.can_rent ?? true,
      active: item?.active ?? true,
    },
  });
  const errors = form.formState.errors;
  const [canSell, canRent] = useWatch({ control: form.control, name: ["can_sell", "can_rent"] });
  const { steps, onInvalid, onServerError } = useSteps(form, STEPS, { free: Boolean(item) });
  const toggle = (name: keyof typeof PRICES, on: boolean) => {
    // An amount that is hidden cannot be corrected, so one that is not valid must not stay behind.
    if (!on) for (const price of PRICES[name]) if (!money.safeParse(form.getValues(price)).success) form.setValue(price, "", { shouldValidate: true });
    form.setValue(name, on, { shouldDirty: true });
  };
  const save = useMutation({
    mutationFn: ({ stock_on_hand, active, ...values }: Values) => {
      const body = {
        ...values,
        sale_price: clean(values.sale_price),
        rent_daily_rate: clean(values.rent_daily_rate),
        rent_weekly_rate: clean(values.rent_weekly_rate),
        rent_monthly_rate: clean(values.rent_monthly_rate),
        deposit_amount: clean(values.deposit_amount),
      };
      return item ? api.put<Item>(`/items/${item.id}`, { ...body, active }) : api.post<WithWarnings<Item>>("/items", { ...body, stock_on_hand });
    },
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      toast.success(item ? `${saved.name} updated.` : `${saved.name} added.`);
      if ("warnings" in saved) for (const warning of (saved as WithWarnings<Item>).warnings) toast.info(warning);
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => {
      setProblem(showServerErrors(form, error, Object.keys(schema.shape)));
      onServerError(error);
    },
  });

  const amount = (name: "sale_price" | "rent_daily_rate" | "rent_weekly_rate" | "rent_monthly_rate" | "deposit_amount", label: string, hint?: string) => (
    <Field id={`item-${name}`} label={label} hint={hint} error={errors[name]?.message}>
      <Input {...control(`item-${name}`, errors[name]?.message)} {...form.register(name)} inputMode="decimal" placeholder="0.00" />
    </Field>
  );

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={item ? "Edit item" : "Add item"}
      description={item ? "Stock is changed with Adjust stock, so every change is recorded." : "Tools and goods you sell, rent out, or both."}
      submitLabel={item ? "Save changes" : "Add item"}
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
      size="lg"
      steps={steps}
    >
      {steps.index === 0 && (
        <>
          <FormSection title="What it is" columns={2}>
            <Field id="item-name" label="Name" error={errors.name?.message}>
              <Input {...control("item-name", errors.name?.message)} {...form.register("name")} />
            </Field>
            <Field id="item-sku" label="SKU" hint={item ? undefined : "Leave empty to have one made for you."} error={errors.sku?.message}>
              <Input {...control("item-sku", errors.sku?.message)} {...form.register("sku")} />
            </Field>
            <Field id="item-description" label="Description (optional)" className="sm:col-span-2" error={errors.description?.message}>
              <Textarea {...control("item-description", errors.description?.message)} {...form.register("description")} className="min-h-16" />
            </Field>
          </FormSection>
          <FormSection title={item ? "Availability" : "On the shelf"} columns={item ? 1 : 2}>
            {item ? (
              <Controller
                control={form.control}
                name="active"
                render={({ field }) => <SwitchRow id="item-active" label="Active" hint="Inactive items cannot be sold or rented." checked={field.value} onChange={field.onChange} />}
              />
            ) : (
              <Field id="item-stock" label="Opening stock" hint="How many you have now." error={errors.stock_on_hand?.message}>
                <Input {...control("item-stock", errors.stock_on_hand?.message)} {...form.register("stock_on_hand")} inputMode="numeric" placeholder="0" />
              </Field>
            )}
            <Field id="item-low" label="Low stock level" hint="For goods you sell: listed as running low at this many or fewer." error={errors.low_stock_level?.message}>
              <Input {...control("item-low", errors.low_stock_level?.message)} {...form.register("low_stock_level")} inputMode="numeric" />
            </Field>
          </FormSection>
        </>
      )}
      {steps.index === 1 && (
        <FormSection title="Selling">
          <Controller
            control={form.control}
            name="can_sell"
            render={({ field }) => <SwitchRow id="item-can-sell" label="Can be sold" hint="Shows up when making a sale." checked={field.value} onChange={(on) => toggle("can_sell", on)} />}
          />
          {canSell && <div className="grid gap-4 sm:grid-cols-2">{amount("sale_price", "Sale price (Rs.)")}</div>}
        </FormSection>
      )}
      {steps.index === 2 && (
        <>
          <FormSection title="Renting">
            <Controller
              control={form.control}
              name="can_rent"
              render={({ field }) => <SwitchRow id="item-can-rent" label="Can be rented" hint="Shows up when starting a rental." checked={field.value} onChange={(on) => toggle("can_rent", on)} />}
            />
          </FormSection>
          {canRent && (
            <>
              <FormSection title="Rates" description="The cheapest mix of day, week and month rates is charged." columns={3}>
                {amount("rent_daily_rate", "Daily rate (Rs.)")}
                {amount("rent_weekly_rate", "Weekly rate (Rs.)", "Optional")}
                {amount("rent_monthly_rate", "Monthly rate (Rs.)", "Optional")}
              </FormSection>
              <FormSection title="Deposit" columns={2}>
                {amount("deposit_amount", "Suggested deposit (Rs.)", "Offered when a rental starts.")}
              </FormSection>
            </>
          )}
        </>
      )}
    </FormDialog>
  );
}
