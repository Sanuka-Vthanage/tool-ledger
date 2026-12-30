import { useState } from "react";

import { Picker } from "@/components/app/Picker";
import { CustomerDialog } from "@/features/customers/CustomerDialog";
import { listProblem, useCustomers } from "@/lib/queries";
import type { Customer } from "@/lib/types";

/** Chooses a customer by name, company or phone, or adds a new one without leaving the form. */
export function CustomerPicker({
  id,
  value,
  onChange,
  walkIn = false,
  error,
}: {
  id: string;
  value: string | null;
  onChange: (id: string | null, customer?: Customer) => void;
  /** Allows no customer at all. */
  walkIn?: boolean;
  error?: string;
}) {
  const customers = useCustomers();
  const [creating, setCreating] = useState<string>();
  const rows = customers.data ?? [];
  return (
    <>
      <Picker
        id={id}
        options={rows.map((c) => ({ value: c.id, label: c.display_name, sub: [c.name ? c.company_name : null, c.phone].filter(Boolean).join(" · ") }))}
        value={value}
        onChange={(next) => onChange(next, rows.find((c) => c.id === next))}
        placeholder={customers.isPending ? "Loading customers…" : customers.isError && !customers.data ? "Customers could not be loaded" : "Choose a customer"}
        searchLabel="Search by name, company or phone"
        empty="No customers match."
        problem={listProblem(customers)}
        clearLabel={walkIn ? "Walk-in customer" : undefined}
        invalid={Boolean(error)}
        describedBy={error ? `${id}-error` : undefined}
        create={{ label: "Add a new customer", onSelect: setCreating }}
      />
      {creating !== undefined && <CustomerDialog name={creating} onClose={() => setCreating(undefined)} onSaved={(saved) => onChange(saved.id, saved)} />}
    </>
  );
}
