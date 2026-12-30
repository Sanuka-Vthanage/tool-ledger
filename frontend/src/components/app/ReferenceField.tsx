import type { ComponentProps } from "react";

import { Field } from "@/components/app/Field";
import { Input } from "@/components/ui/input";
import { control } from "@/lib/forms";
import { hasReference } from "@/lib/labels";

/** The bank slip or card receipt number. Not shown for cash, which has none. */
export function ReferenceField({ id, method, error, ...input }: { id: string; method: string; error?: string } & Omit<ComponentProps<typeof Input>, "id">) {
  if (!hasReference(method)) return null;
  return (
    <Field id={id} label="Reference number (optional)" error={error}>
      <Input {...control(id, error)} {...input} autoComplete="off" />
    </Field>
  );
}
