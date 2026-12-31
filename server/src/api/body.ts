/** Reads JSON request bodies. Problems are collected per field, then raised together by done(). */
import type { Store } from "../db/store.js";
import { FieldErrors, type Fields } from "../errors.js";
import { type Cents, MAX_MONEY, parseMoney, ZERO } from "../money.js";
import { parseTime } from "../time.js";

export const PAYMENT_METHODS = ["cash", "card", "bank"] as const;
export const SALE_METHODS = [...PAYMENT_METHODS, "credit"] as const;
export const MAX_ID = 2 ** 31 - 1;
const MAX_INT = 1_000_000;
const MAX_ROWS = 200;

type Kind = "customers" | "items";
const LABEL: Record<Kind, string> = { customers: "Customer", items: "Item" };

/** A record named by its public id. `id` is its internal id, known after done(). */
export interface Ref {
  id: number;
}
interface Lookup {
  kind: Kind;
  field: string;
  publicId: string;
  ref: Ref;
}
export const isPublicId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9]{1,64}$/.test(value);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const unreadable = () => new FieldErrors({ body: "The request could not be read." });

export class Body {
  private constructor(
    private readonly data: Record<string, unknown>,
    private readonly prefix: string,
    private readonly errors: Fields,
    private readonly lookups: Lookup[],
  ) {}

  static of(data: unknown): Body {
    if (!isObject(data)) throw unreadable();
    return new Body(data, "", {}, []);
  }

  fail(field: string, message: string) {
    this.errors[this.prefix + field] ??= message;
  }

  /** Raises what is wrong, if anything, after looking up the records that were named. All of them in one go. */
  async done(store: Store) {
    const kinds = [...new Set(this.lookups.map((lookup) => lookup.kind))];
    await Promise.all(
      kinds.map(async (kind) => {
        const wanted = this.lookups.filter((lookup) => lookup.kind === kind);
        const rows = await store.db
          .collection<{ _id: number; public_id: string }>(kind)
          .find({ public_id: { $in: wanted.map((lookup) => lookup.publicId) } }, { projection: { public_id: 1 } })
          .toArray();
        const ids = new Map(rows.map((row) => [row.public_id, row._id]));
        for (const { field, publicId, ref } of wanted) {
          const id = ids.get(publicId);
          if (id === undefined) this.errors[field] ??= `${LABEL[kind]} not found.`;
          else ref.id = id;
        }
      }),
    );
    this.check();
  }

  /** Raises what is wrong, for bodies that name no records. */
  check() {
    if (Object.keys(this.errors).length > 0) throw new FieldErrors(this.errors);
  }

  private read(field: string): unknown {
    // Own fields only, so that a field called "constructor" is simply missing.
    const value = Object.hasOwn(this.data, field) ? this.data[field] : null;
    return value === "" || value === undefined ? null : value;
  }

  text(field: string, { max, required = false }: { max?: number; required?: boolean } = {}): string | null {
    const value = this.read(field);
    if (value !== null && typeof value !== "string") {
      this.fail(field, "This must be text.");
      return null;
    }
    const text = (value ?? "").trim();
    if (text.includes("\0")) {
      this.fail(field, "This contains a character that cannot be saved.");
      return null;
    }
    if (!text) {
      if (required) this.fail(field, "This is required.");
      return null;
    }
    if (max && text.length > max) this.fail(field, `Use at most ${max} characters.`);
    return text;
  }

  person = (field: string) => this.text(field, { max: 120 });
  reference = (field = "reference") => this.text(field, { max: 100 });

  secret(field: string): string {
    const value = this.read(field);
    return typeof value === "string" ? value : "";
  }

  flag(field: string, fallback = false): boolean {
    const value = Object.hasOwn(this.data, field) ? this.data[field] : fallback;
    if (typeof value === "boolean") return value;
    this.fail(field, "This must be true or false.");
    return fallback;
  }

  integer(field: string, { min }: { min?: number } = {}): number | null {
    const value = this.read(field);
    if (value === null) return null;
    const number = typeof value === "number" ? value : typeof value === "string" && /^\s*[+-]?\d+\s*$/.test(value) ? Number(value) : NaN;
    if (!Number.isInteger(number)) {
      this.fail(field, "Enter a whole number.");
      return null;
    }
    if (min !== undefined && number < min) this.fail(field, `Enter ${min} or more.`);
    else if (Math.abs(number) > (field.endsWith("_id") ? MAX_ID : MAX_INT)) this.fail(field, "That number is too large.");
    return number;
  }

  /** The 0 is only seen together with an error, which done() raises. */
  requiredInteger(field: string, limits: { min?: number } = {}): number {
    if (this.read(field) === null) this.fail(field, "This is required.");
    return this.integer(field, limits) ?? 0;
  }

  /** Null when it was left out. Use `ref.id` only after done(). */
  record(field: string, kind: Kind, { required = true } = {}): Ref | null {
    const value = this.read(field);
    if (value === null) {
      if (required) this.fail(field, "This is required.");
      return null;
    }
    const ref = { id: 0 };
    if (isPublicId(value)) this.lookups.push({ kind, field: this.prefix + field, publicId: value, ref });
    else this.fail(field, `${LABEL[kind]} not found.`);
    return ref;
  }

  money(field: string, { required = false, positive = false } = {}): Cents | null {
    const value = this.read(field);
    if (value === null) {
      if (required) this.fail(field, "Enter an amount.");
      return null;
    }
    const wrong = (message: string) => {
      this.fail(field, message);
      return null;
    };
    // A number with decimals may already have lost some of them, so only text can have them.
    const amount = typeof value === "string" ? parseMoney(value) : Number.isSafeInteger(value) ? BigInt(value as number) * 100n : null;
    if (amount === null) return wrong("Enter an amount, for example 1500.00.");
    if (amount === "precision") return wrong("Use at most two decimal places.");
    if (amount < ZERO || (positive && amount === ZERO)) return wrong(positive ? "Enter an amount above zero." : "The amount cannot be negative.");
    if (amount > MAX_MONEY) return wrong("That amount is too large.");
    return amount;
  }

  /** An ISO 8601 time. Without an offset it is taken as shop time. */
  when(field: string): Date | null {
    const value = this.read(field);
    if (value === null) return null;
    const at = typeof value === "string" ? parseTime(value) : null;
    if (!at) this.fail(field, "Enter a valid date and time.");
    return at;
  }

  choice<T extends string>(field: string, options: readonly T[], fallback: T): T {
    const value = this.read(field);
    if (value === null) return fallback;
    if (options.includes(value as T)) return value as T;
    this.fail(field, `Choose one of: ${options.join(", ")}.`);
    return fallback;
  }

  /** A list of objects, each read with its own Body whose errors land on `field.index.name`. */
  rows(field: string, { required = false } = {}): Body[] {
    const value = this.read(field) ?? [];
    if (!Array.isArray(value) || !value.every(isObject)) {
      this.fail(field, "This must be a list.");
      return [];
    }
    if (required && value.length === 0) this.fail(field, "Add at least one item.");
    if (value.length > MAX_ROWS) {
      this.fail(field, `Use at most ${MAX_ROWS} lines.`);
      return [];
    }
    return value.map((row, index) => new Body(row, `${this.prefix}${field}.${index}.`, this.errors, this.lookups));
  }
}

/** The page asked for in the address, kept within limits. */
export function readPage(query: Record<string, string | undefined>) {
  const read = (name: string, fallback: number, most: number) => {
    const text = query[name] ?? "";
    return Math.min(most, Math.max(1, /^-?\d+$/.test(text) ? Number(text) : fallback));
  };
  return { page: read("page", 1, MAX_INT), size: read("page_size", 25, 100) };
}
