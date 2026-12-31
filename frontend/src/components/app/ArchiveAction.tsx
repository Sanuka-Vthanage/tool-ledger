import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { useCan } from "@/app/session";
import { AskDialog } from "@/components/app/AskDialog";
import { IconAction } from "@/components/app/RowActions";
import { Button } from "@/components/ui/button";
import { api, messageOf } from "@/lib/api";
import { archivePath, type Archivable } from "@/lib/archive";
import { toast } from "@/lib/toast";

/**
 * The archive button of a record and its popup. Shown to the owner only. It is an icon in a table row; on the record's
 * own page, give `backTo`, the list to go to afterwards.
 */
export function ArchiveAction({ record, backTo }: { record: Archivable; backTo?: string }) {
  const can = useCan();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const run = useMutation({
    mutationFn: async () => {
      await api.post(archivePath(record));
      // Before everything on screen is refreshed: the record's own page would ask for it again and report an error.
      if (backTo) {
        client.removeQueries({ predicate: (query) => query.queryKey.includes(record.id) });
        void navigate(backTo, { replace: true });
      }
    },
    meta: { errors: "inline" },
    onSuccess: () => {
      setOpen(false);
      toast.success(`${record.name} archived.`);
    },
  });
  if (!can("archive")) return null;
  const ask = () => {
    run.reset();
    setOpen(true);
  };
  return (
    <>
      {backTo ? (
        <Button variant="outline" onClick={ask}>
          <Archive aria-hidden /> Archive
        </Button>
      ) : (
        <IconAction icon={Archive} label={`Archive ${record.name}`} tip="Archive" onClick={ask} />
      )}
      {open && (
        <AskDialog
          title={`Archive ${record.name}?`}
          description={`${record.effect} You can restore it from the Archive page.`}
          confirm="Archive"
          busyLabel="Archiving…"
          busy={run.isPending}
          error={run.error ? messageOf(run.error) : undefined}
          onConfirm={() => run.mutate()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
