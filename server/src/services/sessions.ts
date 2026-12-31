/** Signed-in sessions, kept in the database so that signing out, a new password or time really ends them. */
import { createHash, randomBytes } from "node:crypto";

import type { Store } from "../db/store.js";
import type { User, UserSession } from "../db/types.js";
import { HOUR, MINUTE } from "../time.js";
import { passwordMark } from "./passwords.js";

/** Signed out after this long without use, and at the latest this long after signing in. */
export const IDLE = 2 * HOUR;
export const LONGEST = 12 * HOUR;
/** Saving the last use on every request would be wasteful. */
const TOUCH_EVERY = MINUTE;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Opens a session and returns its token for the cookie. */
export async function startSession(store: Store, user: User): Promise<string> {
  const now = store.now();
  const token = randomBytes(32).toString("base64url");
  await store.sessions.insertOne({ token_hash: hash(token), user_id: user._id, password_mark: passwordMark(user.password_hash), created_at: now, last_seen_at: now });
  return token;
}

/** The user this token signs in, or null. inUse = false does not count as using the app. */
export async function checkSession(store: Store, token: string, inUse: boolean): Promise<User | null> {
  // One round trip for the session and its user.
  const [row] = await store.sessions
    .aggregate<UserSession & { user: User[] }>([
      { $match: { token_hash: hash(token) } },
      { $lookup: { from: "users", localField: "user_id", foreignField: "_id", as: "user" } },
    ])
    .toArray();
  const user = row?.user[0];
  if (!row || !user?.active || row.password_mark !== passwordMark(user.password_hash)) return null;
  const now = store.now();
  const idle = now.getTime() - row.last_seen_at.getTime();
  if (idle >= IDLE || now.getTime() - row.created_at.getTime() >= LONGEST) return null;
  if (inUse && idle >= TOUCH_EVERY) await store.sessions.updateOne({ token_hash: row.token_hash }, { $set: { last_seen_at: now } });
  return user;
}

export async function endSession(store: Store, token: string | undefined) {
  if (token) await store.sessions.deleteOne({ token_hash: hash(token) });
}
