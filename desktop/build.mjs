/** Builds the app: `node build.mjs` to run it from here, `node build.mjs --installer` for the Windows installer. */
import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

import { build } from "esbuild";

process.chdir(import.meta.dirname);
await build({ entryPoints: ["src/main.ts"], outfile: "dist/main.mjs", bundle: true, platform: "node", target: "node22", format: "esm", external: ["electron"] });
// A sandboxed page can load only CommonJS here.
await build({ entryPoints: ["src/preload.ts"], outfile: "dist/preload.cjs", bundle: true, platform: "node", format: "cjs", external: ["electron"] });

if (process.argv.includes("--installer")) {
  const file = resolve("..", process.env.APP_ENV ?? ".env.production");
  const fail = (message) => {
    console.error(`\n${message}\n`);
    process.exit(1);
  };
  if (!existsSync(file)) fail("There is no .env.production. Copy .env.example to .env.production and fill in the shop's own database. See README.md.");
  const env = parseEnv(readFileSync(file, "utf8"));
  if (!env.MONGODB_URI || !env.MONGODB_DB) fail("MONGODB_URI and MONGODB_DB must both be set in .env.production.");
  if (/_(dev|test)$/.test(env.MONGODB_DB) && !process.env.APP_ENV) fail(`MONGODB_DB is "${env.MONGODB_DB}", a development database. The installer needs the shop's own, such as toolledger.`);
  // Packed into the app, so anyone with the installer can read it: never put it anywhere public.
  copyFileSync(file, "dist/app.env");
  try {
    const { build: pack } = await import("electron-builder");
    await pack({ win: ["nsis"], x64: true, publish: "never" });
  } finally {
    rmSync("dist/app.env", { force: true });
  }
}
