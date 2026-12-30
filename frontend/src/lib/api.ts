import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      // The server refuses changes without this header, which other websites cannot send.
      headers: { "X-Requested-With": "ToolLedger", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline", "The server could not be reached. Check that it is running, then try again.");
  }
  if (response.status === 204) return undefined as T;
  const data: unknown = await response.json().catch(() => null);
  if (response.ok) return data as T;
  const error = (data as { error?: { code: string; message: string; fields?: Record<string, string> } } | null)?.error;
  throw new ApiError(response.status, error?.code ?? "unavailable", error?.message ?? "The server is not available right now. Try again in a moment.", error?.fields);
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
};

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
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
