/** `make admin` */
import { ADMIN, ensureAdmin } from "./dev-admin.js";
import { command } from "./open.js";

await command(
  async (store) => {
    await ensureAdmin(store);
    console.log(`Sign in with username: ${ADMIN.username}  password: ${ADMIN.password}`);
  },
  { devOnly: true },
);
