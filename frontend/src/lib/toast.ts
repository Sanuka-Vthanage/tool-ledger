/**
 * Toasts: short messages after an action (saved, sent, refused) so the user always sees that something happened.
 * A tiny store read by <Toaster /> (components/app/Toaster.tsx); call toast.success / toast.error / toast.info from
 * anywhere. The same message twice within a second shows once (a retry or a double click).
 */

export type ToastKind = "success" | "error" | "info";
export type ToastItem = { id: number; kind: ToastKind; message: string };

const MAX = 5;
const DEDUPE_MS = 1000;

let items: ToastItem[] = [];
let seq = 0;
const recent = new Map<string, number>();
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function push(kind: ToastKind, message: string, now = Date.now()): void {
  const text = message.trim();
  if (!text) return;
  const key = `${kind}\u0000${text}`;
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_MS) return;
  recent.set(key, now);
  items = [...items.slice(-(MAX - 1)), { id: ++seq, kind, message: text }];
  emit();
}

export const toast = {
  success: (message: string) => push("success", message),
  error: (message: string) => push("error", message),
  info: (message: string) => push("info", message),
};

/** Removes a toast (closed by the user or timed out). */
export function dismissToast(id: number): void {
  const next = items.filter((t) => t.id !== id);
  if (next.length !== items.length) {
    items = next;
    emit();
  }
}

export function subscribeToasts(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function toastSnapshot(): ToastItem[] {
  return items;
}

/** Test helper: forget every toast. */
export function resetToasts(): void {
  items = [];
  recent.clear();
  emit();
}
