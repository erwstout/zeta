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

/** The start of a JPEG: enough to know its type and size. `tail` makes two of one size differ. */
export const jpeg = (width: number, height: number, tail = 0) =>
  // Start, an APP0 segment to skip, then the frame header.
  Uint8Array.from([
    ...[0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0],
    ...[0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0],
    ...[0xff, 0xd9, tail],
  ]);

/** A real 1x1 PNG. */
export const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (ch) =>
  ch.charCodeAt(0),
);
