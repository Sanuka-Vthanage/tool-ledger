import type { Logger } from "./db/store.js";

/** Lines that are safe to keep: a database address with a password in it never gets through. */
const tidy = (text: string) => text.replace(/(mongodb(?:\+srv)?:\/\/)[^\s"'@]*@/g, "$1***@");

export function createLogger(write: (line: string) => void): Logger {
  const line = (level: string, message: string) => write(tidy(`${new Date().toISOString()} ${level} ${message}`));
  return {
    info: (message) => line("INFO", message),
    warn: (message) => line("WARN", message),
    error: (error, message) => line("ERROR", `${message}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`),
  };
}
