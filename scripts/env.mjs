// Creates .env from .env.example. An existing .env is left alone.
import { copyFileSync, existsSync } from "node:fs";

if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  console.log("Created .env. Set MONGODB_URI in it.");
}
