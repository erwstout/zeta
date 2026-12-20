import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type AppOptions, createApp } from "../src/app.ts";
import { openDatabase, runMigrations } from "../src/db/client.ts";

export const migrationsDir = fileURLToPath(new URL("../drizzle", import.meta.url));

export async function testDatabase() {
  const database = openDatabase(":memory:");
  await runMigrations(database, migrationsDir);
  return database;
}

/** App on an in-memory database with a temp images folder. */
export async function testApp(options: Partial<AppOptions> = {}) {
  const database = options.database ?? (await testDatabase());
  const imagesDir = options.imagesDir ?? join(mkdtempSync(join(tmpdir(), "zeta-data-")), "images");
  const app = createApp({ igdbMinIntervalMs: 0, ...options, database, imagesDir });
  return { app, database, imagesDir };
}

/** A real 1x1 PNG. */
export const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (ch) => ch.charCodeAt(0),
);
