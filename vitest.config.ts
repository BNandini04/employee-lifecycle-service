import { defineConfig } from "vitest/config";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

// Keep all automated API tests isolated from the development database.
const testRunId = randomUUID();
process.env.DATABASE_URL = `file:./test-${testRunId}.db`;
process.env.DOCUMENT_UPLOAD_DIR = join("uploads", `test-${testRunId}`);

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: "./tests/globalSetup.ts",
    fileParallelism: false,
  },
});
