/** Slows down password guessing. Kept in the database, so that starting the app again does not reset it. */
import type { Store } from "../db/store.js";
import { HttpError } from "../errors.js";
import { MINUTE } from "../time.js";

const WINDOW = 15 * MINUTE;
export const PER_ACCOUNT = 5;
/** Several people can share a PC, so this is higher. */
export const PER_CLIENT = 30;

function tooMany(wait: number) {
  const seconds = Math.max(1, Math.ceil(wait / 1000));
  const minutes = Math.ceil(seconds / 60);
  return new HttpError(429, "too_many_attempts", `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`, { "Retry-After": String(seconds) });
}

const keyOf = (store: Store, username: string) => ({ username: username.toLowerCase().slice(0, 80), client: store.config.clientId });

/** Counts an attempt before the password is checked, so that parallel guesses count too. Call clearAttempts() if it was right. */
export async function beginAttempt(store: Store, username: string) {
  const key = keyOf(store, username);
  const now = store.now();
  const recent = await store.attempts
    .find({ client: key.client, created_at: { $gt: new Date(now.getTime() - WINDOW) } })
    .sort({ created_at: -1 })
    .limit(PER_CLIENT)
    .toArray();
  for (const [rows, limit] of [[recent.filter((row) => row.username === key.username), PER_ACCOUNT], [recent, PER_CLIENT]] as const) {
    // Allowed again once the oldest of the last `limit` attempts leaves the window.
    const oldest = rows[limit - 1];
    if (oldest) {
      store.log.warn(`Sign-in blocked after too many attempts: username=${JSON.stringify(key.username)}`);
      throw tooMany(oldest.created_at.getTime() + WINDOW - now.getTime());
    }
  }
  await store.attempts.insertOne({ ...key, created_at: now });
}

export async function clearAttempts(store: Store, username: string) {
  await store.attempts.deleteMany(keyOf(store, username));
}
