import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

import { idleFor } from "@/lib/activity";

/** What the API says went wrong. `fields` maps a field name (or `items.0.quantity`) to its message. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const TIMEOUT_MS = 30_000;
const UNAVAILABLE = "The server is not available right now. Try again in a moment.";

async function request<T>(method: string, path: string, body?: unknown, read?: (response: Response) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      // The server refuses changes without this header, which other websites cannot send.
      // X-Idle: nobody is using the app, so this request must not keep the session open.
      headers: {
        "X-Requested-With": "ToolLedger",
        ...(idleFor() > 60_000 ? { "X-Idle": "1" } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort.signal,
    });
    if (response.status === 204) return undefined as T;
    if (read && response.ok) return await read(response);
    const text = await response.text();
    try {
      data = JSON.parse(text);
    } catch {
      throw new ApiError(response.ok ? 502 : response.status, "unavailable", UNAVAILABLE);
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (abort.signal.aborted) {
      const message = method === "GET" ? "The server took too long to answer. Try again." : "The server took too long to answer. It may still have saved this, so check before you try again.";
      throw new ApiError(0, "timeout", message);
    }
    throw new ApiError(0, "offline", "The server could not be reached. Check that it is running, then try again.");
  } finally {
    clearTimeout(timer);
  }
  if (response.ok) return data as T;
  const error = (data as { error?: { code: string; message: string; fields?: Record<string, string> } } | null)?.error;
  throw new ApiError(response.status, error?.code ?? "unavailable", error?.message ?? UNAVAILABLE, error?.fields);
}

/** Hands a file from the server to the browser, which saves it. The desktop app asks where. */
async function save(response: Response): Promise<void> {
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "download";
  saveFile(name, await response.blob());
}

export function saveFile(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  download: (path: string) => request<void>("GET", path, undefined, save),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  delete: (path: string) => request<undefined>("DELETE", path),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
};

export function messageOf(error: unknown): string {
  // Any other error is a fault in the app, and its text means nothing to the user.
  return error instanceof ApiError ? error.message : "Something went wrong. Reload the page and try again.";
}

/**
 * Puts the server's field errors under their fields. Returns the message for the top of the form, or "" when every
 * problem is already shown beside its field.
 */
export function showServerErrors<T extends FieldValues>(form: UseFormReturn<T, unknown, never> | UseFormReturn<T>, error: unknown, known: readonly string[]): string {
  if (!(error instanceof ApiError)) return messageOf(error);
  const entries = Object.entries(error.fields);
  const placed = entries.filter(([name]) => known.includes(name.split(".")[0] ?? ""));
  for (const [name, message] of placed) (form as UseFormReturn<T>).setError(name as Path<T>, { type: "server", message });
  return entries.length > 0 && placed.length === entries.length ? "" : error.message;
}

/** Builds "?a=1&b=2", leaving out empty values. */
export function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : "";
}
