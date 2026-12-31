import type { Tx } from "../db/store.js";

export function audit(tx: Tx, entry: { action: string; type: string; id: number | null; reason: string; details?: string | null; by: number }) {
  tx.add("audit_logs", {
    action: entry.action,
    entity_type: entry.type,
    entity_id: entry.id,
    reason: entry.reason,
    details: entry.details ?? null,
    created_by_id: entry.by,
    created_at: tx.now,
  });
}
