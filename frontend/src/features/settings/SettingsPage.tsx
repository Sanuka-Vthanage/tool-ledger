import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { ME, useSession } from "@/app/session";
import { ErrorMessage } from "@/components/app/Feedback";
import { Field } from "@/components/app/Field";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChangePasswordDialog } from "@/features/auth/ChangePasswordDialog";
import { BackupSection } from "@/features/settings/BackupSection";
import { InvoiceDesignSection } from "@/features/settings/InvoiceDesignSection";
import { useThemeReveal, type ThemeChoice } from "@/hooks/use-theme-reveal";
import { api, showServerErrors } from "@/lib/api";
import { control, requiredText, text } from "@/lib/forms";
import { ROLE_LABELS } from "@/lib/labels";
import { useShop } from "@/lib/queries";
import { toast } from "@/lib/toast";
import type { Shop, User } from "@/lib/types";

const shopSchema = z.object({ name: requiredText(120, "Enter the shop's name."), address: text(500), phone: text(60) });
type ShopValues = z.infer<typeof shopSchema>;
const shopValues = (shop: Shop): ShopValues => ({ name: shop.name, address: shop.address ?? "", phone: shop.phone ?? "" });

function ShopForm({ shop }: { shop: Shop }) {
  const [problem, setProblem] = useState("");
  const form = useForm<ShopValues>({ resolver: zodResolver(shopSchema), defaultValues: shopValues(shop) });
  const { errors, isDirty } = form.formState;
  const save = useMutation({
    mutationFn: (values: ShopValues) => api.put<Shop>("/shop", values),
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      form.reset(shopValues(saved));
      toast.success("Shop details saved.");
    },
    onError: (error) => setProblem(showServerErrors(form, error, Object.keys(shopSchema.shape))),
  });
  return (
    <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="grid gap-4">
      <ErrorMessage className="mb-0">{problem}</ErrorMessage>
      <Field id="shop-name" label="Shop name" error={errors.name?.message}>
        <Input {...control("shop-name", errors.name?.message)} {...form.register("name")} />
      </Field>
      <Field id="shop-address" label="Address (optional)" error={errors.address?.message}>
        <Textarea {...control("shop-address", errors.address?.message)} {...form.register("address")} rows={3} />
      </Field>
      <Field id="shop-phone" label="Phone (optional)" error={errors.phone?.message}>
        <Input {...control("shop-phone", errors.phone?.message)} {...form.register("phone")} inputMode="tel" />
      </Field>
      <Button type="submit" disabled={!isDirty || save.isPending} className="justify-self-start">
        {save.isPending ? "Saving…" : "Save shop details"}
      </Button>
    </form>
  );
}

function ShopSection() {
  const shop = useShop();
  return (
    <Section title="Shop details" description="Printed at the top of every invoice.">
      <QueryView query={shop} label="Loading shop details…" rows={3}>
        {(data) => <ShopForm shop={data} />}
      </QueryView>
    </Section>
  );
}

const nameSchema = z.object({ full_name: requiredText(120, "Enter your name.") });

function AccountSection({ user }: { user: User }) {
  const client = useQueryClient();
  const [problem, setProblem] = useState("");
  const [changing, setChanging] = useState(false);
  const form = useForm({ resolver: zodResolver(nameSchema), defaultValues: { full_name: user.full_name } });
  const { errors, isDirty } = form.formState;
  const save = useMutation({
    mutationFn: (values: z.infer<typeof nameSchema>) => api.put<User>("/me", values),
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      client.setQueryData(ME, saved);
      form.reset({ full_name: saved.full_name });
      toast.success("Your name was changed.");
    },
    onError: (error) => setProblem(showServerErrors(form, error, ["full_name"])),
  });
  return (
    <Section
      title="Your account"
      description="Your name is kept with the sales, rentals and payments you record."
      action={
        <Button variant="outline" size="sm" onClick={() => setChanging(true)}>
          <KeyRound aria-hidden /> Change password
        </Button>
      }
    >
      <form onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="grid gap-4">
        <ErrorMessage className="mb-0">{problem}</ErrorMessage>
        <Field id="full-name" label="Your name" error={errors.full_name?.message}>
          <Input {...control("full-name", errors.full_name?.message)} {...form.register("full_name")} autoComplete="name" />
        </Field>
        <FactList
          items={[
            ["Username", user.username],
            ["Role", ROLE_LABELS[user.role]],
          ]}
        />
        <Button type="submit" disabled={!isDirty || save.isPending} className="justify-self-start">
          {save.isPending ? "Saving…" : "Save name"}
        </Button>
      </form>
      {changing && <ChangePasswordDialog onClose={() => setChanging(false)} />}
    </Section>
  );
}

const THEMES: { value: ThemeChoice; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Same as device", icon: Monitor },
];

function AppearanceSection() {
  const { choice, change } = useThemeReveal();
  return (
    <Section title="Appearance" description="Kept in this browser only.">
      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="sr-only">Theme</legend>
        {THEMES.map((theme) => (
          <label
            key={theme.value}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 font-medium transition-colors hover:border-foreground/25 has-checked:border-ring has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/20"
          >
            <input type="radio" name="theme" value={theme.value} checked={choice === theme.value} onChange={(e) => change(theme.value, e.currentTarget.parentElement!)} className="sr-only" />
            <theme.icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            {theme.label}
          </label>
        ))}
      </fieldset>
    </Section>
  );
}

/** Everyone's own account and theme, and for the owner the shop's details and backups. */
export function SettingsPage() {
  const { user } = useSession();
  if (!user) return null;
  return (
    <>
      <PageHeader title="Settings" description={user.role === "owner" ? "Your shop, your account and how the app looks." : "Your account and how the app looks."} />
      <div className="grid max-w-2xl gap-6">
        {user.role === "owner" && <ShopSection />}
        {user.role === "owner" && <InvoiceDesignSection />}
        {user.role === "owner" && <BackupSection />}
        <AccountSection user={user} />
        <AppearanceSection />
      </div>
    </>
  );
}
