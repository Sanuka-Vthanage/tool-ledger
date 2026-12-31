/** The API for the browser tests, on a new, empty, throwaway MongoDB. Started by frontend/playwright.config.ts. */
import { MongoMemoryReplSet } from "mongodb-memory-server";

import { createApp } from "../app.js";
import { readConfig } from "../config.js";
import { Store } from "../db/store.js";
import { createLogger } from "../log.js";

// Settings are fixed here on purpose: these tests must never reach the database in .env.
const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" }, binary: { version: "8.0.4" } });
const config = readConfig({
  MONGODB_URI: mongo.getUri(), MONGODB_DB: "e2e_test", SHOP_NAME: "Test Hardware", SHOP_ADDRESS: "12 Main Street, Colombo", SHOP_PHONE: "011 234 5678",
});
const store = new Store(config, createLogger((line) => console.log(line)));
await store.ready();
await (await createApp(store)).listen({ host: "127.0.0.1", port: 5001 });
