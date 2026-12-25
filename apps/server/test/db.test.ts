import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { asc, eq } from "drizzle-orm";
import { Backups } from "../src/backups.ts";
import { fromNewerVersion, openDatabase, runMigrations } from "../src/db/client.ts";
import { games, libraryEntries, playSessions, settings, upNext } from "../src/db/schema.ts";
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
    expect(tables).toEqual([
      "auth_sessions",
      "discover_hidden",
      "discover_picks",
      "discover_pool",
      "games",
      "import_jobs",
      "library_entries",
      "play_sessions",
      "settings",
      "up_next",
    ]);
  });

  it("lists migrations in date order", () => {
    // Drizzle only runs migrations dated after the last one it ran. One merged with an
    // earlier date (from a branch that was open longer) would never reach existing databases:
    // delete it and run db:generate again.
    const journal = JSON.parse(readFileSync(join(migrationsDir, "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
    const dates = journal.entries.map((entry) => entry.when);
    expect(dates.length).toBeGreaterThan(0);
    expect(dates).toEqual([...new Set(dates)].sort((a, b) => a - b));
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
    const [game] = await db
      .insert(games)
      .values({ title: "Hades", genres: ["Roguelike"] })
      .returning();
    expect(game).toMatchObject({ title: "Hades", source: "manual", genres: ["Roguelike"] });
    expect(game?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const [entry] = await db
      .insert(libraryEntries)
      .values({ gameId: game!.id, platforms: ["Switch", "PC"], rating: 9 })
      .returning();
    expect(entry).toMatchObject({ status: "backlog", platforms: ["Switch", "PC"], rating: 9 });

    await db.insert(playSessions).values({ entryId: entry!.id, playedOn: "2026-12-18", minutes: 90, finished: true });
    const [s] = await db.select().from(playSessions).where(eq(playSessions.entryId, entry!.id));
    expect(s).toMatchObject({ minutes: 90, finished: true });

    await db.insert(settings).values({ key: "theme", value: { scheme: "light" } });
    const [theme] = await db.select().from(settings).where(eq(settings.key, "theme"));
    expect(theme?.value).toEqual({ scheme: "light" });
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
    expect(await sqliteError(db.insert(games).values({ title: "Tunic", source: "igdb", sourceId: "1" }))).toMatch(/UNIQUE/);
    // Manual games have no source id, so many are allowed.
    await db.insert(games).values([{ title: "A" }, { title: "B" }]);

    const [game] = await db.select().from(games).where(eq(games.title, "A"));
    await db.insert(libraryEntries).values({ gameId: game!.id });
    expect(await sqliteError(db.insert(libraryEntries).values({ gameId: game!.id }))).toMatch(/UNIQUE/);
  });
});

/** Copies the real migrations and appends one more, as drizzle-kit would. */
function migrationsWith(dir: string, tag: string, statements: string[]): string {
  const out = join(dir, "migrations");
  cpSync(migrationsDir, out, { recursive: true });
  writeFileSync(join(out, `${tag}.sql`), statements.join("\n--> statement-breakpoint\n"));
  const journalFile = join(out, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { when: number; idx: number }[] };
  const last = journal.entries.at(-1)!;
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1000, tag } as never);
  writeFileSync(journalFile, JSON.stringify(journal));
  return out;
}

/** Copies the real migrations up to and including `tag`, leaving out later ones. */
function migrationsUpTo(dir: string, tag: string): string {
  const out = join(dir, "migrations-old");
  cpSync(migrationsDir, out, { recursive: true });
  const journalFile = join(out, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
  const at = journal.entries.findIndex((e) => e.tag === tag);
  for (const e of journal.entries.slice(at + 1)) rmSync(join(out, `${e.tag}.sql`));
  journal.entries = journal.entries.slice(0, at + 1);
  writeFileSync(journalFile, JSON.stringify(journal));
  return out;
}

/** The table's current CREATE TABLE statement (after all migrations), under a new name. */
function createTableSql(sqlite: DatabaseSync, table: string, as: string): string {
  const row = sqlite.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) as { sql: string };
  return `${row.sql.replace(`\`${table}\``, `\`${as}\``)};`;
}

describe("migrations", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  async function seeded() {
    dir = mkdtempSync(join(tmpdir(), "zeta-mig-"));
    const database = openDatabase(join(dir, "zeta.db"));
    await runMigrations(database, migrationsDir);
    const [game] = await database.db.insert(games).values({ title: "Outer Wilds" }).returning();
    const [entry] = await database.db.insert(libraryEntries).values({ gameId: game!.id }).returning();
    await database.db.insert(playSessions).values({ entryId: entry!.id, playedOn: "2026-12-18", minutes: 60 });
    await database.db.insert(upNext).values({ entryId: entry!.id, position: 0 });
    return database;
  }

  it("notices a database that a newer version upgraded", async () => {
    const database = await seeded();
    expect(fromNewerVersion(database, migrationsDir)).toBe(false);
    database.sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('next', ?)").run(Date.UTC(2100, 0, 1));
    // An older version has nothing to migrate, so nothing else would say so.
    await runMigrations(database, migrationsDir);
    expect(fromNewerVersion(database, migrationsDir)).toBe(true);
    database.close();
  });

  it("keeps child rows when a migration rebuilds a parent table", async () => {
    const database = await seeded();
    // drizzle-kit's SQLite table rebuild: new table, copy, drop old, rename.
    const folder = migrationsWith(dir, "0001_rebuild", [
      "PRAGMA foreign_keys=OFF;",
      createTableSql(database.sqlite, "library_entries", "__new_library_entries"),
      "INSERT INTO `__new_library_entries` SELECT * FROM `library_entries`;",
      "DROP TABLE `library_entries`;",
      "ALTER TABLE `__new_library_entries` RENAME TO `library_entries`;",
      "PRAGMA foreign_keys=ON;",
      "CREATE UNIQUE INDEX `library_entries_game_uq` ON `library_entries` (`game_id`);",
      "CREATE INDEX `library_entries_status_idx` ON `library_entries` (`status`);",
    ]);
    await runMigrations(database, folder);

    const { db, sqlite } = database;
    expect(await db.select().from(libraryEntries)).toHaveLength(1);
    expect(await db.select().from(playSessions)).toHaveLength(1);
    expect(await db.select().from(upNext)).toHaveLength(1);
    // Foreign keys are back on afterwards.
    expect(sqlite.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    database.close();
  });

  it("takes studios from Discover's details, and has the details fetched again", async () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-mig-"));
    const database = openDatabase(join(dir, "zeta.db"));
    await runMigrations(database, migrationsUpTo(dir, "0012_timeline_index"));
    const add = database.sqlite.prepare("INSERT INTO games (title, discover_meta, discover_meta_at) VALUES (?, ?, '2026-12-20T00:00:00.000Z')");
    add.run("Hades", JSON.stringify({ developers: [{ id: 500, name: "Supergiant Games" }] }));
    add.run("Old Game", JSON.stringify({ developers: [] }));
    add.run("By Hand", null);
    await runMigrations(database, migrationsDir);
    const rows = await database.db.select().from(games);
    expect(rows.map((g) => [g.studios, g.discoverMetaAt])).toEqual([
      [["Supergiant Games"], null],
      [[], null],
      [[], null],
    ]);
    database.close();
  });

  it("has saved games' details fetched again for their ratings", async () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-mig-"));
    const database = openDatabase(join(dir, "zeta.db"));
    await runMigrations(database, migrationsUpTo(dir, "0013_about_facts"));
    database.sqlite.exec("INSERT INTO games (title, discover_meta_at) VALUES ('Hades', '2026-12-24T00:00:00.000Z')");
    await runMigrations(database, migrationsDir);
    expect(await database.db.select().from(games).get()).toMatchObject({ criticsScore: null, playersCount: null, discoverMetaAt: null });
    database.close();
  });

  it("backs up the old database before upgrading it, and only then", async () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-mig-"));
    const file = join(dir, "zeta.db");
    const database = openDatabase(file);
    const backups = new Backups(file, join(dir, "backups"));
    const before = vi.fn(async (applied: number) => {
      await backups.runBeforeUpgrade("9.9.9", applied);
    });
    await runMigrations(database, migrationsUpTo(dir, "0006_discover_pool"), before);
    expect(before).not.toHaveBeenCalled(); // a new database
    database.sqlite.exec("INSERT INTO games (title) VALUES ('Tunic')");

    await runMigrations(database, migrationsDir, before);
    await runMigrations(database, migrationsDir, before); // nothing pending
    expect(before).toHaveBeenCalledTimes(1);
    database.close();

    // The copy has the data in the old layout, and upgrades like any database.
    const copy = openDatabase(join(dir, "backups", "zeta-before-9.9.9-db7.db"));
    const columns = () =>
      copy.sqlite
        .prepare("SELECT name FROM pragma_table_info('library_entries')")
        .all()
        .map((r) => r.name);
    expect(columns()).not.toContain("earlier_minutes");
    await runMigrations(copy, migrationsDir);
    expect(columns()).toContain("earlier_minutes");
    expect((await copy.db.select().from(games)).map((g) => g.title)).toEqual(["Tunic"]);
    copy.close();
  });

  it("changes nothing when the backup fails", async () => {
    const database = await seeded();
    const folder = migrationsWith(dir, "9999_extra", ["CREATE TABLE `extra` (`id` integer);"]);
    const extra = () => database.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name = 'extra'").get();
    await expect(
      runMigrations(database, folder, async () => {
        throw new Error("disk full");
      }),
    ).rejects.toThrow("disk full");
    expect(extra()).toBeUndefined();

    await runMigrations(database, folder);
    expect(extra()).toBeDefined();
    database.close();
  });

  it("rolls back a migration that breaks foreign keys", async () => {
    const database = await seeded();
    const folder = migrationsWith(dir, "0001_broken", ["INSERT INTO `library_entries` (`game_id`) VALUES (999);"]);
    await expect(runMigrations(database, folder)).rejects.toThrow(/broken foreign key/);

    const { db, sqlite } = database;
    expect(await db.select().from(libraryEntries)).toHaveLength(1);
    expect(sqlite.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    database.close();
  });
});

describe("earlier playtime migration", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("turns imported playtime sessions into earlier playtime and keeps real sessions", async () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-mig-"));
    const database = openDatabase(join(dir, "zeta.db"));
    await runMigrations(database, migrationsUpTo(dir, "0006_discover_pool"));
    const run = (sql: string) => database.sqlite.exec(sql);
    run("INSERT INTO games (id, title) VALUES (1, 'Celeste'), (2, 'Hades'), (3, 'Tunic')");
    run("INSERT INTO library_entries (id, game_id) VALUES (1, 1), (2, 2), (3, 3)");
    run(`INSERT INTO play_sessions (entry_id, played_on, minutes, note, finished) VALUES
      (1, '2024-01-03', 120, 'Imported playtime', 0),
      (1, '2026-12-10', 30, 'Mine', 0),
      (2, '2025-05-01', 900000, 'Imported playtime', 0),
      (3, '2026-12-01', 60, 'Imported playtime', 1)`);

    await runMigrations(database, migrationsDir);
    const entries = await database.db.select().from(libraryEntries).orderBy(asc(libraryEntries.id));
    expect(entries.map((e) => [e.earlierMinutes, e.earlierUntil])).toEqual([
      [120, "2024-01-03"],
      [600_000, "2025-05-01"],
      // A finished session was edited by hand: it stays a session.
      [null, null],
    ]);
    const sessions = await database.db.select().from(playSessions).orderBy(asc(playSessions.id));
    expect(sessions.map((s) => s.note)).toEqual(["Mine", "Imported playtime"]);
    database.close();
  });
});

describe("transactions and batches", () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("keeps outside queries out of an open transaction", async () => {
    const { db } = await testDatabase();
    const tx = db.transaction(async (t) => {
      await t.insert(games).values({ title: "inside" });
      await tick();
      throw new Error("abort");
    });
    // Starts while the transaction is open; must not be rolled back with it.
    const outside = (async () => {
      await tick();
      await db.insert(games).values({ title: "outside" });
    })();

    await expect(tx).rejects.toThrow("abort");
    await outside;
    expect((await db.select().from(games)).map((g) => g.title)).toEqual(["outside"]);
  });

  it("runs concurrent transactions one after another", async () => {
    const { db } = await testDatabase();
    const write = (title: string) =>
      db.transaction(async (t) => {
        await t.insert(games).values({ title });
        await tick();
        await t.insert(games).values({ title: `${title} 2` });
      });
    await Promise.all([write("a"), write("b"), write("c")]);
    expect(await db.select().from(games)).toHaveLength(6);
  });

  it("supports nested transactions", async () => {
    const { db } = await testDatabase();
    await db.transaction(async (t) => {
      await t.insert(games).values({ title: "outer" });
      await t
        .transaction(async (inner) => {
          await inner.insert(games).values({ title: "inner" });
          throw new Error("undo inner");
        })
        .catch(() => {});
    });
    expect((await db.select().from(games)).map((g) => g.title)).toEqual(["outer"]);
  });

  it("makes a batch all or nothing", async () => {
    const { db } = await testDatabase();
    await db.insert(games).values({ title: "Tunic", source: "igdb", sourceId: "1" });
    await expect(
      db.batch([db.insert(games).values({ title: "Hades" }), db.insert(games).values({ title: "Tunic again", source: "igdb", sourceId: "1" })]),
    ).rejects.toThrow();
    expect((await db.select().from(games)).map((g) => g.title)).toEqual(["Tunic"]);

    await db.batch([db.insert(games).values({ title: "Hades" }), db.insert(games).values({ title: "Celeste" })]);
    expect(await db.select().from(games)).toHaveLength(3);
  });
});
