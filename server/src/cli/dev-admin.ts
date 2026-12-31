import type { Store } from "../db/store.js";
import type { User } from "../db/types.js";
import { createUser, resetPassword, updateUser } from "../services/users.js";

export const ADMIN = { username: "admin", password: "admin@1234" }; // In a public repository, so only ever used on a development database.

/** Creates the owner account `admin`, or resets its password. Everything else stays as it is. */
export async function ensureAdmin(store: Store): Promise<User> {
  await store.ready();
  let user = await store.col("users").findOne({ username_key: ADMIN.username });
  if (user) {
    await updateUser(store, user._id, { fullName: user.full_name, role: "owner", active: true, by: user._id });
    user = await resetPassword(store, user._id, ADMIN.password, user._id);
  } else {
    const owner = await store.col("users").findOne({ role: "owner", active: true });
    user = await createUser(store, { ...ADMIN, fullName: "Admin", role: "owner", by: owner?._id });
  }
  // Earlier wrong passwords must not keep the new one blocked.
  await store.attempts.deleteMany({});
  return user;
}
