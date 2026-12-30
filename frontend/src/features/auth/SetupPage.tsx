import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate } from "react-router";
import { z } from "zod";

import { useSession } from "@/app/session";
import { ErrorMessage } from "@/components/app/Feedback";
import { Field } from "@/components/app/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/features/auth/PasswordInput";
import { AuthLayout } from "@/layouts/AuthLayout";
import { api, showServerErrors } from "@/lib/api";
import { control, requiredText } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { User } from "@/lib/types";

const schema = z.object({
  full_name: requiredText(120, "Enter your name."),
  username: requiredText(80, "Choose a username.").regex(/^\S*$/, "Usernames cannot contain spaces."),
  password: z.string().min(8, "Use at least 8 characters."),
});

/** The first page of a new install: makes the owner account. */
export function SetupPage() {
  const { user, signedIn } = useSession();
  const [problem, setProblem] = useState("");
  const status = useQuery({ queryKey: ["auth-status"], queryFn: () => api.get<{ setup_needed: boolean }>("/auth/status") });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { full_name: "", username: "", password: "" } });
  const errors = form.formState.errors;
  const create = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => api.post<User>("/auth/setup", values),
    onMutate: () => setProblem(""),
    meta: { errors: "inline" },
    onSuccess: (who) => {
      signedIn(who);
      toast.success("ToolLedger is ready. You are signed in as the owner.");
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["full_name", "username", "password"])),
  });

  if (user) return <Navigate to="/" replace />;
  if (status.data && !status.data.setup_needed) return <Navigate to="/sign-in" replace />;

  return (
    <AuthLayout title="Set up ToolLedger" description="Create the owner account. You can add staff afterwards.">
      <form onSubmit={form.handleSubmit((values) => create.mutate(values))} className="grid gap-4" noValidate>
        <ErrorMessage className="mb-0">{problem}</ErrorMessage>
        <Field id="full_name" label="Your name" error={errors.full_name?.message}>
          <Input {...control("full_name", errors.full_name?.message)} {...form.register("full_name")} autoComplete="name" autoFocus />
        </Field>
        <Field id="username" label="Username" error={errors.username?.message}>
          <Input {...control("username", errors.username?.message)} {...form.register("username")} autoComplete="username" autoCapitalize="none" />
        </Field>
        <Field id="password" label="Password" hint="At least 8 characters." error={errors.password?.message}>
          <PasswordInput {...control("password", errors.password?.message)} {...form.register("password")} autoComplete="new-password" />
        </Field>
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? "Creating…" : "Create owner account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
