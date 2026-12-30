// Creates .env from .env.example with a random SECRET_KEY. An existing .env is left alone.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (!existsSync(".env")) {
  const text = readFileSync(".env.example", "utf8").replace(/^SECRET_KEY=.*$/m, `SECRET_KEY=${randomBytes(32).toString("hex")}`);
  writeFileSync(".env", text);
  console.log("Created .env");
}
