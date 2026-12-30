import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { Input } from "@/components/ui/input";
import { api, messageOf } from "@/lib/api";
import { control } from "@/lib/forms";
import { toast } from "@/lib/toast";

/** Something that is undone with a stated reason: a void, or a deposit refund. */
export type ReasonAction = { title: string; description: string; label: string; path: string; done: string };

export function ReasonDialog({ action, onClose }: { action: ReasonAction; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const error = missing && !reason.trim() ? "Enter a reason." : undefined;
  const run = useMutation({
    mutationFn: () => api.post(action.path, { reason: reason.trim() }),
    onSuccess: () => {
      toast.success(action.done);
      onClose();
    },
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={action.title}
      description={action.description}
      submitLabel={action.label}
      busyLabel="Saving…"
      busy={run.isPending}
      destructive
      error={run.error ? messageOf(run.error) : ""}
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim()) run.mutate();
        else setMissing(true);
      }}
    >
      <Field id="reason" label="Reason" hint="Kept with the record." error={error}>
        <Input {...control("reason", error)} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} autoFocus />
      </Field>
    </FormDialog>
  );
}
