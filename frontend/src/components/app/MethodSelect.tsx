import type { ComponentProps } from "react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { METHOD_LABELS } from "@/lib/labels";
import type { Method } from "@/lib/types";

/** How money changed hands. Credit is only a choice when a sale is made, never when a payment is taken. */
export function MethodSelect({ credit = false, ...props }: ComponentProps<typeof NativeSelect> & { credit?: boolean }) {
  const methods: Method[] = credit ? ["cash", "card", "bank", "credit"] : ["cash", "card", "bank"];
  return (
    <NativeSelect className="w-full" {...props}>
      {methods.map((method) => (
        <NativeSelectOption key={method} value={method}>
          {METHOD_LABELS[method]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
