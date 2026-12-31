/** Starts the API on this PC. Development runs it with an .env file; the desktop app passes everything in. */
import { readConfig, readEnv } from "./config.js";
import { DEV_PORT } from "./config.js";
import { Store } from "./db/store.js";
import { createLogger } from "./log.js";
import { createApp } from "./app.js";
import { finished, startWorker } from "./services/backups.js";

const env = readEnv(process.env.ENV_FILE ?? "../.env");
const log = createLogger((line) => console.log(line));
const store = new Store(readConfig(env), log);
const app = await createApp(store);
const port = Number(env.API_PORT ?? DEV_PORT);
// Only this PC can connect.
await app.listen({ host: "127.0.0.1", port });
log.info(`ToolLedger API on http://127.0.0.1:${port}, database ${store.config.mongoDb}`);
// Without internet this fails; each request tries again and says so.
store.ready().catch((error: unknown) => log.error(error, "The database could not be prepared"));
const stopWorker = env.BACKUP_WORKER === "0" ? () => undefined : startWorker(store);

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  stopWorker();
  await app.close();
  await finished(store);
  await store.close();
  process.exit(0);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void stop());
// The desktop app starts this as a child and tells it when to stop.
interface ParentPort {
  on(event: "message", listener: (event: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
}
const parent = (process as unknown as { parentPort?: ParentPort }).parentPort;
parent?.on("message", ({ data }) => data === "stop" && void stop());
parent?.postMessage("ready");
