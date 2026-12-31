/** What the commands share: the database from .env, and one clear line when something is wrong. */
import { isDevDatabase, readConfig, readEnv } from "../config.js";
import { Store } from "../db/store.js";
import { RuleError } from "../errors.js";
import { createLogger } from "../log.js";

export async function command(work: (store: Store) => Promise<void>, { devOnly = false } = {}) {
  const store = new Store(readConfig(readEnv(process.env.ENV_FILE ?? "../.env")), createLogger((line) => console.error(line)));
  try {
    // Known passwords and made-up records must never reach the shop's own database.
    if (devOnly && !isDevDatabase(store.config)) throw new RuleError(`This is only for a development database, one whose name ends in _dev. MONGODB_DB is "${store.config.mongoDb}".`);
    await work(store);
  } catch (error) {
    if (error instanceof RuleError) console.error(error.message);
    else store.log.error(error, "The command failed");
    process.exitCode = 1;
  } finally {
    await store.close();
  }
}
