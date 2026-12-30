// Runs the backend (restarts on save), the backup worker and the frontend (hot reload) in one terminal. Ctrl+C stops them all.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(resolve("frontend/package.json"));
const { concurrently } = require("concurrently");
const python = resolve("backend", process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");

console.log("\n  ToolLedger: http://localhost:5173  (API on http://127.0.0.1:5000)\n");

const { result } = concurrently(
  [
    { name: "api", command: `"${python}" -m flask --app wsgi:app run --debug --port 5000`, cwd: resolve("backend"), prefixColor: "yellow" },
    // Makes backups once Google Drive is linked. Uses the pg_dump in the database container, so none is needed on this PC.
    { name: "backup", command: `"${python}" -m flask --app wsgi:app backup-worker`, cwd: resolve("backend"), prefixColor: "magenta", env: { PG_DUMP: "docker compose exec -T db pg_dump" } },
    { name: "web", command: "pnpm dev", cwd: resolve("frontend"), prefixColor: "cyan" },
  ],
  { prefix: "name", killOthersOn: ["failure", "success"] },
);
// Being stopped is the normal way out, so it is not reported as a failure.
result.catch((events) => {
  const crashed = Array.isArray(events) && events.some((e) => !e.killed && typeof e.exitCode === "number" && ![0, 1, 130].includes(e.exitCode) && e.exitCode < 0xc0000000);
  process.exitCode = crashed ? 1 : 0;
});
