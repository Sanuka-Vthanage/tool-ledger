import { randomInt } from "node:crypto";

import {
  type AnyClientBulkWriteModel, type ClientSession, type Collection, type Db, type Document, type Filter, MongoClient, type OptionalUnlessRequiredId,
} from "mongodb";

import type { Config } from "../config.js";
import { HttpError, RuleError } from "../errors.js";
import { MAX_MONEY } from "../money.js";
import { shopYear } from "../time.js";
import type { Counters, LoginAttempt, RecordName, Records, UserSession } from "./types.js";

/** Raise this when the layout of stored data changes in a way older apps would get wrong. */
export const DATA_VERSION = 2;
const MAIN = "main";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** A random id for page addresses and the API. It cannot be guessed and does not show how many records there are. */
export const newPublicId = () => Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

const outdated = () => new HttpError(409, "app_outdated", "This version of ToolLedger is too old for the shop's data. Install the new version.");

export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(error: unknown, message: string): void;
}

/** The database, the settings and the clock: everything a service needs. */
export class Store {
  readonly client: MongoClient;
  readonly db: Db;
  /** Replaced by tests and by the mock data, which write the past. */
  now: () => Date = () => new Date();
  private prepared: Promise<void> | null = null;

  constructor(readonly config: Config, readonly log: Logger) {
    this.client = new MongoClient(config.mongoUri, {
      appName: "ToolLedger",
      // Cents are stored as Int64 and read back as bigint.
      useBigInt64: true,
      retryWrites: true,
      writeConcern: { w: "majority" },
      // Shorter than the 30 seconds the frontend waits, so that it gets a real answer.
      serverSelectionTimeoutMS: 10_000,
      connectTimeoutMS: 10_000,
      socketTimeoutMS: 45_000,
      maxPoolSize: 10,
      // Opening a connection takes several trips to the database, so enough for a dashboard are kept ready.
      minPoolSize: 8,
    });
    this.db = this.client.db(config.mongoDb);
  }

  col<K extends RecordName>(name: K): Collection<Records[K]> {
    return this.db.collection<Records[K]>(name);
  }
  get sessions(): Collection<UserSession> {
    return this.db.collection<UserSession>("user_sessions");
  }
  get attempts(): Collection<LoginAttempt> {
    return this.db.collection<LoginAttempt>("login_attempts");
  }
  get counters(): Collection<Counters> {
    return this.db.collection<Counters>("counters");
  }

  /** Documents by id, as a map. */
  async byId<K extends RecordName>(name: K, ids: Iterable<number | null | undefined>): Promise<Map<number, Records[K]>> {
    const wanted = [...new Set(ids)].filter((id): id is number => id != null);
    if (wanted.length === 0) return new Map();
    const rows = await this.col(name).find({ _id: { $in: wanted } } as Filter<Records[K]>).toArray();
    return new Map(rows.map((row) => [row._id, row as Records[K]]));
  }

  /** Makes sure of the indexes and counters, once. A failure (no internet yet) is tried again on the next call. */
  ready(): Promise<void> {
    this.prepared ??= this.prepare().catch((error: unknown) => {
      this.prepared = null;
      throw error;
    });
    return this.prepared;
  }

  private async prepare() {
    const counters = await this.counters.findOneAndUpdate(
      { _id: MAIN },
      { $setOnInsert: { revision: 0, ids: {}, invoices: {} }, $max: { data_version: DATA_VERSION } },
      { upsert: true, returnDocument: "after" },
    );
    if (counters && counters.data_version > DATA_VERSION) throw outdated();
    const unique = { unique: true };
    await Promise.all([
      this.col("users").createIndexes([{ key: { username_key: 1 }, ...unique }]),
      this.sessions.createIndexes([
        { key: { token_hash: 1 }, ...unique },
        { key: { user_id: 1 } },
        { key: { created_at: 1 }, expireAfterSeconds: 24 * 3600 },
      ]),
      this.attempts.createIndexes([{ key: { client: 1, created_at: -1 } }, { key: { created_at: 1 }, expireAfterSeconds: 3600 }]),
      this.col("customers").createIndexes([{ key: { public_id: 1 }, ...unique }]),
      this.col("items").createIndexes([{ key: { public_id: 1 }, ...unique }, { key: { sku_key: 1 }, ...unique }]),
      this.col("stock_movements").createIndexes([{ key: { item_id: 1, _id: -1 } }]),
      this.col("sales").createIndexes([
        { key: { public_id: 1 }, ...unique },
        { key: { invoice_no: 1 }, ...unique },
        { key: { created_at: -1, _id: -1 } },
        { key: { customer_id: 1 } },
        { key: { balance: 1 } },
      ]),
      this.col("rentals").createIndexes([
        { key: { public_id: 1 }, ...unique },
        { key: { invoice_no: 1 }, ...unique },
        { key: { created_at: -1, _id: -1 } },
        { key: { rented_out_at: 1 } },
        { key: { customer_id: 1 } },
        { key: { status: 1 } },
        { key: { items_out: 1 } },
        { key: { balance: 1 } },
        { key: { "returns.id": 1 } },
        { key: { "returns.created_at": -1 } },
        { key: { "sale_lines.id": 1 } },
        { key: { "sale_lines.created_at": 1 } },
      ]),
      this.col("payments").createIndexes([
        { key: { rental_id: 1 } },
        { key: { sale_id: 1 } },
        { key: { group_id: 1 } },
        { key: { paid_at: 1 } },
        { key: { created_at: -1 } },
      ]),
      this.col("backup_runs").createIndexes([{ key: { status: 1, _id: -1 } }]),
    ]);
  }

  /**
   * One change to the shop's data: all of it is saved, or none. Changes happen one at a time, also across PCs, because
   * each starts by writing to the same `counters` document. So whatever `work` reads stays true until it is saved, and
   * no invoice number is skipped or given out twice. `work` runs again from the start when another change got in first: it must only
   * touch the Tx.
   */
  async write<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    await this.ready();
    return this.client.withSession((session) =>
      session.withTransaction(
        async () => {
          const counters = await this.counters.findOneAndUpdate({ _id: MAIN }, { $inc: { revision: 1 } }, { session, returnDocument: "after" });
          if (!counters) throw new Error("The counters document is missing.");
          if (counters.data_version > DATA_VERSION) throw outdated();
          const tx = new Tx(this, session, counters);
          const result = await work(tx);
          await tx.flush();
          return result;
        },
        { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, timeoutMS: 25_000 },
      ),
    );
  }

  close() {
    return this.client.close();
  }
}

type New<K extends RecordName> = Omit<Records[K], "_id">;

/** The documents one change has read and written. Writes are kept here and sent together at the end, in one round trip. */
export class Tx {
  readonly now: Date;
  private readonly seen = new Map<string, Document>();
  private readonly changed = new Map<string, { name: RecordName; doc: Document; isNew: boolean }>();
  private readonly extra: AnyClientBulkWriteModel<Document>[] = [];

  constructor(private readonly store: Store, private readonly session: ClientSession, private readonly counters: Counters) {
    this.now = store.now();
  }

  /** Documents as saved, or as already changed here. Filters see only what is saved. */
  async find<K extends RecordName>(name: K, filter: Filter<Records[K]>): Promise<Records[K][]> {
    const rows = await this.store.col(name).find(filter, { session: this.session }).sort({ _id: 1 }).toArray();
    return rows.map((row) => {
      const key = `${name}:${row._id}`;
      const known = this.seen.get(key);
      if (known) return known as Records[K];
      this.seen.set(key, row);
      return row as Records[K];
    });
  }

  async many<K extends RecordName>(name: K, ids: Iterable<number>): Promise<Map<number, Records[K]>> {
    const wanted = [...new Set(ids)];
    const missing = wanted.filter((id) => !this.seen.has(`${name}:${id}`));
    if (missing.length > 0) await this.find(name, { _id: { $in: missing } } as Filter<Records[K]>);
    return new Map(wanted.flatMap((id) => {
      const doc = this.seen.get(`${name}:${id}`);
      return doc ? [[id, doc as Records[K]] as const] : [];
    }));
  }

  async get<K extends RecordName>(name: K, id: number): Promise<Records[K] | null> {
    return (await this.many(name, [id])).get(id) ?? null;
  }

  /** How many saved documents match. */
  count<K extends RecordName>(name: K, filter: Filter<Records[K]>): Promise<number> {
    return this.store.col(name).countDocuments(filter, { session: this.session });
  }

  /** The next id for a kind of record, or for a line inside one. */
  nextId(kind: string): number {
    return (this.counters.ids[kind] = (this.counters.ids[kind] ?? 0) + 1);
  }

  nextInvoice(prefix: "S" | "R"): string {
    const key = `${prefix}-${shopYear(this.now)}`;
    const value = (this.counters.invoices[key] = (this.counters.invoices[key] ?? 0) + 1);
    return `${key}-${String(value).padStart(4, "0")}`;
  }

  add<K extends RecordName>(name: K, doc: New<K>, id = this.nextId(name)): Records[K] {
    const record = { _id: id, ...doc } as unknown as Records[K];
    this.seen.set(`${name}:${id}`, record);
    this.changed.set(`${name}:${id}`, { name, doc: record, isNew: true });
    return record;
  }

  /** Marks a document from this Tx as changed. */
  save<K extends RecordName>(name: K, doc: Records[K]) {
    const key = `${name}:${doc._id}`;
    if (!this.changed.has(key)) this.changed.set(key, { name, doc, isNew: false });
  }

  remove(name: RecordName | "user_sessions", filter: Document) {
    this.extra.push({ name: "deleteMany", namespace: `${this.store.config.mongoDb}.${name}`, filter });
  }

  async flush() {
    if (this.changed.size === 0 && this.extra.length === 0) return;
    const namespace = (name: string) => `${this.store.config.mongoDb}.${name}`;
    const models: AnyClientBulkWriteModel<Document>[] = [...this.extra];
    for (const { name, doc, isNew } of this.changed.values()) {
      checkAmounts(doc);
      models.push(
        isNew
          ? { name: "insertOne", namespace: namespace(name), document: doc as OptionalUnlessRequiredId<Document> }
          : { name: "replaceOne", namespace: namespace(name), filter: { _id: doc._id }, replacement: doc },
      );
    }
    const { ids, invoices } = this.counters;
    models.push({ name: "updateOne", namespace: namespace("counters"), filter: { _id: MAIN } as Document, update: { $set: { ids, invoices } } });
    await this.store.client.bulkWrite(models, { session: this.session });
  }
}

function checkAmounts(value: unknown) {
  if (typeof value === "bigint") {
    if (value > MAX_MONEY || value < -MAX_MONEY) throw new RuleError("A value is too large or not valid.");
  } else if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    for (const part of Object.values(value)) checkAmounts(part);
  }
}
