import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";

import { Field } from "@/components/app/Field";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { control } from "@/lib/forms";

/** Who came, when it was not the customer in person. Names used before for the customer are suggested; nothing is required. */
export function PersonField({
  id,
  label,
  hint = "Only if someone else came for the customer.",
  error,
  customerId,
  className,
  ...input
}: { id: string; label: string; hint?: string; error?: string; customerId?: string | null } & Omit<ComponentProps<typeof Input>, "id">) {
  const people = useQuery({
    queryKey: ["customers", customerId, "people"],
    queryFn: () => api.get<string[]>(`/customers/${customerId}/people`),
    enabled: Boolean(customerId),
  });
  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <Input {...control(id, error)} {...input} list={`${id}-names`} autoComplete="off" />
      <datalist id={`${id}-names`}>
        {people.data?.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </Field>
  );
}
