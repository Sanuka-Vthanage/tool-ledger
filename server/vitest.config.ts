import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["tests/**/*.test.ts"], globalSetup: "tests/mongo.ts", testTimeout: 30_000, hookTimeout: 120_000, maxWorkers: 4 } });
