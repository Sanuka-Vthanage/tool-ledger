import { resolve } from "node:path";

import { defineConfig, devices } from "@playwright/test";

const python = resolve(import.meta.dirname, "../backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

// Run with `make e2e`, which starts the test database. Ports differ from `make dev`, so both can run at once.
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5174", timezoneId: "America/New_York", trace: "retain-on-failure" },
  webServer: [
    { command: `"${python}" -m tests.e2e_server`, cwd: resolve(import.meta.dirname, "../backend"), url: "http://127.0.0.1:5001/api/v1/health", timeout: 60_000, stderr: "ignore" },
    { command: "pnpm dev", url: "http://localhost:5174", env: { PORT: "5174", API_URL: "http://127.0.0.1:5001" }, stderr: "ignore" },
  ],
});
