import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { useForm } from "react-hook-form";
import { Navigate, useSearchParams } from "react-router";
import { z } from "zod";

import { useSession } from "@/app/session";
import { ErrorMessage } from "@/components/app/Feedback";
import { Field } from "@/components/app/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/features/auth/PasswordInput";
import { AuthLayout } from "@/layouts/AuthLayout";
import { api, messageOf } from "@/lib/api";
import { control } from "@/lib/forms";
import { toast } from "@/lib/toast";
import type { User } from "@/lib/types";

const schema = z.object({
  username: z.string().trim().min(1, "Enter your username."),
  password: z.string().min(1, "Enter your password."),
});

/** Only paths inside this app, so a crafted link cannot send someone elsewhere after signing in. */
export const safeNext = (next: string | null): string => (next && /^\/(?![/\\])/.test(next) ? next : "/");

export function SignInPage() {
  const { user, signedIn } = useSession();
  const [params] = useSearchParams();
  const status = useQuery({ queryKey: ["auth-status"], queryFn: () => api.get<{ setup_needed: boolean }>("/auth/status") });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { username: "", password: "" } });
  const errors = form.formState.errors;
  const signIn = useMutation({
    mutationFn: (values: z.infer<typeof schema>) => api.post<User>("/auth/login", values),
    meta: { errors: "inline" },
    onSuccess: (who) => {
      signedIn(who);
      toast.success(`Welcome back, ${who.full_name}.`);
    },
    onError: () => {
      form.resetField("password");
      form.setFocus("password");
    },
  });

  if (user) return <Navigate to={safeNext(params.get("next"))} replace />;
  if (status.data?.setup_needed) return <Navigate to="/setup" replace />;

  return (
    <AuthLayout title="Sign in" description="Use the username and password you were given.">
      <form onSubmit={form.handleSubmit((values) => signIn.mutate(values))} className="grid gap-4" noValidate>
        <ErrorMessage className="mb-0">{signIn.error ? messageOf(signIn.error) : ""}</ErrorMessage>
        <Field id="username" label="Username" error={errors.username?.message}>
          <Input {...control("username", errors.username?.message)} {...form.register("username")} autoComplete="username" autoCapitalize="none" autoFocus />
        </Field>
        <Field id="password" label="Password" error={errors.password?.message}>
          <PasswordInput {...control("password", errors.password?.message)} {...form.register("password")} autoComplete="current-password" />
        </Field>
        <Button type="submit" disabled={signIn.isPending}>
          <LogIn aria-hidden /> {signIn.isPending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
