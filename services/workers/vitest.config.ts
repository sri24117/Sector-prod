import { defineConfig } from "vitest/config";
import { testDbUrl } from "../../packages/db/src/test-db.js";
// Own database: these suites TRUNCATE, so they must never see the DATABASE_URL of a real one.
export default defineConfig({ test: { env: { DATABASE_URL: testDbUrl("sector_test_workers") }, globalSetup: ["./test/global-setup.ts"], fileParallelism: false } });
