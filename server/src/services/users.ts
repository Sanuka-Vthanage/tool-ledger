import type { Store, Tx } from "../db/store.js";
import { type Role, ROLES, type User } from "../db/types.js";
import { FieldErrors, HttpError, RuleError } from "../errors.js";
import { audit } from "./audit.js";
import { byName } from "./inventory.js";
import { hashPassword, passwordMatches } from "./passwords.js";

const MIN_PASSWORD = 8;
const MAX_PASSWORD = 128;

function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  return password.length > MAX_PASSWORD ? "Password is too long." : null;
}

function check(user: { username?: string; fullName: string; role: string | null; password?: string }) {
  const errors: Record<string, string> = {};
  if (user.username !== undefined) {
    if (!user.username) errors.username = "Enter a username.";
    else if (user.username.length > 80) errors.username = "Username is too long.";
    else if (/\s/.test(user.username)) errors.username = "Usernames cannot contain spaces.";
  }
  if (!user.fullName) errors.full_name = "Enter a full name.";
  else if (user.fullName.length > 120) errors.full_name = "Full name is too long.";
  if (!ROLES.includes(user.role as Role)) errors.role = "Choose a role.";
  const problem = user.password === undefined ? null : passwordProblem(user.password);
  if (problem) errors.password = problem;
  if (Object.keys(errors).length > 0) throw new FieldErrors(errors);
}

const record = (tx: Tx, action: string, user: User, by: number, reason: string, details?: string) =>
  audit(tx, { action, type: "user", id: user._id, reason, details, by });

async function load(tx: Tx, id: number): Promise<User> {
  const user = await tx.get("users", id);
  if (!user) throw new RuleError("user not found");
  return user;
}

export const setupNeeded = async (store: Store) => (await store.col("users").findOne({}, { projection: { _id: 1 } })) === null;
export const alreadySetUp = () => new HttpError(409, "already_set_up", "ToolLedger is already set up. Please sign in.");

let noOnesHash: Promise<string> | undefined;

/** The user with this username and password, or null. A wrong username takes as long as a wrong password. */
export async function authenticate(store: Store, username: string, password: string): Promise<User | null> {
  const user = await store.col("users").findOne({ username_key: username.toLowerCase() });
  noOnesHash ??= hashPassword("no one has this password");
  const matches = await passwordMatches(user?.password_hash ?? (await noOnesHash), password.slice(0, 1024));
  return user?.active && matches ? user : null;
}

export async function listUsers(store: Store): Promise<User[]> {
  const users = await store.col("users").find({ archived: null }).toArray();
  return users.sort((a, b) => Number(b.active) - Number(a.active) || byName.compare(a.full_name, b.full_name));
}

export interface NewUser {
  username: string;
  fullName: string;
  role: string | null;
  password: string;
  /** Left out only for the first owner, who can be made while there are no users. */
  by?: number;
}

export async function createUser(store: Store, input: NewUser): Promise<User> {
  check(input);
  const password_hash = await hashPassword(input.password);
  const key = input.username.toLowerCase();
  return store.write(async (tx) => {
    const users = await tx.find("users", {});
    if (input.by === undefined && users.length > 0) throw alreadySetUp();
    const taken = users.find((user) => user.username_key === key);
    if (taken) throw new FieldErrors({ username: `That username is already taken${taken.archived ? " by an archived account" : ""}.` });
    const user = tx.add("users", {
      username: input.username, username_key: key, full_name: input.fullName, password_hash, role: input.role as Role, active: true, created_at: tx.now,
    });
    record(tx, "create_user", user, input.by ?? user._id, "Account created", `username=${user.username}, role=${user.role}`);
    return user;
  });
}

const describe = (user: User) => `name=${user.full_name}, role=${user.role}, active=${user.active}`;

export async function updateUser(store: Store, id: number, input: { fullName: string; role: string | null; active: boolean; by: number }): Promise<User> {
  check(input);
  const role = input.role as Role;
  return store.write(async (tx) => {
    const user = await load(tx, id);
    if (user.archived) throw new RuleError("this account is archived");
    if (user.role === "owner" && user.active && (role !== "owner" || !input.active)) {
      const owners = await tx.find("users", { role: "owner", active: true });
      if (owners.length <= 1) throw new RuleError("This is the only active owner. Make someone else an owner first.");
    }
    const before = describe(user);
    Object.assign(user, { full_name: input.fullName, role, active: input.active });
    tx.save("users", user);
    if (!input.active) tx.remove("user_sessions", { user_id: id });
    record(tx, "update_user", user, input.by, "Account updated", `${before} -> ${describe(user)}`);
    return user;
  });
}

export async function renameSelf(store: Store, id: number, fullName: string): Promise<User> {
  return store.write(async (tx) => {
    const user = await load(tx, id);
    check({ fullName, role: user.role });
    record(tx, "rename_self", user, id, "Name changed by the user", `${user.full_name} -> ${fullName}`);
    user.full_name = fullName;
    tx.save("users", user);
    return user;
  });
}

/** A new password ends every session of the user. */
async function setPassword(store: Store, id: number, password: string, log: { action: string; reason: string; by: number }): Promise<User> {
  const hash = await hashPassword(password);
  return store.write(async (tx) => {
    const user = await load(tx, id);
    user.password_hash = hash;
    tx.save("users", user);
    tx.remove("user_sessions", { user_id: id });
    record(tx, log.action, user, log.by, log.reason);
    return user;
  });
}

export async function resetPassword(store: Store, id: number, password: string, by: number): Promise<User> {
  const problem = passwordProblem(password);
  if (problem) throw new FieldErrors({ password: problem });
  return setPassword(store, id, password, { action: "reset_password", reason: "Password reset", by });
}

export async function changeOwnPassword(store: Store, user: User, current: string, next: string): Promise<User> {
  if (!(await passwordMatches(user.password_hash, current.slice(0, 1024)))) throw new FieldErrors({ current_password: "That is not your current password." });
  const problem = passwordProblem(next);
  if (problem) throw new FieldErrors({ new_password: problem });
  return setPassword(store, user._id, next, { action: "change_password", reason: "Password changed by the user", by: user._id });
}
