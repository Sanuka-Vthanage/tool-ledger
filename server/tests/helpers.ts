import { randomBytes } from "node:crypto";

import type { FastifyInstance } from "fastify";
import { afterAll, beforeEach, expect, inject } from "vitest";

import { createApp } from "../src/app.js";
import { type Config, readConfig } from "../src/config.js";
import { newPublicId, Store } from "../src/db/store.js";
import type { Customer, Item, Rental, Role, User } from "../src/db/types.js";
import { cents } from "../src/money.js";
import { hashPassword } from "../src/services/passwords.js";
import { createRental } from "../src/services/rentals.js";
import { DAY, MINUTE } from "../src/time.js";

export const COOKIE = "toolledger_session";
export const PASSWORD = "a-test-password";
export const ago = (ms: number) => new Date(Date.now() - ms);
export const silent = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** A store on a new, empty database of the throwaway MongoDB. */
export function newStore(settings: Partial<Config> = {}): Store {
  const uri = inject("mongoUri");
  if (!uri.startsWith("mongodb://127.0.0.1")) throw new Error("Tests run only on the throwaway MongoDB.");
  const config = readConfig({ MONGODB_URI: uri, MONGODB_DB: `t${randomBytes(6).toString("hex")}_test`, CLIENT_ID: "pc-1" });
  return new Store({ ...config, pcName: "SHOP-1", ...settings }, silent);
}

/** The same shop, as another PC sees it. */
export const otherPc = (store: Store) => new Store({ ...store.config, clientId: "pc-2", pcName: "SHOP-2" }, silent);

let hash: string | undefined;

export async function addUser(store: Store, role: Role, username: string = role): Promise<User> {
  hash ??= await hashPassword(PASSWORD);
  const password_hash = hash;
  const full_name = role.replace("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  return store.write(async (tx) => tx.add("users", { username, username_key: username, full_name, password_hash, role, active: true, created_at: tx.now }));
}

export async function addItem(store: Store, fields: Partial<Item> & { sku: string }): Promise<Item> {
  return store.write(async (tx) =>
    tx.add("items", {
      public_id: newPublicId(), sku_key: fields.sku.toLowerCase(), name: fields.sku, description: null, sale_price: 0n, rent_daily_rate: 0n, rent_weekly_rate: null, rent_monthly_rate: null,
      deposit_amount: 0n, stock_on_hand: 10, low_stock_level: 5, can_sell: true, can_rent: true, active: true, created_at: tx.now, ...fields,
    }),
  );
}

export async function addCustomer(store: Store, fields: Partial<Customer>): Promise<Customer> {
  return store.write(async (tx) =>
    tx.add("customers", {
      public_id: newPublicId(), title: null, name: null, id_number: null, address: null, phone: null, whatsapp: null, company_name: null, company_address: null, site_address: null,
      notes: null, created_at: tx.now, ...fields,
    }),
  );
}

// ---- the API -------------------------------------------------------------------------------------------------------

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- answers are checked by the tests themselves

/** Talks to the API the way the frontend does, with its own cookies. */
export class Client {
  cookie = "";
  constructor(readonly app: FastifyInstance) {}

  async call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, headers: Record<string, string> = { "x-requested-with": "ToolLedger" }) {
    const response = await this.app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { host: "localhost", ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      cookies: this.cookie ? { [COOKIE]: this.cookie } : {},
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.cookies.find((cookie) => cookie.name === COOKIE);
    if (set) this.cookie = set.value;
    return response;
  }
  async read(path: string): Promise<Json> {
    const response = await this.call("GET", path);
    expect(response.statusCode, response.body).toBe(200);
    return response.json();
  }
  async send(path: string, body: unknown = {}, { status = 201, method = "POST" as "POST" | "PUT" | "DELETE" } = {}): Promise<Json> {
    const response = await this.call(method, path, body);
    expect(response.statusCode, response.body).toBe(status);
    return response.body ? response.json() : null;
  }
  async refused(path: string, body: unknown = {}, { status = 400, method = "POST" as "GET" | "POST" | "PUT" | "DELETE" } = {}): Promise<{ code: string; message: string; fields: Record<string, string> }> {
    const response = await this.call(method, path, method === "GET" ? undefined : body);
    expect(response.statusCode, response.body).toBe(status);
    return response.json().error;
  }
  async signIn(username: string, password = PASSWORD) {
    await this.call("POST", "/auth/logout", {});
    await this.send("/auth/login", { username, password }, { status: 200 });
    return this;
  }
}

export interface Shop {
  store: Store;
  app: FastifyInstance;
  client: () => Client;
  /** Signed in as the owner. */
  owner: Client;
  users: Record<Role, User>;
  customer: Customer;
  drill: Item;
  /** One drill, out for almost two days: Rs. 20 when returned now. */
  rental: Rental;
  line: number;
}

/** A small shop, new for every test: an account per role, a customer, five drills and one rental. */
export function useShop(settings: Partial<Config> = {}): Shop {
  const shop = {} as Shop;
  const open: Shop[] = [];
  beforeEach(async () => {
    const store = newStore(settings);
    const app = await createApp(store);
    const client = () => new Client(app);
    const users = {} as Shop["users"];
    for (const role of ["owner", "cashier", "rental_clerk", "storekeeper"] as const) users[role] = await addUser(store, role);
    const customer = await addCustomer(store, { name: "Test Customer", phone: "555-0100", id_number: "ID-100", notes: "VIP" });
    const drill = await addItem(store, {
      sku: "DRILL-1", name: "Test Drill", sale_price: cents(50), rent_daily_rate: cents(10), rent_weekly_rate: cents(55), deposit_amount: cents(20), stock_on_hand: 5,
    });
    const rental = await createRental(store, {
      customerId: customer._id, items: [{ itemId: drill._id, quantity: 1 }], rentedOutAt: ago(2 * DAY - 5 * MINUTE), dueAt: ago(-5 * DAY), by: users.owner._id,
    });
    const owner = await client().signIn("owner");
    Object.assign(shop, { store, app, client, users, customer, drill, rental, owner, line: rental.items[0]?.id });
    open.push({ ...shop });
  });
  afterAll(async () => {
    for (const { app, store } of open) {
      await app.close();
      await store.close();
    }
  });
  return shop;
}
