/** Runs the API (server/dist/server.mjs) as a background process that lives as long as the app. */
import { join } from "node:path";

import { utilityProcess, type UtilityProcess } from "electron";

import type { Files } from "./files.js";

export const PORT = 47600;
export const HOME = `http://127.0.0.1:${PORT}`;
const START_MS = 30_000;
const STOP_MS = 4_000;

export class Server {
  private child: UtilityProcess | null = null;
  private stopping = false;

  constructor(private readonly paths: { script: string; web: string; env: string }, private readonly files: Files, private readonly onCrash: () => void) {}

  /** Resolves once the API answers. Rejects with a message for the user. */
  start(): Promise<void> {
    const keep = ["SystemRoot", "SystemDrive", "windir", "TEMP", "TMP", "PATH", "HOME", "TMPDIR"].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []));
    const child = utilityProcess.fork(this.paths.script, [], {
      serviceName: "ToolLedger data",
      stdio: "pipe",
      cwd: join(this.paths.script, ".."),
      // Not the whole environment: a MONGODB_URI set on this PC must not send the shop's records elsewhere.
      env: { ...Object.fromEntries(keep), ENV_FILE: this.paths.env, API_PORT: String(PORT), STATIC_DIR: this.paths.web, CLIENT_ID: this.files.clientId() },
    });
    this.child = child;
    let last = "";
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (data: Buffer) => {
        last = (last + data.toString()).slice(-4000);
        this.files.write(data.toString());
      });

    return new Promise((resolve, reject) => {
      let ready = false;
      const timer = setTimeout(() => {
        reject(new Error("ToolLedger is taking too long to start."));
        child.kill();
      }, START_MS);
      child.on("message", (message) => {
        if (message !== "ready") return;
        ready = true;
        clearTimeout(timer);
        resolve();
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (this.child === child) this.child = null;
        if (this.stopping) return;
        this.files.note(`The data process stopped with code ${code}`);
        if (ready) this.onCrash();
        else reject(new Error(last.includes("EADDRINUSE") ? `Another program is using port ${PORT}, which ToolLedger needs. Restart this PC, then try again.` : "ToolLedger could not start."));
      });
    });
  }

  /** Allows a new start after stop(). */
  resume() {
    this.stopping = false;
  }

  async stop(): Promise<void> {
    const { child } = this;
    this.stopping = true;
    if (!child) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve();
      }, STOP_MS);
      child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
      child.postMessage("stop");
    });
  }
}
