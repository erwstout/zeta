import { fileURLToPath } from "node:url";
import { openDatabase, runMigrations } from "../src/db/client.ts";

export const migrationsDir = fileURLToPath(new URL("../drizzle", import.meta.url));

export async function testDatabase() {
  const database = openDatabase(":memory:");
  await runMigrations(database, migrationsDir);
  return database;
}
