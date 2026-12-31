/** Setup, sign-in, sessions, sign-in limits and staff accounts. */
import { describe, expect, test } from "vitest";

import { createApp } from "../src/app.js";
import * as limits from "../src/services/login-limits.js";
import { HOUR, MINUTE } from "../src/time.js";
import { ago, Client, COOKIE, newStore, PASSWORD, useShop } from "./helpers.js";

const shop = useShop();
const WRONG = { username: "owner", password: "nope" };
const RIGHT = { username: "owner", password: PASSWORD };
const LOGIN = "/auth/login";
const actions = async () => (await shop.store.col("audit_logs").find().sort({ _id: 1 }).toArray()).map((row) => row.action);

test("the first visit creates the owner, once", async () => {
  const store = newStore();
  const app = await createApp(store);
  const [client, second] = [new Client(app), new Client(app)];
  expect(await client.read("/auth/status")).toEqual({ setup_needed: true });
  const { fields } = await client.refused("/auth/setup", { username: "a b", full_name: "", password: "short" });
  expect(Object.keys(fields).sort()).toEqual(["full_name", "password", "username"]);
  const body = { username: "boss", full_name: "The Boss", password: "long-enough" };
  // Two PCs at the same moment: only one of them may make an owner.
  const answers = await Promise.all([client.call("POST", "/auth/setup", body), second.call("POST", "/auth/setup", { ...body, username: "other" })]);
  expect(answers.map((answer) => answer.statusCode).sort()).toEqual([201, 409]);
  const made = answers.find((answer) => answer.statusCode === 201)?.json();
  expect(made.role).toBe("owner");
  expect(made).not.toHaveProperty("password_hash");
  expect(await client.read("/auth/status")).toEqual({ setup_needed: false });
  expect((await client.refused("/auth/setup", body, { status: 409 })).code).toBe("already_set_up");
  await app.close();
  await store.close();
});

test("a wrong password and signing out", async () => {
  const client = shop.client();
  for (const body of [WRONG, { username: "ghost", password: "x" }, {}]) expect((await client.refused(LOGIN, body)).code).toBe("bad_credentials");
  await client.signIn("owner");
  await client.send("/auth/logout", {}, { status: 204 });
  await client.refused("/me", {}, { status: 401, method: "GET" });
});

test("staff accounts can be managed", async () => {
  const { owner } = shop;
  const nim = await owner.send("/users", { username: "nim", full_name: "Nim", role: "cashier", password: "nim-secret" });
  expect((await owner.refused("/users", { username: "NIM", full_name: "N", role: "cashier", password: "nim-secret" })).fields).toHaveProperty("username");
  const staff = await shop.client().signIn("nim", "nim-secret");
  await owner.send(`/users/${nim.id}/password`, { password: "another-one" }, { status: 200 });
  await staff.refused("/me", {}, { status: 401, method: "GET" });
  await staff.signIn("nim", "another-one");
  const changed = await owner.send(`/users/${nim.id}`, { full_name: "Nim P", role: "rental_clerk", active: false }, { status: 200, method: "PUT" });
  expect(changed.active).toBe(false);
  await staff.refused("/me", {}, { status: 401, method: "GET" });
  await staff.refused(LOGIN, { username: "nim", password: "another-one" });
  expect(await actions()).toEqual(["create_user", "reset_password", "update_user"]);
});

test("the last active owner cannot be removed", async () => {
  const { owner, users } = shop;
  const path = `/users/${users.owner._id}`;
  for (const change of [{ role: "cashier", active: true }, { role: "owner", active: false }])
    expect((await owner.refused(path, { full_name: "Owner", ...change }, { method: "PUT" })).message).toContain("only active owner");
  await owner.send("/users", { username: "two", full_name: "Two", role: "owner", password: "second-owner" });
  await owner.send(path, { full_name: "Owner", role: "cashier", active: true }, { status: 200, method: "PUT" });
});

test("changing a password keeps this session and ends the others", async () => {
  const other = await shop.client().signIn("owner");
  expect((await shop.owner.refused("/auth/password", { current_password: "bad", new_password: "brand-new-one" })).fields).toHaveProperty("current_password");
  await shop.owner.send("/auth/password", { current_password: PASSWORD, new_password: "brand-new-one" }, { status: 200 });
  expect((await shop.owner.read("/me")).username).toBe("owner");
  await other.refused("/me", {}, { status: 401, method: "GET" });
});

test("anyone can change their own name and nothing else", async () => {
  const client = await shop.client().signIn("cashier");
  const after = await client.send("/me", { full_name: " Cass Till ", role: "owner", username: "boss" }, { status: 200, method: "PUT" });
  expect([after.full_name, after.role, after.username]).toEqual(["Cass Till", "cashier", "cashier"]);
  expect((await client.refused("/me", { full_name: "" }, { method: "PUT" })).fields).toHaveProperty("full_name");
});

describe("sessions", () => {
  test("a copied cookie stops working after sign-out, which is said once", async () => {
    const thief = shop.client();
    thief.cookie = shop.owner.cookie;
    expect((await thief.read("/me")).username).toBe("owner");
    await shop.owner.send("/auth/logout", {}, { status: 204 });
    expect((await thief.refused("/me", {}, { status: 401, method: "GET" })).code).toBe("session_expired");
    expect((await thief.refused("/me", {}, { status: 401, method: "GET" })).code).toBe("unauthenticated");
  });

  test.each([{ last_seen_at: 2 * HOUR + MINUTE }, { created_at: 12 * HOUR + MINUTE }])("they end when idle or too old: %o", async (change) => {
    const [[field, age]] = Object.entries(change) as [[string, number]];
    await shop.store.sessions.updateMany({}, { $set: { [field]: ago(age) } });
    expect((await shop.owner.refused("/me", {}, { status: 401, method: "GET" })).code).toBe("session_expired");
  });

  test("use keeps a session open, but the app's own refreshes do not", async () => {
    const minutesAgo = async () => Math.round((Date.now() - Number((await shop.store.sessions.findOne())?.last_seen_at)) / MINUTE);
    await shop.store.sessions.updateMany({}, { $set: { last_seen_at: ago(90 * MINUTE) } });
    expect((await shop.owner.call("GET", "/me", undefined, { "x-idle": "1" })).statusCode).toBe(200);
    expect(await minutesAgo()).toBe(90);
    await shop.owner.read("/me");
    expect(await minutesAgo()).toBe(0);
  });

  test("tokens are not stored as they are, and scripts cannot read the cookie", async () => {
    expect(JSON.stringify(await shop.store.sessions.find().toArray())).not.toContain(shop.owner.cookie);
    const cookie = (await shop.client().call("POST", LOGIN, RIGHT)).cookies.find(({ name }) => name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  });
});

describe("sign-in limits", () => {
  test("guessing is stopped for that account only, until the time is up", async () => {
    const client = shop.client();
    for (let n = 0; n < limits.PER_ACCOUNT; n++) await client.refused(LOGIN, WRONG);
    const blocked = await client.call("POST", LOGIN, RIGHT);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error).toEqual({ code: "too_many_attempts", message: "Too many attempts. Try again in 15 minutes.", fields: {} });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    await client.send(LOGIN, { username: "cashier", password: PASSWORD }, { status: 200 });
    await shop.store.attempts.updateMany({}, { $set: { created_at: ago(16 * MINUTE) } });
    await client.send(LOGIN, RIGHT, { status: 200 });
  });

  test("signing in clears earlier mistakes", async () => {
    const client = shop.client();
    for (let round = 0; round < 3; round++) {
      for (let n = 1; n < limits.PER_ACCOUNT; n++) await client.refused(LOGIN, WRONG);
      await client.send(LOGIN, RIGHT, { status: 200 });
    }
  });

  test("one PC cannot try many accounts", async () => {
    const client = shop.client();
    for (let n = 0; n < limits.PER_CLIENT; n++) await client.refused(LOGIN, { username: `user${n}`, password: "x" });
    await client.refused(LOGIN, RIGHT, { status: 429 });
  });

  test("the current password cannot be guessed either", async () => {
    const body = { current_password: "bad", new_password: "brand-new-one" };
    for (let n = 0; n < limits.PER_ACCOUNT; n++) await shop.owner.refused("/auth/password", body);
    await shop.owner.refused("/auth/password", body, { status: 429 });
  });
});
