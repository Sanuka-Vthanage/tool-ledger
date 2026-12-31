/** Bundles the server and its packages into one file for the desktop app. */
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  legalComments: "linked",
  // Some packages are CommonJS and call require() or read __dirname; the MongoDB driver looks for optional ones.
  external: ["@mongodb-js/zstd", "kerberos", "snappy", "gcp-metadata", "socks", "aws4", "mongodb-client-encryption", "@aws-sdk/credential-providers"],
  banner: {
    js: 'import { createRequire as __req } from "node:module"; import { dirname as __dir } from "node:path"; import { fileURLToPath as __url } from "node:url"; const require = __req(import.meta.url), __filename = __url(import.meta.url), __dirname = __dir(__filename);',
  },
});
