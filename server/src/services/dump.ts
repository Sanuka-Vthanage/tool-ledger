/** The backup file: gzipped lines of JSON. A header, then one line per document, then a line that proves it is whole. */
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";

import { BSON, type Document } from "mongodb";

import { DATA_VERSION, type Store } from "../db/store.js";
import { RECORD_NAMES } from "../db/types.js";
import { RuleError } from "../errors.js";

const { EJSON } = BSON;
const FORMAT = "toolledger-backup";
/**
 * Left out: `backup_folders`, which are places on one PC, and `user_sessions` and `login_attempts`, which must not come
 * back on a restore.
 */
const COLLECTIONS = [...RECORD_NAMES.filter((name) => name !== "backup_folders"), "counters"];

/** All of the shop's data as it was at one moment, even if someone is working. */
export async function dumpDatabase(store: Store): Promise<Buffer<ArrayBuffer>> {
  await store.ready();
  const lines = [JSON.stringify({ format: FORMAT, version: DATA_VERSION, created_at: store.now().toISOString() })];
  const counts: Record<string, number> = {};
  await store.client.withSession({ snapshot: true }, async (session) => {
    for (const name of COLLECTIONS) {
      // promoteValues off: every number keeps the exact type it is stored with.
      const rows = store.db.collection(name).find({}, { session, promoteValues: false, useBigInt64: false }).sort({ _id: 1 });
      counts[name] = 0;
      for await (const row of rows) {
        lines.push(`{"c":${JSON.stringify(name)},"d":${EJSON.stringify(row, { relaxed: false })}}`);
        counts[name]++;
      }
    }
  });
  lines.push(JSON.stringify({ end: true, counts }));
  return Buffer.from(await promisify(gzip)(lines.join("\n")));
}

/** Reads and checks a whole backup file. */
export async function readDump(file: Uint8Array): Promise<Map<string, Document[]>> {
  let lines: string[];
  try {
    lines = (await promisify(gunzip)(file)).toString("utf8").split("\n");
  } catch {
    throw new RuleError("This is not a ToolLedger backup, or it is damaged.");
  }
  const parse = (line: string | undefined) => JSON.parse(line ?? "null") as Record<string, unknown> | null;
  const header = parse(lines[0]);
  if (header?.format !== FORMAT) throw new RuleError("This is not a ToolLedger backup.");
  if (Number(header.version) > DATA_VERSION) throw new RuleError("This backup was made by a newer version of ToolLedger.");
  const end = lines.length > 1 ? parse(lines.at(-1)) : null;
  const rows = new Map<string, Document[]>(COLLECTIONS.map((name) => [name, []]));
  for (const line of lines.slice(1, -1)) {
    const { c, d } = EJSON.parse(line, { relaxed: false }) as { c: string; d: Document };
    const list = rows.get(c);
    if (!list) throw new RuleError(`The backup holds something unknown: ${c}.`);
    list.push(d);
  }
  // Older backups have no archive.
  const counts = end?.end === true ? (end.counts as Record<string, number>) : null;
  if (!counts || COLLECTIONS.some((name) => (counts[name] ?? 0) !== rows.get(name)?.length)) throw new RuleError("The backup is not whole.");
  return rows;
}

/** Puts a backup into an empty database. Never into one that has records. */
export async function restoreDatabase(store: Store, file: Uint8Array): Promise<Record<string, number>> {
  const rows = await readDump(file);
  await store.ready();
  for (const name of RECORD_NAMES)
    if (await store.col(name).findOne({}, { projection: { _id: 1 } })) throw new RuleError(`The database "${store.config.mongoDb}" already has records, so nothing was restored.`);
  const counts: Record<string, number> = {};
  for (const [name, docs] of rows) {
    // The counters go last: until then the database does not look finished.
    if (name === "counters") continue;
    if (docs.length > 0) await store.db.collection(name).insertMany(docs);
    counts[name] = docs.length;
  }
  for (const doc of rows.get("counters") ?? []) await store.db.collection("counters").replaceOne({ _id: doc._id }, doc, { upsert: true });
  return counts;
}
