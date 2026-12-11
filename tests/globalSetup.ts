import { execFileSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { getEnginesPath } from "@prisma/engines";

export function setup() {
  const engineName = readdirSync(getEnginesPath()).find((name) => name.startsWith("schema-engine-"));
  if (!engineName) {
    throw new Error("Prisma schema engine was not found in the installed Prisma package");
  }

  const env = {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL,
    PRISMA_SCHEMA_ENGINE_BINARY: join(getEnginesPath(), engineName),
    RUST_LOG: "info",
  };
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
  });

  const databaseUrlPath = env.DATABASE_URL?.replace(/^file:/, "");
  const databasePath = databaseUrlPath
    ? databaseUrlPath.startsWith("./")
      ? resolve(process.cwd(), "prisma", databaseUrlPath.slice(2))
      : databaseUrlPath
    : undefined;
  return () => {
    if (databasePath) {
      for (const suffix of ["", "-journal", "-wal", "-shm"]) {
        rmSync(`${databasePath}${suffix}`, { force: true });
      }
    }
    const uploadPath = process.env.DOCUMENT_UPLOAD_DIR;
    if (uploadPath) rmSync(resolve(process.cwd(), uploadPath), { recursive: true, force: true });
  };
}
