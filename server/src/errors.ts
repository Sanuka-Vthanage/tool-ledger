export type Fields = Record<string, string>;

/** A business rule said no. The message is meant for people; `fields` puts parts of it beside form fields. */
export class RuleError extends Error {
  constructor(message: string, readonly fields: Fields = {}) {
    super(message);
  }
}
/** Problems with what was typed, by field name (or `items.0.quantity`). */
export class FieldErrors extends RuleError {
  constructor(fields: Fields) {
    super(Object.values(fields)[0] ?? "That is not valid.", fields);
  }
}
export class Forbidden extends Error {}

/** An answer with a status and code of its own. */
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly headers: Record<string, string> = {}) {
    super(message);
  }
}
export const notFound = () => new HttpError(404, "not_found", "That record was not found.");
