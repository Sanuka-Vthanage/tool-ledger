/** Backups to a folder. The files are real, in a throwaway folder on this PC. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "vitest";

import type { BackupFolder, BackupRun } from "../src/db/types.js";
import * as backups from "../src/services/backups.js";
import { dumpDatabase, readDump, restoreDatabase } from "../src/services/dump.js";
import { DAY, HOUR, MINUTE, shopDate } from "../src/time.js";
import { ago, newStore, otherPc, useShop } from "./helpers.js";

const shop = useShop();
let usb: string;
let inside: string;
beforeEach(() => {
  usb = mkdtempSync(join(tmpdir(), "toolledger-test-"));
  inside = join(usb, backups.FOLDER_NAME);
});
afterEach(async () => {
  await backups.finished(shop.store);
  rmSync(usb, { recursive: true, force: true });
});

const status = () => shop.owner.read("/backups");
const choose = async (path = usb) => {
  await shop.owner.send("/backups/folder", { path }, { status: 200 });
  await backups.finished(shop.store);
};
const nightly = async (now?: Date) => {
  if (now) shop.store.now = () => now;
  await backups.makeIfDue(shop.store);
  await backups.finished(shop.store);
};
const runNow = async () => {
  await shop.owner.send("/backups/run", {}, { status: 200 });
  await backups.finished(shop.store);
};
const runs = () => shop.store.col("backup_runs");
const at = (day: number, hour: number, minute = 0) => new Date(Date.UTC(2027, 0, day, hour, minute) - 5.5 * HOUR);
const run = (id: number, state: BackupRun["status"], when: Date, more: Partial<BackupRun> = {}): BackupRun => ({
  _id: id, trigger: "nightly", status: state, client: "pc-1", pc: "SHOP-1", folder: inside, file_name: `b${id}`, created_at: when, finished_at: when, size_bytes: null, error: null, removed_at: null, ...more,
});

describe("choosing a folder", () => {
  test("makes the first backup at once, in a folder of its own, and it can be restored", async () => {
    expect(await status()).toMatchObject({ folder: null, attention: null, recent: [] });
    await shop.owner.refused("/backups/run");
    await choose();
    expect(await status()).toMatchObject({ folder: { path: inside, missing: false }, in_progress: false, attention: null, last_success: { pc: "SHOP-1", status: "done" } });
    const [name, ...others] = readdirSync(inside);
    expect(others).toEqual([]);
    expect(name).toMatch(/^toolledger-\d{4}-\d\d-\d\d-\d{4}-1\.json\.gz$/);
    const copy = newStore();
    await restoreDatabase(copy, readFileSync(join(inside, name ?? "")));
    expect(await copy.col("rentals").find().toArray()).toEqual(await shop.store.col("rentals").find().toArray());
    expect(await copy.col("backup_folders").countDocuments()).toBe(0);
    await copy.close();
  });

  test("picking the same one again changes nothing", async () => {
    await choose();
    await choose(inside);
    expect(readdirSync(usb)).toEqual([backups.FOLDER_NAME]);
    expect(readdirSync(inside)).toHaveLength(1);
  });

  test("a place that cannot be used is refused", async () => {
    writeFileSync(join(usb, "file"), "x");
    for (const path of ["backups", join(usb, "none"), join(usb, "file")]) expect((await shop.owner.refused("/backups/folder", { path })).message).toBe("That folder could not be found.");
    expect((await shop.owner.refused("/backups/folder", {})).fields).toHaveProperty("path");
    writeFileSync(inside, "a file where the folder should go");
    expect((await shop.owner.refused("/backups/folder", { path: usb })).message).toContain("cannot save files there");
    expect((await status()).folder).toBeNull();
  });

  test("it can be turned off, and the files stay", async () => {
    await choose();
    expect((await shop.owner.send("/backups/folder/clear", {}, { status: 200 })).folder).toBeNull();
    await nightly(ago(-3 * DAY));
    expect(readdirSync(inside)).toHaveLength(1);
    const logs = await shop.store.col("audit_logs").find({ entity_type: "backup" }).toArray();
    expect(logs.map((row) => row.action)).toEqual(["choose_backup_folder", "clear_backup_folder"]);
  });
});

describe("a USB drive", () => {
  beforeEach(() => choose());

  test("that is away is waited for, without failures", async () => {
    renameSync(inside, join(usb, "away"));
    await nightly(ago(-2 * DAY));
    expect(await runs().countDocuments()).toBe(1);
    await shop.owner.signIn("owner");
    expect(await status()).toMatchObject({ folder: { missing: true }, attention: null });
    expect((await shop.owner.refused("/backups/run")).message).toContain("plug it in");
    renameSync(join(usb, "away"), inside);
    await nightly();
    expect(readdirSync(inside)).toHaveLength(2);
  });

  test("another one with the same letter is left alone", async () => {
    rmSync(inside, { recursive: true });
    writeFileSync(join(usb, "holiday.jpg"), "x");
    await nightly(ago(-2 * DAY));
    expect(readdirSync(usb)).toEqual(["holiday.jpg"]);
  });

  test("a week without a backup needs attention", async () => {
    expect((await backups.getStatus(shop.store, ago(-6 * DAY))).attention).toBeNull();
    expect((await backups.getStatus(shop.store, ago(-8 * DAY))).attention).toBe("old");
  });
});

test("one is due each night in shop time", () => {
  const folder = { chosen_at: at(1, 9) } as BackupFolder;
  const list: BackupRun[] = [];
  const due = (now: Date) => backups.isDue(folder, list, now, 22);
  expect(due(at(1, 9, 1)), "the first one does not wait for the night").toBe(true);
  list.push(run(1, "done", at(1, 9, 1)));
  expect([due(at(1, 21, 59)), due(at(1, 22)), due(at(3, 8))], "missed nights are caught up").toEqual([false, true, true]);
  list.push(run(2, "failed", at(3, 8)));
  expect([due(at(3, 8, 59)), due(at(3, 9))]).toEqual([false, true]);
  list.push(run(3, "running", at(3, 9)));
  expect(due(at(3, 9, 1))).toBe(false);
});

describe("making them", () => {
  beforeEach(() => choose());

  test("asking twice at once makes one", async () => {
    await Promise.all([shop.owner.call("POST", "/backups/run", {}), shop.owner.call("POST", "/backups/run", {})]);
    await backups.finished(shop.store);
    expect((await runs().find().toArray()).filter((row) => row.status === "running")).toEqual([]);
    const names = readdirSync(inside);
    expect(names.length).toBeLessThanOrEqual(3);
    for (const name of names) expect((await readDump(readFileSync(join(inside, name)))).get("rentals")).toHaveLength(1);
  });

  test("a failure is said, leaves no half file and removes nothing", async () => {
    await runs().insertOne(run(0, "done", ago(500 * DAY)));
    writeFileSync(join(inside, "b0"), "x");
    // A folder where the new file should go.
    const next = `toolledger-${shopDate(new Date())}`;
    const { ids } = (await shop.store.counters.findOne()) as { ids: Record<string, number> };
    const id = (ids.backup_runs ?? 0) + 1;
    const now = new Date();
    shop.store.now = () => now;
    const stamp = new Date(now.getTime() + 5.5 * HOUR).toISOString().slice(11, 16).replace(":", "");
    mkdirSync(join(inside, `${next}-${stamp}-${id}.json.gz`, "x"), { recursive: true });
    await runNow();
    const seen = await status();
    expect([seen.attention, seen.recent.find((row: { id: number }) => row.id === id).status]).toEqual(["failed", "failed"]);
    expect(readdirSync(inside).filter((name) => name.endsWith(".part"))).toEqual([]);
    expect(readdirSync(inside)).toContain("b0");
  });

  test("one that was cut off is marked and tidied up, but not one on another PC", async () => {
    await runs().insertMany([run(901, "running", ago(MINUTE)), run(902, "running", ago(MINUTE), { client: "pc-2" })]);
    writeFileSync(join(inside, "b901.part"), "half");
    await backups.clearInterrupted(shop.store, new Date());
    expect(await runs().findOne({ _id: 901 })).toMatchObject({ status: "failed", error: "The backup was interrupted." });
    expect((await runs().findOne({ _id: 902 }))?.status).toBe("running");
    expect(readdirSync(inside)).not.toContain("b901.part");
  });

  test("two PCs can save to one shared folder", async () => {
    const second = otherPc(shop.store);
    await backups.chooseFolder(second, usb, shop.users.owner._id);
    await backups.finished(second);
    expect(readdirSync(inside)).toHaveLength(2);
    expect(await status()).toMatchObject({ others: [{ pc: "SHOP-2", path: inside }], last_success: { pc: "SHOP-2" } });
    expect((await backups.getStatus(shop.store, ago(-8 * DAY))).others, "a PC that stopped making them").toEqual([]);
    await second.close();
  });

  test("old ones are thinned to one a month, and nothing else is touched", async () => {
    const newest = at(31, 22);
    await runs().deleteMany({});
    const old = Array.from({ length: 500 }, (_, n) => run(1000 + n, "done", new Date(newest.getTime() - (500 - n) * DAY)));
    await runs().insertMany([...old, run(3000, "done", ago(900 * DAY), { client: "pc-2" })]);
    for (const name of [...old.map((row) => row.file_name), "b3000", "holiday.jpg"]) writeFileSync(join(inside, name), "x");
    await shop.store.col("backup_folders").updateMany({}, { $set: { chosen_at: new Date(newest.getTime() - 500 * DAY) } });
    await shop.store.counters.updateOne({ _id: "main" }, { $set: { "ids.backup_runs": 5000 } });
    await nightly(newest);
    const left = await runs().find({ removed_at: null, client: "pc-1" }).sort({ created_at: -1 }).toArray();
    const days = left.map((row) => shopDate(row.created_at));
    // 30 nights from 2 to 31 January, then the first of January and of the eleven months before it.
    expect(days).toHaveLength(42);
    expect(days.slice(30).every((day) => day.endsWith("-01"))).toBe(true);
    const files = readdirSync(inside);
    for (const name of ["b3000", "holiday.jpg", ...left.map((row) => row.file_name)]) expect(files).toContain(name);
    // The first backup of this test is still there too: its record was deleted above.
    expect(files).toHaveLength(42 + 3);
  });
});

describe("restoring", () => {
  test("gives back the same shop, down to the next invoice number", async () => {
    await shop.owner.send("/sales", { items: [{ item_id: shop.drill.public_id, quantity: 1 }] });
    const file = await dumpDatabase(shop.store);
    const copy = newStore();
    await restoreDatabase(copy, file);
    for (const name of ["users", "customers", "items", "stock_movements", "sales", "rentals", "payments", "audit_logs"] as const)
      expect(await copy.col(name).find().sort({ _id: 1 }).toArray(), name).toEqual(await shop.store.col(name).find().sort({ _id: 1 }).toArray());
    expect(await copy.counters.findOne()).toEqual(await shop.store.counters.findOne());
    expect(await copy.sessions.countDocuments()).toBe(0);
    await expect(restoreDatabase(copy, file), "never over existing records").rejects.toThrow("already has records");
    await copy.close();
  });

  test("a damaged or unknown file changes nothing", async () => {
    const file = await dumpDatabase(shop.store);
    const copy = newStore();
    for (const bad of [file.subarray(0, file.length - 40), new TextEncoder().encode("hello")]) await expect(restoreDatabase(copy, bad)).rejects.toThrow("not a ToolLedger backup");
    expect(await copy.col("users").countDocuments()).toBe(0);
    await copy.close();
  });
});
