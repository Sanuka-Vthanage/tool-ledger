import { useMutation, useQuery } from "@tanstack/react-query";
import { FolderOpen, HardDriveDownload } from "lucide-react";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { ErrorMessage } from "@/components/app/Feedback";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { StatusBadge, type Tone } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { desktop } from "@/lib/desktop";
import { toast } from "@/lib/toast";
import type { BackupRun, Backups } from "@/lib/types";

const STATUS: Record<BackupRun["status"], [Tone, string]> = {
  running: ["info", "Running"],
  done: ["success", "Saved"],
  failed: ["danger", "Failed"],
};

const showSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function problemWith(data: Backups): string {
  if (data.folder?.missing) return "The backup folder is not there right now. If it is on a USB drive, plug it in: a backup that is due is then made within a minute.";
  if (data.attention === "failed") return "The last backup on this PC failed. The reason is below.";
  if (data.attention === "old") return "There has been no backup for more than a week.";
  return "";
}

function ChooseFolder({ label, first }: { label: string; first?: boolean }) {
  const app = desktop();
  const choose = useMutation({
    mutationFn: async () => {
      const path = await app?.chooseFolder();
      return path ? api.post<Backups>("/backups/folder", { path }) : null;
    },
    meta: { errors: "toast" },
    onSuccess: (saved) => saved && toast.success("Backups on this PC are now saved there."),
  });
  if (!app) return first ? <p>Open the ToolLedger app on this PC to choose a folder.</p> : null;
  return (
    <Button variant={first ? "default" : "outline"} onClick={() => choose.mutate()} disabled={choose.isPending} className="justify-self-start">
      <FolderOpen aria-hidden /> {label}
    </Button>
  );
}

function Runs({ runs }: { runs: BackupRun[] }) {
  if (runs.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h3 className="font-medium">Recent backups</h3>
      <ul className="divide-y rounded-lg border">
        {runs.map((run) => {
          const [tone, label] = STATUS[run.status];
          return (
            <li key={run.id} className="grid gap-1 px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words">
                  {showDateTime(run.created_at)}
                  <span className="text-muted-foreground">
                    {` · ${run.pc}`}
                    {run.trigger === "manual" && " · by hand"}
                    {run.size_bytes !== null && ` · ${showSize(run.size_bytes)}`}
                  </span>
                </span>
                <StatusBadge tone={tone} live={run.status === "running"}>
                  {label}
                </StatusBadge>
              </div>
              {run.error && <p className="text-xs text-destructive">{run.error}</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ThisPc({ data, folder }: { data: Backups; folder: NonNullable<Backups["folder"]> }) {
  const run = useMutation({ mutationFn: () => api.post<Backups>("/backups/run"), meta: { errors: "toast" } });
  const clear = useMutation({
    mutationFn: () => api.post<Backups>("/backups/folder/clear"),
    meta: { errors: "toast" },
    onSuccess: () => toast.success("Backups on this PC are turned off."),
  });
  return (
    <>
      <FactList
        items={[
          ["Folder on this PC", <span key="folder" className="break-all">{folder.path}</span>],
          ["Last backup", data.last_success ? `${showDateTime(data.last_success.created_at)}, on ${data.last_success.pc}` : "None yet"],
          ["Every night at", `${String(data.hour).padStart(2, "0")}:00, or when ToolLedger is next open`],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => run.mutate()} disabled={run.isPending || data.in_progress || folder.missing}>
          <HardDriveDownload aria-hidden /> {data.in_progress ? "Backing up…" : "Back up now"}
        </Button>
        <ChooseFolder label="Change folder" />
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={clear.isPending}>
              Turn off
            </Button>
          }
          title="Turn off backups on this PC?"
          description="No more backups are made here until you choose a folder again. The backups already saved stay where they are."
          confirm="Turn off"
          onConfirm={() => clear.mutate()}
          destructive
        />
      </div>
    </>
  );
}

/** For the owner: where this PC saves its backups, and whether they work. */
export function BackupSection() {
  const backups = useQuery({
    queryKey: ["backups"],
    queryFn: () => api.get<Backups>("/backups"),
    refetchInterval: (query) => (query.state.data?.in_progress ? 2_000 : 60_000),
  });
  return (
    <Section title="Backups" description="A copy of all shop data, saved to a folder you choose.">
      <QueryView query={backups} label="Loading backups…" rows={3}>
        {(data) => (
          <div className="grid gap-4">
            <ErrorMessage className="mb-0">{problemWith(data)}</ErrorMessage>
            {data.folder ? <ThisPc data={data} folder={data.folder} /> : null}
            <p className="text-muted-foreground">
              Use a USB drive, or a Google Drive folder on this PC to have a copy online. The files hold customer details and are not encrypted, so keep them where only you can open them.
            </p>
            {!data.folder && <ChooseFolder label="Choose folder" first />}
            {data.others.length > 0 && <p className="break-words text-muted-foreground">Backups are also made on {data.others.map(({ pc, path }) => `${pc} (${path})`).join(", ")}.</p>}
            <Runs runs={data.recent} />
          </div>
        )}
      </QueryView>
    </Section>
  );
}
