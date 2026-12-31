import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { parseEnv } from "node:util";

export interface Config {
  mongoUri: string;
  mongoDb: string;
  /** Names this installation. Sign-in limits and backups use it to tell PCs apart, as every request comes from 127.0.0.1. */
  clientId: string;
  /** The name this PC has in Windows, to show where backups are made. */
  pcName: string;
  /** The built frontend. Left out in development, where Vite serves it. */
  staticDir: string | null;
  /** The hour of the nightly backup, 0 to 23 in shop time. */
  backupHour: number;
  /** Printed on invoices until the owner saves the shop details in Settings. */
  shopName: string;
  shopAddress: string;
  shopPhone: string;
}

export const DEV_DB = "toolledger_dev";
export const DEV_PORT = 5000;

export function readConfig(env: Record<string, string | undefined>): Config {
  const read = (name: string) => (env[name] ?? "").trim();
  const mongoUri = read("MONGODB_URI");
  if (!mongoUri) throw new Error("MONGODB_URI is not set. See .env.example.");
  const backupHour = read("BACKUP_HOUR") === "" ? 22 : Number(read("BACKUP_HOUR"));
  if (!Number.isInteger(backupHour) || backupHour < 0 || backupHour > 23) throw new Error("BACKUP_HOUR must be a whole number from 0 to 23.");
  return {
    mongoUri,
    mongoDb: read("MONGODB_DB") || DEV_DB,
    clientId: read("CLIENT_ID") || hostname().slice(0, 64),
    pcName: hostname().slice(0, 64),
    staticDir: read("STATIC_DIR") || null,
    backupHour,
    shopName: read("SHOP_NAME"),
    shopAddress: read("SHOP_ADDRESS"),
    shopPhone: read("SHOP_PHONE"),
  };
}

/** The environment, on top of an .env file when there is one. */
export function readEnv(file: string): Record<string, string | undefined> {
  return { ...(existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {}), ...process.env };
}

/** Mock data and accounts with known passwords are only for databases that cannot be the shop's. */
export const isDevDatabase = (config: Config) => /_(dev|test)$/.test(config.mongoDb);
