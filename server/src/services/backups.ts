/**
 * Copies of the shop's data in a folder on this PC: on its disk, on a USB drive, or in a folder that Google Drive or
 * another program copies to the cloud. Each PC has its own folder, or none, and makes its own backups.
 */
import { mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";

import type { Store, Tx } from "../db/store.js";
import type { BackupFolder, BackupRun } from "../db/types.js";
import { RuleError } from "../errors.js";
import { DAY, HOUR, MINUTE, shopHour, shopMonth, shopStamp } from "../time.js";
import { audit } from "./audit.js";
import { dumpDatabase } from "./dump.js";

/**
 * Made inside the folder that the owner picks, and never made again later. So a different USB drive that happens to get
 * the same letter is left alone: it does not have this folder.
 */
export const FOLDER_NAME = "ToolLedger Backups";
const RETRY_AFTER = HOUR;
/** Long enough for someone who plugs in a USB drive once a week. */
const OLD_AFTER = 7 * DAY;
/** A backup still running after this long was cut off, for example because the PC was switched off. */
const CUT_OFF_AFTER = HOUR;
const KEEP_NEWEST = 30;
const KEEP_MONTHS = 12;
const CHECK_EVERY = MINUTE;
const RECENT = 5;

const since = (now: Date, then: Date | null | undefined) => now.getTime() - (then?.getTime() ?? 0);
const note = (tx: Tx, action: string, reason: string, by: number, details?: string) => audit(tx, { action, type: "backup", id: null, reason, details, by });
const isFolder = (path: string) => stat(path).then((found) => found.isDirectory(), () => false);
const partOf = (run: BackupRun) => join(run.folder, `${run.file_name}.part`);

// ---- what the owner sees and does ------------------------------------------------------------------------------------

export async function getStatus(store: Store, now = store.now()) {
  const runs = store.col("backup_runs");
  const newest = { _id: -1 } as const;
  const { clientId: client } = store.config;
  const [folders, lastSuccess, latestHere, recent, active] = await Promise.all([
    store.col("backup_folders").find().sort({ _id: 1 }).toArray(),
    runs.find({ status: "done" }).sort(newest).limit(1).next(),
    runs.find({ client }).sort(newest).limit(1).next(),
    runs.find().sort(newest).limit(RECENT).toArray(),
    runs.distinct("client", { status: "done", created_at: { $gte: new Date(now.getTime() - OLD_AFTER) } }),
  ]);
  const folder = folders.find((row) => row.client === client) ?? null;
  const firstChosen = folders.length > 0 ? new Date(Math.min(...folders.map((row) => row.chosen_at.getTime()))) : null;
  const failed = folder !== null && latestHere?.status === "failed" && latestHere.created_at >= folder.chosen_at;
  const old = firstChosen !== null && since(now, lastSuccess && lastSuccess.created_at > firstChosen ? lastSuccess.created_at : firstChosen) > OLD_AFTER;
  return {
    hour: store.config.backupHour,
    folder,
    missing: folder !== null && !(await isFolder(folder.path)),
    // Not a PC that has been replaced or is never on.
    others: folders.filter((row) => row !== folder && active.includes(row.client)),
    inProgress: latestHere?.status === "running" && since(now, latestHere.created_at) <= CUT_OFF_AFTER,
    attention: failed ? ("failed" as const) : old ? ("old" as const) : null,
    lastSuccess,
    recent,
  };
}

/** Saves this PC's backups in a folder of their own inside `picked`, and makes the first one. */
export async function chooseFolder(store: Store, picked: string, by: number) {
  if (!isAbsolute(picked) || !(await isFolder(picked))) throw new RuleError("That folder could not be found.");
  const path = basename(picked) === FOLDER_NAME ? picked : join(picked, FOLDER_NAME);
  const probe = join(path, `.toolledger-${process.pid}.tmp`);
  try {
    await mkdir(path, { recursive: true });
    await saveFile(probe, Buffer.from("ToolLedger"));
  } catch (error) {
    store.log.error(error, "The backup folder was refused");
    throw new RuleError(`ToolLedger cannot save files there. ${explain(error)}`);
  } finally {
    await rm(probe, { force: true }).catch(() => undefined);
  }
  const { clientId: client, pcName: pc } = store.config;
  await store.write(async (tx) => {
    const [folder] = await tx.find("backup_folders", { client });
    if (folder?.path === path) return;
    const fields = { client, pc, path, chosen_at: tx.now };
    if (folder) tx.save("backup_folders", Object.assign(folder, fields));
    else tx.add("backup_folders", fields);
    note(tx, "choose_backup_folder", "Backup folder chosen", by, `${pc}: ${path}`);
  });
  await makeIfDue(store);
}

/** This PC makes no more backups. The files stay. */
export async function clearFolder(store: Store, by: number) {
  const { clientId: client, pcName: pc } = store.config;
  await store.write(async (tx) => {
    const [folder] = await tx.find("backup_folders", { client });
    if (!folder) return;
    tx.remove("backup_folders", { client });
    note(tx, "clear_backup_folder", "Backups turned off", by, `${pc}: ${folder.path}`);
  });
}

export async function runNow(store: Store, by: number) {
  const folder = await store.col("backup_folders").findOne({ client: store.config.clientId });
  if (!folder) throw new RuleError("Choose a folder first.");
  if (!(await isFolder(folder.path))) throw new RuleError(NOT_THERE);
  await start(store, "manual", by);
}

// ---- making them -----------------------------------------------------------------------------------------------------

const NOT_THERE = "The backup folder is not there. If it is on a USB drive, plug it in and try again.";

function explain(error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code ?? "";
  if (code === "ENOSPC" || code === "EDQUOT") return "The drive is full.";
  if (["EACCES", "EPERM", "EROFS"].includes(code)) return "Windows does not allow it. The drive may be locked against writing.";
  if (["ENOENT", "ENOTDIR", "ENODEV", "ENXIO"].includes(code)) return NOT_THERE;
  return "The copy could not be saved. The log on this PC says more.";
}

/** Returns once the file is really on the drive and reads back the same, so that a USB drive can be taken out. */
async function saveFile(path: string, content: Uint8Array) {
  const file = await open(path, "w");
  try {
    await file.writeFile(content);
    await file.sync();
  } finally {
    await file.close();
  }
  if (!(await readFile(path)).equals(content)) throw new Error("The file does not read back as it was written.");
}

/** The latest moment a nightly backup should have started. */
function lastSlot(now: Date, hour: number): Date {
  const slot = shopHour(now, hour);
  return slot <= now ? slot : new Date(slot.getTime() - DAY);
}

/** True from each night's hour until a backup succeeds, and right after a folder is chosen. `runs`: those of this PC. */
export function isDue(folder: BackupFolder, runs: BackupRun[], now: Date, hour: number): boolean {
  const here = runs.filter((run) => run.created_at >= folder.chosen_at).sort((a, b) => b._id - a._id);
  const done = here.find((run) => run.status === "done");
  if (done && done.created_at >= lastSlot(now, hour)) return false;
  const latest = here[0];
  if (latest?.status === "running") return false;
  return !(latest?.status === "failed" && since(now, latest.finished_at) < RETRY_AFTER);
}

/** Backups being made by this process, so that tests and a closing app can wait for them. */
const working = new WeakMap<Store, Promise<void>>();
export const finished = (store: Store) => working.get(store) ?? Promise.resolve();

/** Writes down that this PC starts a backup, and makes it without keeping the caller waiting. */
async function start(store: Store, trigger: BackupRun["trigger"], by?: number) {
  const { clientId: client, pcName: pc } = store.config;
  const run = await store.write(async (tx) => {
    const [folder] = await tx.find("backup_folders", { client });
    if (!folder || (await tx.find("backup_runs", { client, status: "running" })).length > 0) return null;
    const id = tx.nextId("backup_runs");
    if (by !== undefined) note(tx, "run_backup", "Backup asked for", by);
    return tx.add(
      "backup_runs",
      {
        // The number keeps names apart when two PCs save to one shared folder.
        trigger, status: "running", client, pc, folder: folder.path, file_name: `toolledger-${shopStamp(tx.now)}-${id}.json.gz`,
        created_at: tx.now, finished_at: null, size_bytes: null, error: null, removed_at: null,
      },
      id,
    );
  });
  if (run) working.set(store, make(store, run).catch((error: unknown) => store.log.error(error, "The backup could not be written down")));
}

async function make(store: Store, run: BackupRun) {
  const part = partOf(run);
  try {
    const content = await dumpDatabase(store);
    try {
      await saveFile(part, content);
      await rename(part, join(run.folder, run.file_name));
    } catch (error) {
      await rm(part, { force: true }).catch(() => undefined);
      throw error;
    }
    Object.assign(run, { status: "done", size_bytes: content.length });
    store.log.info(`Backup saved: ${run.file_name}`);
  } catch (error) {
    store.log.error(error, "Backup failed");
    const onDrive = typeof (error as NodeJS.ErrnoException).code === "string" && "syscall" in (error as object);
    Object.assign(run, { status: "failed", error: onDrive ? explain(error) : "The copy of the shop's data could not be made. The log on this PC says more." });
  }
  run.finished_at = store.now();
  await store.col("backup_runs").replaceOne({ _id: run._id }, run);
  if (run.status === "done") await removeOld(store, run);
}

/** Of the backups given, newest first, those not worth keeping: all but the newest and the first of each month. */
export function pickOld(runs: BackupRun[]): BackupRun[] {
  const firstOfMonth = new Map(runs.map((run) => [shopMonth(run.created_at), run._id]));
  const months = [...firstOfMonth.keys()].sort().reverse().slice(0, KEEP_MONTHS);
  const keep = new Set([...runs.slice(0, KEEP_NEWEST).map((run) => run._id), ...months.map((month) => firstOfMonth.get(month))]);
  return runs.filter((run) => !keep.has(run._id));
}

/** Only files that this PC saved in this folder and wrote down, so that nothing else is ever deleted. */
async function removeOld(store: Store, { client, folder }: BackupRun) {
  const runs = store.col("backup_runs");
  for (const run of pickOld(await runs.find({ status: "done", removed_at: null, client, folder }).sort({ created_at: -1, _id: -1 }).toArray())) {
    try {
      await rm(join(folder, run.file_name), { force: true });
    } catch (error) {
      store.log.error(error, "An old backup could not be deleted");
      return; // The next backup tries again.
    }
    await runs.updateOne({ _id: run._id }, { $set: { removed_at: store.now() } });
  }
}

/** Starts the nightly backup when it is time. While the folder is not there it waits, without counting that as a failure. */
export async function makeIfDue(store: Store) {
  const { clientId: client, backupHour } = store.config;
  const folder = await store.col("backup_folders").findOne({ client });
  if (!folder) return;
  const runs = await store.col("backup_runs").find({ client, created_at: { $gte: folder.chosen_at } }).toArray();
  if (isDue(folder, runs, store.now(), backupHour) && (await isFolder(folder.path))) await start(store, "nightly");
}

/** Marks backups of this PC that started before this time and never ended. */
export async function clearInterrupted(store: Store, before: Date) {
  const filter = { client: store.config.clientId, status: "running" as const, created_at: { $lt: before } };
  for (const run of await store.col("backup_runs").find(filter).toArray()) {
    await rm(partOf(run), { force: true }).catch(() => undefined);
    await store.col("backup_runs").updateOne({ _id: run._id, status: "running" }, { $set: { status: "failed", error: "The backup was interrupted.", finished_at: store.now() } });
  }
}

/** Looks for work every minute while the app is open. Returns a function that stops it. */
export function startWorker(store: Store): () => void {
  let stopped = false;
  let openedAt: Date | null = store.now();
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    try {
      await store.ready();
      // The first time, whatever began before the app was opened cannot still be running.
      await clearInterrupted(store, openedAt ?? new Date(store.now().getTime() - CUT_OFF_AFTER));
      openedAt = null;
      await makeIfDue(store);
    } catch (error) {
      // The internet may be away; the worker must outlive that.
      if (!stopped) store.log.warn(`Backup worker: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!stopped) timer = setTimeout(() => void loop(), CHECK_EVERY);
  };
  void loop();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
