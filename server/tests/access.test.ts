import { expect, test, vi } from "vitest";

import { API } from "../src/app.js";
import { routes } from "../src/api/routes.js";
import type { Role } from "../src/db/types.js";
import * as customers from "../src/services/customers.js";
import { useShop } from "./helpers.js";

const shop = useShop();

const ANYONE: Role[] = ["owner", "cashier", "rental_clerk", "storekeeper"];
const SELL: Role[] = ["owner", "cashier"];
const RENT: Role[] = ["owner", "rental_clerk"];
const FRONT: Role[] = ["owner", "cashier", "rental_clerk"];
const STOCK: Role[] = ["owner", "storekeeper"];
const OWNER: Role[] = ["owner"];

// Written out here, and not taken from the routes, so that a mistake there is noticed.
const ACCESS: Record<string, Role[]> = {
  "GET /customers": ANYONE,
  "POST /customers": FRONT,
  "GET /customers/1": FRONT,
  "GET /customers/1/people": FRONT,
  "PUT /customers/1": FRONT,
  "GET /dashboard": ANYONE,
  "GET /dashboard/overdue-count": ANYONE,
  "GET /items": ANYONE,
  "POST /items": STOCK,
  "GET /items/1": ANYONE,
  "PUT /items/1": STOCK,
  "POST /items/1/adjust": STOCK,
  "GET /items/1/movements": ANYONE,
  "GET /sales": SELL,
  "POST /sales": SELL,
  "GET /sales/1": SELL,
  "POST /sales/1/payments": SELL,
  "GET /rentals": RENT,
  "POST /rentals": RENT,
  "GET /rentals/1": RENT,
  "POST /rentals/1/activity": RENT,
  "POST /rentals/1/returns": RENT,
  "POST /rentals/1/payments": RENT,
  "POST /rentals/1/refund-credit": RENT,
  "POST /rentals/1/sale-lines": RENT,
  "POST /rentals/1/deposits": RENT,
  "POST /rentals/1/deposits/settle": RENT,
  "POST /deposits/1/apply": RENT,
  "POST /deposits/1/refund": RENT,
  "POST /returns/1/void": OWNER,
  "POST /payments/1/void": OWNER,
  "POST /sale-lines/1/void": OWNER,
  "GET /users": OWNER,
  "POST /users": OWNER,
  "PUT /users/1": OWNER,
  "POST /users/1/password": OWNER,
  "GET /archive": OWNER,
  "POST /archive/1/1": OWNER,
  "POST /archive/1/1/restore": OWNER,
  "DELETE /archive/1/1": OWNER,
  "GET /reports/1": OWNER,
  "GET /reports/1/csv": OWNER,
  "GET /me": ANYONE,
  "PUT /me": ANYONE,
  "GET /shop": ANYONE,
  "PUT /shop": OWNER,
  "GET /shop/branding": ANYONE,
  "PUT /shop/logo": OWNER,
  "PUT /shop/design": OWNER,
  "PUT /shop/design/active": OWNER,
  "POST /shop/design/remove": OWNER,
  "GET /backups": OWNER,
  "POST /backups/run": OWNER,
  "POST /backups/folder": OWNER,
  "POST /backups/folder/clear": OWNER,
  "POST /auth/password": ANYONE,
};
const PUBLIC = ["GET /health", "GET /auth/status", "POST /auth/setup", "POST /auth/login", "POST /auth/logout"];
const each = Object.entries(ACCESS).map(([key, allowed]) => {
  const [method, path] = key.split(" ") as ["GET" | "POST" | "PUT" | "DELETE", string];
  return { method, path, allowed };
});

test("the access table lists every endpoint", () => {
  const served = routes.map((route) => `${route.method} ${route.path.replace(/:\w+/g, "1")}`);
  expect(served.sort()).toEqual([...Object.keys(ACCESS), ...PUBLIC].sort());
});

test.each(ANYONE)("%s reaches only its endpoints", async (role) => {
  const client = await shop.client().signIn(role);
  for (const { method, path, allowed } of each) {
    const { statusCode } = await client.call(method, path, method === "GET" ? undefined : {});
    expect(statusCode !== 403, `${role} ${method} ${path} -> ${statusCode}`).toBe(allowed.includes(role));
    expect(statusCode < 500 && statusCode !== 401, `${role} ${method} ${path} -> ${statusCode}`).toBe(true);
  }
});

test("signed-out requests are refused", async () => {
  for (const { method, path } of each) expect((await shop.client().refused(path, {}, { status: 401, method })).code, path).toBe("unauthenticated");
});

test("changes without the app's header are refused", async () => {
  const response = await shop.owner.call("POST", "/customers", { name: "Forged" }, {});
  expect([response.statusCode, response.json().error.code]).toEqual([403, "bad_client"]);
  expect(await shop.owner.read("/customers")).toHaveLength(1);
});

test("requests under another name are refused", async () => {
  const response = await shop.app.inject({ url: `${API}/health`, headers: { host: "evil.example.com" } });
  expect(response.statusCode).toBe(403);
});

test("unknown addresses and records are not found, as JSON", async () => {
  for (const path of ["/nowhere", "/rentals/9999"]) expect((await shop.owner.refused(path, {}, { status: 404, method: "GET" })).code).toBe("not_found");
});

test("unexpected errors do not give away details", async () => {
  vi.spyOn(customers, "searchCustomers").mockRejectedValue(new Error("secret internals"));
  const response = await shop.owner.call("GET", "/customers");
  expect([response.statusCode, response.json().error.code]).toEqual([500, "server_error"]);
  expect(response.body).not.toContain("secret");
});

test("a body that is not JSON is refused politely", async () => {
  const response = await shop.app.inject({
    method: "POST", url: `${API}/auth/login`, headers: { host: "localhost", "x-requested-with": "ToolLedger", "content-type": "application/json" }, payload: "{oops",
  });
  expect([response.statusCode, response.json().error.message]).toEqual([400, "The request could not be read."]);
});
