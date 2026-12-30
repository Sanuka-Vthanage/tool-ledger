import { useMutation, useQuery } from "@tanstack/react-query";
import { CloudUpload, ExternalLink } from "lucide-react";
import { useEffect } from "react";
import { useSearchParams } from "react-router";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { ErrorMessage } from "@/components/app/Feedback";
import { QueryView } from "@/components/app/QueryView";
import { FactList, Section } from "@/components/app/Section";
import { StatusBadge, type Tone } from "@/components/app/StatusBadge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { showDateTime } from "@/lib/dates";
import { toast } from "@/lib/toast";
import type { BackupRun, Backups } from "@/lib/types";

const STATUS: Record<BackupRun["status"], [Tone, string]> = {
  queued: ["info", "Waiting"],
  running: ["info", "Running"],
  done: ["success", "Saved"],
  failed: ["danger", "Failed"],
};

const showSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Says how it went when Google sends the owner back here (?drive=…), then tidies the address. */
function useReturnFromGoogle() {
  const [params, setParams] = useSearchParams();
  const result = params.get("drive");
  useEffect(() => {
    if (!result) return;
    if (result === "connected") toast.success("Google Drive connected. The first backup starts within a minute.");
    else if (result === "denied") toast.info("Google Drive was not connected.");
    else toast.error("Google Drive could not be connected. Try again.");
    setParams(
      (now) => {
        now.delete("drive");
        return now;
      },
      { replace: true },
    );
  }, [result, setParams]);
}

function problemWith(data: Backups): string {
  if (data.link?.needs_reconnect) return "Google Drive is no longer linked, so no backups are being made. Connect it again.";
  if (data.stalled) return "The backup has not started. The backup worker may not be running on the server.";
  if (data.overdue) return "There has been no backup for more than two days.";
  return "";
}

function ConnectButton({ label }: { label: string }) {
  const connect = useMutation({
    mutationFn: () => api.post<{ url: string; app_url: string }>("/backups/google/start"),
    meta: { errors: "toast" },
    onSuccess: ({ url, app_url }) => {
      // Google returns to the server's own address, and this browser is signed in only at the address it is on now.
      if (new URL(app_url).origin !== window.location.origin) toast.error(`Open ToolLedger at ${app_url} to connect Google Drive.`);
      else window.location.assign(url);
    },
  });
  return (
    <Button onClick={() => connect.mutate()} disabled={connect.isPending} className="justify-self-start">
      {connect.isPending ? "Opening Google…" : label}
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
                <span>
                  {showDateTime(run.created_at)}
                  <span className="text-muted-foreground">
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

function Linked({ data, link }: { data: Backups; link: NonNullable<Backups["link"]> }) {
  const run = useMutation({ mutationFn: () => api.post<Backups>("/backups/run"), meta: { errors: "toast" } });
  const disconnect = useMutation({
    mutationFn: () => api.post<Backups>("/backups/disconnect"),
    meta: { errors: "toast" },
    onSuccess: () => toast.success("Google Drive disconnected."),
  });
  return (
    <>
      <FactList
        items={[
          ["Google account", link.account_email ?? "—"],
          ["Last backup", data.last_success ? showDateTime(data.last_success.finished_at) : "None yet"],
          ["Every night at", `${String(data.hour).padStart(2, "0")}:00`],
          [
            "Folder",
            <a key="folder" href={link.folder_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
              Open in Google Drive <ExternalLink className="size-3.5" aria-hidden />
            </a>,
          ],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {link.needs_reconnect ? (
          <ConnectButton label="Connect again" />
        ) : (
          <Button onClick={() => run.mutate()} disabled={run.isPending || data.in_progress}>
            <CloudUpload aria-hidden /> {data.in_progress ? "Backing up…" : "Back up now"}
          </Button>
        )}
        <ConfirmDialog
          trigger={
            <Button variant="outline" disabled={disconnect.isPending}>
              Disconnect
            </Button>
          }
          title="Disconnect Google Drive?"
          description="No more backups are made until you connect it again. The backups already in Google Drive stay there."
          confirm="Disconnect"
          onConfirm={() => disconnect.mutate()}
          destructive
        />
      </div>
    </>
  );
}

/** For the owner: links Google Drive and shows whether the nightly backups work. */
export function BackupSection() {
  useReturnFromGoogle();
  const backups = useQuery({
    queryKey: ["backups"],
    queryFn: () => api.get<Backups>("/backups"),
    refetchInterval: (query) => (query.state.data?.in_progress ? 3_000 : 60_000),
  });
  return (
    <Section title="Backups" description="A copy of all shop data, saved to your Google Drive every night.">
      <QueryView query={backups} label="Loading backups…" rows={3}>
        {(data) => (
          <div className="grid gap-4">
            <ErrorMessage className="mb-0">{problemWith(data)}</ErrorMessage>
            {!data.configured ? (
              <p className="text-muted-foreground">Google Drive is not set up on the server yet. The steps are in the README, under Google Drive backups.</p>
            ) : data.link ? (
              <Linked data={data} link={data.link} />
            ) : (
              <>
                <p className="text-muted-foreground">
                  ToolLedger can see only the backups it saves, nothing else in your Drive. The files hold customer details and are not encrypted, so use a Google account that only you can open.
                </p>
                <ConnectButton label="Connect Google Drive" />
              </>
            )}
            <Runs runs={data.recent} />
          </div>
        )}
      </QueryView>
    </Section>
  );
}
