/** The small files the app keeps for this Windows user: its log, its own id and the window's size. */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

const MAX_LOG = 2 * 1024 * 1024;

export class Files {
  readonly log: string;
  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true });
    this.log = join(folder, "toolledger.log");
    // One older log is kept, so that they never fill the disk.
    if (existsSync(this.log) && statSync(this.log).size > MAX_LOG) renameSync(this.log, join(folder, "toolledger.old.log"));
  }

  write(text: string) {
    try {
      appendFileSync(this.log, text);
    } catch {
      // A full disk must not stop the shop from working.
    }
  }
  note(message: string) {
    this.write(`${new Date().toISOString()} APP ${message}\n`);
  }

  /** Tells this PC apart from the others, for sign-in limits and backups. */
  clientId(): string {
    const file = join(this.folder, "client-id");
    const saved = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
    if (/^[0-9a-f-]{36}$/.test(saved)) return saved;
    const id = randomUUID();
    writeFileSync(file, id);
    return id;
  }

  readWindow(): { width: number; height: number; maximized: boolean } {
    try {
      const { width, height, maximized } = JSON.parse(readFileSync(join(this.folder, "window.json"), "utf8")) as Record<string, unknown>;
      if (typeof width === "number" && typeof height === "number") return { width, height, maximized: maximized === true };
    } catch {
      // The first start, or a damaged file: use the usual size.
    }
    return { width: 1280, height: 800, maximized: true };
  }
  saveWindow(size: { width: number; height: number; maximized: boolean }) {
    try {
      writeFileSync(join(this.folder, "window.json"), JSON.stringify(size));
    } catch {
      // Only the size is lost.
    }
  }
}
