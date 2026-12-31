/** A throwaway MongoDB on this PC for the tests. They never use the address in .env. */
import { MongoMemoryReplSet } from "mongodb-memory-server";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

export const startMongo = () => MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" }, binary: { version: "8.0.4" } });

export default async function setup(project: TestProject) {
  const mongo = await startMongo();
  project.provide("mongoUri", mongo.getUri());
  return async () => void (await mongo.stop());
}
