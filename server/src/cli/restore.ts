/** `make restore FILE=toolledger-….json.gz`: puts a backup into the database in .env, which must be empty. */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { RuleError } from "../errors.js";
import { restoreDatabase } from "../services/dump.js";
import { command } from "./open.js";

await command(async (store) => {
  const path = process.argv[2];
  if (!path) throw new RuleError("Name the backup file: make restore FILE=path/to/toolledger-....json.gz");
  const file = await readFile(resolve("..", path)).catch(() => {
    throw new RuleError(`Could not read ${path}.`);
  });
  const counts = await restoreDatabase(store, file);
  console.log(`Restored into "${store.config.mongoDb}":`, Object.entries(counts).map(([name, count]) => `${count} ${name}`).join(", "));
});
