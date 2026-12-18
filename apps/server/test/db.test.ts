import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import { openDatabase, runMigrations } from "../src/db/client.ts";
import { games, libraryEntries, sessions, settings, upNext } from "../src/db/schema.ts";
import { migrationsDir, testDatabase } from "./helpers.ts";

/** Drizzle wraps driver errors; the SQLite message is on `cause`. */
async function sqliteError(promise: PromiseLike<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return String((err as Error).cause ?? err);
  }
  throw new Error("expected the query to fail");
}

describe("database", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("creates every core table", async () => {
    const { sqlite } = await testDatabase();
    const tables = sqlite
      .prepare("select name from sqlite_master where type = 'table' and name not like '\\_\\_%' escape '\\' and name != 'sqlite_sequence' order by name")
      .all()
      .map((r) => r.name);
    expect(tables).toEqual(["games", "import_jobs", "library_entries", "sessions", "settings", "up_next"]);
  });

  it("is safe to migrate twice and keeps data on disk", async () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-"));
    const file = join(dir, "nested", "zeta.db");

    const first = openDatabase(file);
    await runMigrations(first, migrationsDir);
    await first.db.insert(games).values({ title: "Outer Wilds" });
    first.close();

    const second = openDatabase(file);
    await runMigrations(second, migrationsDir);
    const rows = await second.db.select().from(games);
    expect(rows.map((g) => g.title)).toEqual(["Outer Wilds"]);
    second.close();
  });

  it("round-trips JSON, booleans and defaults", async () => {
    const { db } = await testDatabase();
    const [game] = await db.insert(games).values({ title: "Hades", genres: ["Roguelike"] }).returning();
    expect(game).toMatchObject({ title: "Hades", source: "manual", genres: ["Roguelike"] });
    expect(game?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const [entry] = await db
      .insert(libraryEntries)
      .values({ gameId: game!.id, platforms: ["Switch", "PC"], rating: 9 })
      .returning();
    expect(entry).toMatchObject({ status: "backlog", platforms: ["Switch", "PC"], rating: 9 });

    await db.insert(sessions).values({ entryId: entry!.id, playedOn: "2026-12-18", minutes: 90, finished: true });
    const [s] = await db.select().from(sessions).where(eq(sessions.entryId, entry!.id));
    expect(s).toMatchObject({ minutes: 90, finished: true });

    await db.insert(settings).values({ key: "theme", value: { accent: "violet" } });
    const [theme] = await db.select().from(settings).where(eq(settings.key, "theme"));
    expect(theme?.value).toEqual({ accent: "violet" });
  });

  it("returns undefined from .get() when no row matches", async () => {
    const { db } = await testDatabase();
    expect(await db.select().from(games).where(eq(games.id, 1)).get()).toBeUndefined();
    await db.insert(games).values({ title: "Inside" });
    expect(await db.select().from(games).where(eq(games.id, 1)).get()).toMatchObject({ title: "Inside" });
  });

  it("enforces foreign keys and cascades deletes", async () => {
    const { db } = await testDatabase();
    expect(await sqliteError(db.insert(libraryEntries).values({ gameId: 999 }))).toMatch(/FOREIGN KEY/);

    const [game] = await db.insert(games).values({ title: "Celeste" }).returning();
    const [entry] = await db.insert(libraryEntries).values({ gameId: game!.id }).returning();
    await db.insert(upNext).values({ entryId: entry!.id, position: 0 });

    await db.delete(games).where(eq(games.id, game!.id));
    expect(await db.select().from(libraryEntries)).toEqual([]);
    expect(await db.select().from(upNext).orderBy(asc(upNext.position))).toEqual([]);
  });

  it("keeps one library entry per game and unique source ids", async () => {
    const { db } = await testDatabase();
    await db.insert(games).values({ title: "Tunic", source: "igdb", sourceId: "1" });
    expect(await sqliteError(db.insert(games).values({ title: "Tunic", source: "igdb", sourceId: "1" }))).toMatch(
      /UNIQUE/,
    );
    // Manual games have no source id, so many are allowed.
    await db.insert(games).values([{ title: "A" }, { title: "B" }]);

    const [game] = await db.select().from(games).where(eq(games.title, "A"));
    await db.insert(libraryEntries).values({ gameId: game!.id });
    expect(await sqliteError(db.insert(libraryEntries).values({ gameId: game!.id }))).toMatch(/UNIQUE/);
  });
});
