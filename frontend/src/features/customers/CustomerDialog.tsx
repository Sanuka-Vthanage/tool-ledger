import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog, FormSection } from "@/components/app/FormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useSteps, type StepDef } from "@/hooks/use-steps";
import { api, showServerErrors } from "@/lib/api";
import { control, text } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { Customer, WithWarnings } from "@/lib/types";

const TITLES = ["Mr.", "Mrs.", "Miss", "Ms.", "Dr.", "Eng.", "Rev.", "Other"];

const schema = z
  .object({
    title: z.string(),
    name: text(120),
    phone: text(40),
    whatsapp: text(40),
    id_number: text(60),
    address: text(2000),
    company_name: text(160),
    company_address: text(2000),
    site_address: text(2000),
    notes: text(2000),
  })
  .refine((v) => v.name || v.company_name || v.phone, { path: ["name"], message: "Enter a name, a company name or a phone number." });
type Values = z.infer<typeof schema>;
const FIELDS = ["title", "name", "phone", "whatsapp", "id_number", "address", "company_name", "company_address", "site_address", "notes"] as const;

const STEPS: StepDef<Values>[] = [
  // The name may stay empty when a company follows, so that rule waits until the customer is saved.
  { label: "Contact", fields: ["title", "phone", "whatsapp", "id_number"], later: ["name"] },
  { label: "Company", fields: ["company_name", "company_address"] },
  { label: "Address and notes", fields: ["address", "site_address", "notes"] },
];

/** Adds a customer, or edits one. */
export function CustomerDialog({ customer, name = "", onClose, onSaved }: { customer?: Customer; name?: string; onClose: () => void; onSaved?: (customer: Customer) => void }) {
  const [problem, setProblem] = useState("");
  // Someone typing a number into the customer search is looking for a phone number.
  const typedPhone = /^[+\d][\d\s-]+$/.test(name);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: customer
      ? (Object.fromEntries(FIELDS.map((field) => [field, customer[field] ?? ""])) as Values)
      : { ...(Object.fromEntries(FIELDS.map((field) => [field, ""])) as Values), name: typedPhone ? "" : name, phone: typedPhone ? name : "" },
  });
  const errors = form.formState.errors;
  const { steps, onInvalid, onServerError } = useSteps(form, STEPS, { free: Boolean(customer), early: true });
  const save = useMutation({
    mutationFn: (values: Values) => (customer ? api.put<WithWarnings<Customer>>(`/customers/${customer.id}`, values) : api.post<WithWarnings<Customer>>("/customers", values)),
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      toast.success(customer ? `${saved.display_name} updated.` : `${saved.display_name} added.`);
      for (const warning of saved.warnings) toast.info(warning);
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => {
      setProblem(showServerErrors(form, error, FIELDS));
      onServerError(error);
    },
  });

  const input = (field: (typeof FIELDS)[number], label: string, extra: { type?: string; inputMode?: "tel" } = {}) => (
    <Field id={`customer-${field}`} label={label} error={errors[field]?.message}>
      <Input {...control(`customer-${field}`, errors[field]?.message)} {...form.register(field)} {...extra} />
    </Field>
  );
  const copy = (from: "phone" | "address", to: "whatsapp" | "site_address", label: string) => (
    <Button type="button" variant="link" size="xs" className="h-auto justify-self-start px-0" onClick={() => form.setValue(to, form.getValues(from), { shouldDirty: true })}>
      {label}
    </Button>
  );

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={customer ? "Edit customer" : "Add customer"}
      description="Only a name, a company name or a phone number is needed."
      submitLabel={customer ? "Save changes" : "Add customer"}
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values), onInvalid)}
      size="lg"
      steps={steps}
    >
      {steps.index === 0 && (
        <>
          <FormSection title="Who they are" columns={2}>
            <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 sm:col-span-2">
              <Field id="customer-title" label="Title">
                <NativeSelect id="customer-title" className="w-full" {...form.register("title")}>
                  <NativeSelectOption value="">None</NativeSelectOption>
                  {TITLES.map((title) => (
                    <NativeSelectOption key={title}>{title}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              {input("name", "Name")}
            </div>
            {input("id_number", "ID number")}
          </FormSection>
          <FormSection title="How to reach them" columns={2}>
            {input("phone", "Phone", { inputMode: "tel" })}
            <div className="grid content-start gap-1">
              {input("whatsapp", "WhatsApp", { inputMode: "tel" })}
              {copy("phone", "whatsapp", "Same as phone")}
            </div>
          </FormSection>
        </>
      )}
      {steps.index === 1 && (
        <FormSection title="Company" description="Only when they buy or rent for a business. Its name and address go on the invoice.">
          {input("company_name", "Company name")}
          {input("company_address", "Company address")}
        </FormSection>
      )}
      {steps.index === 2 && (
        <>
          <FormSection title="Addresses">
            {input("address", "Address")}
            <div className="grid content-start gap-1">
              {input("site_address", "Site address")}
              {copy("address", "site_address", "Same as address")}
            </div>
          </FormSection>
          <FormSection title="Anything else">
            <Field id="customer-notes" label="Notes" hint="For staff. Not printed." error={errors.notes?.message}>
              <Textarea {...control("customer-notes", errors.notes?.message)} {...form.register("notes")} />
            </Field>
          </FormSection>
        </>
      )}
    </FormDialog>
  );
}
