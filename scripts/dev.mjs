// Runs the API (restarts on save) and the frontend (hot reload) in one terminal. Ctrl+C stops them both.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(resolve("frontend/package.json"));
const { concurrently } = require("concurrently");

console.log("\n  ToolLedger: http://localhost:5173  (API on http://127.0.0.1:5000)\n");

const { result } = concurrently(
  [
    { name: "api", command: "pnpm dev", cwd: resolve("server"), prefixColor: "yellow" },
    { name: "web", command: "pnpm dev", cwd: resolve("frontend"), prefixColor: "cyan" },
  ],
  { prefix: "name", killOthersOn: ["failure", "success"] },
);
// Being stopped is the normal way out, so it is not reported as a failure.
result.catch((events) => {
  const crashed = Array.isArray(events) && events.some((e) => !e.killed && typeof e.exitCode === "number" && ![0, 1, 130].includes(e.exitCode) && e.exitCode < 0xc0000000);
  process.exitCode = crashed ? 1 : 0;
});
