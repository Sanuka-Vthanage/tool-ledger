import { useMutation, useQuery } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Package, Receipt, Trash2, User, UserCog, Wrench, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";

import { AskDialog } from "@/components/app/AskDialog";
import { Pagination, TableFrame, usePaged } from "@/components/app/DataTable";
import { EmptyState } from "@/components/app/EmptyState";
import { FilterTabs } from "@/components/app/FilterTabs";
import { IconTile } from "@/components/app/IconTile";
import { SearchField, Toolbar } from "@/components/app/ListToolbar";
import { PageHeader } from "@/components/app/PageHeader";
import { QueryView } from "@/components/app/QueryView";
import { RecordCard, RecordCards } from "@/components/app/RecordCard";
import { ActionsHead, RowActions } from "@/components/app/RowActions";
import { TableSkeleton } from "@/components/app/Skeletons";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, messageOf } from "@/lib/api";
import { archivePath } from "@/lib/archive";
import { showDateTime } from "@/lib/dates";
import { rupees } from "@/lib/money";
import { toast } from "@/lib/toast";
import type { ArchiveEntry, ArchiveKind } from "@/lib/types";

const KINDS: Record<ArchiveKind, { label: string; one: string; icon: LucideIcon }> = {
  sales: { label: "Sales", one: "Sale", icon: Receipt },
  rentals: { label: "Rentals", one: "Rental", icon: Wrench },
  customers: { label: "Customers", one: "Customer", icon: User },
  items: { label: "Items", one: "Item", icon: Package },
  users: { label: "Staff", one: "Staff", icon: UserCog },
};
const keyOf = (entry: ArchiveEntry) => `${entry.kind}/${entry.id}`;

function Actions({ entry, onDelete }: { entry: ArchiveEntry; onDelete: (entry: ArchiveEntry) => void }) {
  const restore = useMutation({
    mutationFn: () => api.post(`${archivePath(entry)}/restore`),
    meta: { errors: "toast" },
    onSuccess: () => toast.success(`${entry.name} restored.`),
  });
  return (
    <>
      <Button variant="outline" size="xs" aria-label={`Restore ${entry.name}`} disabled={restore.isPending} onClick={() => restore.mutate()}>
        <ArchiveRestore aria-hidden /> Restore
      </Button>
      <Button variant="ghost" size="xs" className="text-destructive hover:text-destructive" aria-label={`Delete ${entry.name} permanently`} onClick={() => onDelete(entry)}>
        <Trash2 aria-hidden /> Delete
      </Button>
    </>
  );
}

function DeleteDialog({ entry, onClose }: { entry: ArchiveEntry; onClose: () => void }) {
  const run = useMutation({
    mutationFn: () => api.delete(archivePath(entry)),
    meta: { errors: "inline" },
    onSuccess: () => {
      toast.success(`${entry.name} deleted permanently.`);
      onClose();
    },
  });
  const also = entry.kind === "sales" || entry.kind === "rentals" ? " Its payments are deleted too." : entry.kind === "items" ? " Its stock history is deleted too." : "";
  return (
    <AskDialog
      title={`Delete ${entry.name} permanently?`}
      description={`It is removed from ToolLedger for good.${also} This cannot be undone.`}
      confirm="Delete permanently"
      busyLabel="Deleting…"
      busy={run.isPending}
      error={run.error ? messageOf(run.error) : undefined}
      destructive
      onConfirm={() => run.mutate()}
      onClose={onClose}
    />
  );
}

function ArchiveTable({ entries, onDelete }: { entries: ArchiveEntry[]; onDelete: (entry: ArchiveEntry) => void }) {
  const paged = usePaged(entries, 25);
  return (
    <TableFrame footer={<Pagination paged={paged} label="Archive pages" noun="records" />}>
      <RecordCards label="Archive">
        {paged.items.map((entry) => (
          <RecordCard
            key={keyOf(entry)}
            title={entry.name}
            sub={[KINDS[entry.kind].one, entry.detail].filter(Boolean).join(" · ")}
            facts={[["Archived", showDateTime(entry.at)], ...(entry.total ? [["Total", rupees(entry.total)] as [string, string]] : [])]}
            action={<Actions entry={entry} onDelete={onDelete} />}
          />
        ))}
      </RecordCards>
      <div className="hidden sm:block">
        <Table>
          <TableCaption className="sr-only">Archive</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Record</TableHead>
              <TableHead scope="col" className="hidden md:table-cell">
                Kind
              </TableHead>
              <TableHead scope="col" className="num hidden lg:table-cell">
                Total
              </TableHead>
              <TableHead scope="col">Archived</TableHead>
              <ActionsHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {paged.items.map((entry) => (
              <TableRow key={keyOf(entry)}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <IconTile icon={KINDS[entry.kind].icon} />
                    <div>
                      <p className="font-medium">{entry.name}</p>
                      {entry.detail && entry.detail !== entry.name && <p className="text-xs text-muted-foreground">{entry.detail}</p>}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">{KINDS[entry.kind].one}</TableCell>
                <TableCell className="num hidden lg:table-cell">{entry.total ? rupees(entry.total) : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="text-muted-foreground">
                  <p>{showDateTime(entry.at)}</p>
                  {entry.by && <p className="text-xs">by {entry.by}</p>}
                </TableCell>
                <RowActions>
                  <Actions entry={entry} onDelete={onDelete} />
                </RowActions>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </TableFrame>
  );
}

export function ArchivePage() {
  const archive = useQuery({ queryKey: ["archive"], queryFn: () => api.get<ArchiveEntry[]>("/archive") });
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<ArchiveKind | "all">("all");
  const [deleting, setDeleting] = useState<ArchiveEntry>();
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (archive.data ?? []).filter((entry) => (kind === "all" || entry.kind === kind) && `${entry.name} ${entry.detail ?? ""}`.toLowerCase().includes(needle));
  }, [archive.data, q, kind]);
  return (
    <>
      <PageHeader title="Archive" description="Records taken out of use. Restore them, or delete them permanently." />
      <Toolbar>
        <SearchField label="Search the archive" value={q} onChange={(e) => setQ(e.target.value)} className="sm:max-w-md sm:flex-1" />
        <FilterTabs
          label="Show"
          value={kind}
          onChange={setKind}
          options={[
            { value: "all", label: "All", count: archive.data?.length },
            ...(Object.keys(KINDS) as ArchiveKind[]).map((value) => ({ value, label: KINDS[value].label, count: archive.data?.filter((entry) => entry.kind === value).length })),
          ]}
        />
      </Toolbar>
      <QueryView query={archive} label="Loading the archive…" skeleton={<TableSkeleton label="Loading the archive…" />}>
        {(all) =>
          shown.length > 0 ? (
            <ArchiveTable entries={shown} onDelete={setDeleting} />
          ) : (
            <EmptyState icon={Archive} title={all.length === 0 ? "The archive is empty" : "Nothing in the archive matches"}>
              {all.length === 0 ? "What you archive is kept here until you restore or delete it." : "Try a different search or filter."}
            </EmptyState>
          )
        }
      </QueryView>
      {deleting && <DeleteDialog entry={deleting} onClose={() => setDeleting(undefined)} />}
    </>
  );
}
