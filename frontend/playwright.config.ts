import { resolve } from "node:path";

import { defineConfig, devices } from "@playwright/test";

// Run with `make e2e`. The API gets its own throwaway MongoDB. Ports differ from `make dev`, so both can run at once.
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5174", timezoneId: "America/New_York", trace: "retain-on-failure" },
  webServer: [
    // The first run downloads MongoDB, which can take a few minutes.
    { command: "pnpm e2e", cwd: resolve(import.meta.dirname, "../server"), url: "http://127.0.0.1:5001/api/v1/health", timeout: 300_000 },
    { command: "pnpm dev", url: "http://localhost:5174", env: { PORT: "5174", API_URL: "http://127.0.0.1:5001" }, stderr: "ignore" },
  ],
});
