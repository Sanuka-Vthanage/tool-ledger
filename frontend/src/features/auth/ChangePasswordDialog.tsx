import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { PasswordInput } from "@/features/auth/PasswordInput";
import { api, showServerErrors } from "@/lib/api";
import { control } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { User } from "@/lib/types";

const schema = z.object({
  current_password: z.string().min(1, "Enter your current password."),
  new_password: z.string().min(8, "Use at least 8 characters."),
});

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [problem, setProblem] = useState("");
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { current_password: "", new_password: "" } });
  const errors = form.formState.errors;
  const save = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => api.post<User>("/auth/password", values),
    onMutate: () => setProblem(""),
    onSuccess: () => {
      toast.success("Password changed. Other devices were signed out.");
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["current_password", "new_password"])),
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Change password"
      submitLabel="Change password"
      busyLabel="Changing…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      <Field id="current-password" label="Current password" error={errors.current_password?.message}>
        <PasswordInput {...control("current-password", errors.current_password?.message)} {...form.register("current_password")} autoComplete="current-password" />
      </Field>
      <Field id="new-password" label="New password" hint="At least 8 characters." error={errors.new_password?.message}>
        <PasswordInput {...control("new-password", errors.new_password?.message)} {...form.register("new_password")} autoComplete="new-password" />
      </Field>
    </FormDialog>
  );
}
