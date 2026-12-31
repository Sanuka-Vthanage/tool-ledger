import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, Pencil, UserPlus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { useSession } from "@/app/session";
import { TableFrame } from "@/components/app/DataTable";
import { ArchiveAction } from "@/components/app/ArchiveAction";
import { Field } from "@/components/app/Field";
import { FormDialog } from "@/components/app/FormDialog";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { ActionsHead, IconAction, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { StatusBadge } from "@/components/app/StatusBadge";
import { SwitchRow } from "@/components/app/SwitchRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PasswordInput } from "@/features/auth/PasswordInput";
import { api, showServerErrors } from "@/lib/api";
import { showDate } from "@/lib/dates";
import { userToArchive } from "@/lib/archive";
import { control, requiredText } from "@/lib/forms";
import { ROLE_HINTS, ROLE_LABELS } from "@/lib/labels";
import { toast } from "@/lib/toast";
import type { Role, User } from "@/lib/types";

const ROLES = Object.keys(ROLE_LABELS) as Role[];
const password = z.string().min(8, "Use at least 8 characters.");
const details = z.object({
  full_name: requiredText(120, "Enter a full name."),
  role: z.enum(["owner", "cashier", "rental_clerk", "storekeeper"]),
  active: z.boolean(),
  username: z.string().trim(),
  password: z.string(),
});
const adding = details.extend({ username: requiredText(80, "Enter a username.").regex(/^\S*$/, "Usernames cannot contain spaces."), password });
type Values = z.infer<typeof details>;

function StaffDialog({ user, onClose }: { user?: User; onClose: () => void }) {
  const [problem, setProblem] = useState("");
  const form = useForm<Values>({
    resolver: zodResolver(user ? details : adding),
    defaultValues: { full_name: user?.full_name ?? "", username: user?.username ?? "", role: user?.role ?? "cashier", active: user?.active ?? true, password: "" },
  });
  const errors = form.formState.errors;
  const role = useWatch({ control: form.control, name: "role" });
  const save = useMutation({
    mutationFn: ({ full_name, role, active, username, password }: Values) =>
      user ? api.put<User>(`/users/${user.id}`, { full_name, role, active }) : api.post<User>("/users", { full_name, role, username, password }),
    onMutate: () => setProblem(""),
    onSuccess: (saved) => {
      toast.success(user ? `${saved.full_name} updated.` : `${saved.full_name} can now sign in as ${saved.username}.`);
      onClose();
    },
    onError: (error) => setProblem(showServerErrors(form, error, Object.keys(details.shape))),
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={user ? `Edit ${user.full_name}` : "Add staff"}
      submitLabel={user ? "Save changes" : "Add staff"}
      busyLabel="Saving…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      <Field id="staff-name" label="Full name" error={errors.full_name?.message}>
        <Input {...control("staff-name", errors.full_name?.message)} {...form.register("full_name")} autoComplete="off" />
      </Field>
      <Field id="staff-role" label="Role" hint={ROLE_HINTS[role]} error={errors.role?.message}>
        <NativeSelect id="staff-role" className="w-full" {...form.register("role")}>
          {ROLES.map((name) => (
            <NativeSelectOption key={name} value={name}>
              {ROLE_LABELS[name]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {user ? (
        <Controller
          control={form.control}
          name="active"
          render={({ field }) => <SwitchRow id="staff-active" label="Can sign in" hint="Turn off when someone leaves. Their records stay." checked={field.value} onChange={field.onChange} />}
        />
      ) : (
        <>
          <Field id="staff-username" label="Username" error={errors.username?.message}>
            <Input {...control("staff-username", errors.username?.message)} {...form.register("username")} autoComplete="off" autoCapitalize="none" />
          </Field>
          <Field id="staff-password" label="First password" hint="At least 8 characters. They can change it after signing in." error={errors.password?.message}>
            <PasswordInput {...control("staff-password", errors.password?.message)} {...form.register("password")} autoComplete="new-password" />
          </Field>
        </>
      )}
    </FormDialog>
  );
}

function ResetPasswordDialog({ user, onClose }: { user: User; onClose: () => void }) {
  const [problem, setProblem] = useState("");
  const form = useForm({ resolver: zodResolver(z.object({ password })), defaultValues: { password: "" } });
  const error = form.formState.errors.password?.message;
  const save = useMutation({
    mutationFn: (values: { password: string }) => api.post<User>(`/users/${user.id}/password`, values),
    onMutate: () => setProblem(""),
    onSuccess: () => {
      toast.success(`Password reset for ${user.full_name}.`);
      onClose();
    },
    onError: (e) => setProblem(showServerErrors(form, e, ["password"])),
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Reset password: ${user.full_name}`}
      description="They are signed out everywhere and need the new password to come back."
      submitLabel="Reset password"
      busyLabel="Resetting…"
      busy={save.isPending}
      error={problem}
      onSubmit={form.handleSubmit((values) => save.mutate(values))}
    >
      <Field id="reset-password" label="New password" hint="At least 8 characters." error={error}>
        <PasswordInput {...control("reset-password", error)} {...form.register("password")} autoComplete="new-password" />
      </Field>
    </FormDialog>
  );
}

export function StaffPage() {
  const { user: me } = useSession();
  const staff = useQuery({ queryKey: ["users"], queryFn: () => api.get<User[]>("/users") });
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "password"; user: User }>();
  const close = () => setDialog(undefined);
  return (
    <>
      <PageHeader
        title="Staff"
        description="Who can sign in, and what they can do."
        actions={
          <Button onClick={() => setDialog({ kind: "new" })}>
            <UserPlus aria-hidden /> Add staff
          </Button>
        }
      />
      <QueryView query={staff} label="Loading staff…" skeleton={<TableSkeleton label="Loading staff…" />}>
        {(users) => (
          <TableFrame>
            <Table>
              <TableCaption className="sr-only">Staff</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Name</TableHead>
                  <TableHead scope="col">Role</TableHead>
                  <TableHead scope="col" className="hidden sm:table-cell">
                    Status
                  </TableHead>
                  <TableHead scope="col" className="hidden md:table-cell">
                    Added
                  </TableHead>
                  <ActionsHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <p className="font-medium">
                        {user.full_name}
                        {user.id === me?.id && <span className="font-normal text-muted-foreground"> (you)</span>}
                      </p>
                      <p className="text-xs text-muted-foreground">{user.username}</p>
                    </TableCell>
                    <TableCell>{ROLE_LABELS[user.role]}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <StatusBadge tone={user.active ? "success" : "muted"}>{user.active ? "Active" : "Cannot sign in"}</StatusBadge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{showDate(user.created_at)}</TableCell>
                    <RowActions>
                      <IconAction icon={KeyRound} label={`Reset password for ${user.full_name}`} tip="Reset password" onClick={() => setDialog({ kind: "password", user })} />
                      <IconAction icon={Pencil} label={`Edit ${user.full_name}`} tip="Edit" onClick={() => setDialog({ kind: "edit", user })} />
                      {user.id !== me?.id && <ArchiveAction record={userToArchive(user)} />}
                    </RowActions>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </QueryView>
      {dialog?.kind === "new" && <StaffDialog onClose={close} />}
      {dialog?.kind === "edit" && <StaffDialog user={dialog.user} onClose={close} />}
      {dialog?.kind === "password" && <ResetPasswordDialog user={dialog.user} onClose={close} />}
    </>
  );
}
