import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const COST = { N: 32768, r: 8, p: 1 };
const LENGTH = 64;

const derive = (password: string, salt: string, { N, r, p }: typeof COST) =>
  new Promise<Buffer>((done, fail) =>
    scrypt(password, salt, LENGTH, { N, r, p, maxmem: 256 * N * r }, (error, key) => (error ? fail(error) : done(key))),
  );

/** "scrypt:N:r:p$salt$hash", with the cost inside, so it can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${COST.N}:${COST.r}:${COST.p}$${salt}$${(await derive(password, salt, COST)).toString("hex")}`;
}

export async function passwordMatches(hash: string, password: string): Promise<boolean> {
  const [method = "", salt = "", expected = ""] = hash.split("$");
  const [, N, r, p] = method.split(":").map(Number);
  if (!N || !r || !p) return false;
  const wanted = Buffer.from(expected, "hex");
  const given = await derive(password, salt, { N, r, p });
  return wanted.length === given.length && timingSafeEqual(wanted, given);
}

/** Changes with the password, and does not give it away. */
export const passwordMark = (hash: string) => createHash("sha256").update(hash).digest("hex").slice(0, 16);
