import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppSettings, type BackupStatus, localIsoDate, localTimeZone } from "@zeta/shared";
import { Backups } from "../src/backups.ts";
import { openDatabase, runMigrations } from "../src/db/client.ts";
import { applySavedTimeZone } from "../src/timeZone.ts";
import { migrationsDir, testApp } from "./helpers.ts";

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

describe("settings", () => {
  it("has defaults and saves only what is sent", async () => {
    const { app } = await testApp();
    expect(await (await app.request("/api/settings")).json()).toEqual({
      theme: null,
      libraryView: "grid",
      platforms: [],
      storefronts: [],
      discoverUnreleased: true,
      hideVersions: false,
      timeZone: localTimeZone(),
    });

    const res = await app.request(
      "/api/settings",
      json("PATCH", { libraryView: "list", platforms: ["ps5", "PC", "PlayStation 5"], storefronts: ["Steam", "Steam", "Physical"] }),
    );
    expect(res.status).toBe(200);
    const saved = (await res.json()) as AppSettings;
    expect(saved).toEqual({
      theme: null,
      libraryView: "list",
      platforms: ["PlayStation 5", "PC"],
      storefronts: ["Steam", "Physical"],
      discoverUnreleased: true,
      hideVersions: false,
      timeZone: localTimeZone(),
    });

    const theme = { name: "Mine", color: { accent: "#ff0066" } };
    const withTheme = (await (await app.request("/api/settings", json("PATCH", { theme }))).json()) as AppSettings;
    expect(withTheme).toMatchObject({ theme, libraryView: "list" });

    const shipped = (await (await app.request("/api/settings", json("PATCH", { theme: { base: "cartridge" } }))).json()) as AppSettings;
    expect(shipped.theme).toEqual({ base: "cartridge" });

    const cleared = (await (await app.request("/api/settings", json("PATCH", { theme: null }))).json()) as AppSettings;
    expect(cleared.theme).toBeNull();
  });

  it("rejects bad values", async () => {
    const { app } = await testApp();
    expect((await app.request("/api/settings", json("PATCH", { libraryView: "table" }))).status).toBe(400);
    expect((await app.request("/api/settings", json("PATCH", { theme: { scheme: "blue" } }))).status).toBe(400);
  });
});

describe("time zone", () => {
  const before = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "UTC";
  });
  afterEach(() => {
    vi.useRealTimers();
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  const evening = new Date("2026-12-23T02:00:00Z"); // 9 PM on the 22nd in New York

  it("uses TZ until one is picked, then changes the server's dates at once", async () => {
    const { app } = await testApp();
    process.env.TZ = "Asia/Tokyo";
    expect(await (await app.request("/api/settings")).json()).toMatchObject({ timeZone: "Asia/Tokyo" });
    expect(localIsoDate(evening)).toBe("2026-12-23");

    const res = await app.request("/api/settings", json("PATCH", { timeZone: "america/new_york" }));
    expect(await res.json()).toMatchObject({ timeZone: "America/New_York" });
    expect(localIsoDate(evening)).toBe("2026-12-22");
  });

  it("wins over TZ after a restart", async () => {
    const { app, database } = await testApp();
    await applySavedTimeZone(database.db);
    expect(process.env.TZ).toBe("UTC"); // none picked
    await app.request("/api/settings", json("PATCH", { timeZone: "America/New_York" }));
    process.env.TZ = "UTC";
    await applySavedTimeZone(database.db);
    expect(localIsoDate(evening)).toBe("2026-12-22");
  });

  it("refuses unknown zones and fixed offsets", async () => {
    const { app } = await testApp();
    for (const timeZone of ["Mars/Olympus", "+05:00", ""]) {
      expect((await app.request("/api/settings", json("PATCH", { timeZone }))).status).toBe(400);
    }
    expect(process.env.TZ).toBe("UTC");
  });

  it("moves the nightly backup to 3:00 in the new zone", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-22T12:00:00Z") });
    const backups = new Backups("/nowhere/zeta.db", "/nowhere/backups");
    const run = vi.spyOn(backups, "run").mockResolvedValue({ name: "x", bytes: 0, createdAt: "" });
    backups.start();
    run.mockClear(); // the one at startup
    process.env.TZ = "America/New_York"; // 3:00 there is 8:00 UTC
    backups.reschedule();
    vi.advanceTimersByTime(19 * 3_600_000); // past 3:00 UTC
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3_600_000);
    expect(run).toHaveBeenCalledTimes(1);
    backups.stop();
    backups.reschedule();
    vi.advanceTimersByTime(48 * 3_600_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("export", () => {
  it("downloads everything as JSON, without secrets", async () => {
    const { app } = await testApp();
    const add = await app.request("/api/library", json("POST", { source: "manual", title: "Tunic" }));
    const { id } = (await add.json()) as { id: number };
    await app.request("/api/up-next", json("POST", { entryId: id }));
    await app.request("/api/library", json("POST", { source: "manual", title: "Hades" }));
    const second = ((await (await app.request("/api/library")).json()) as { id: number; game: { title: string } }[]).find((e) => e.game.title === "Hades")!;
    await app.request(`/api/library/${second.id}/sessions`, json("POST", { playedOn: "2026-12-01", minutes: 30 }));
    await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const cookie = (await app.request("/api/auth/login", json("POST", { password: "correct horse" }))).headers.get("set-cookie")!.split(";")[0]!;

    const res = await app.request("/api/data/export", { headers: { Cookie: cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="zeta-export-\d{4}-\d{2}-\d{2}\.json"$/);
    const text = await res.text();
    expect(text).not.toContain("scrypt");
    const data = JSON.parse(text);
    expect(data).toMatchObject({ app: "zeta", format: 1, upNext: [id], settings: { libraryView: "grid" } });
    expect(data.games).toHaveLength(2);
    expect(data.library).toContainEqual(expect.objectContaining({ id: second.id, status: "playing" }));
    expect(data.sessions[0]).toMatchObject({ entryId: second.id, minutes: 30 });
  });
});

describe("backups", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  async function fileDatabase() {
    const dir = mkdtempSync(join(tmpdir(), "zeta-backup-"));
    dirs.push(dir);
    const database = openDatabase(join(dir, "zeta.db"));
    await runMigrations(database, migrationsDir);
    return { dir, database, backups: new Backups(join(dir, "zeta.db"), join(dir, "backups"), 3) };
  }

  it("writes a complete copy, one per day, and keeps the newest few", async () => {
    const { dir, database, backups } = await fileDatabase();
    database.sqlite.exec("INSERT INTO settings (key, value) VALUES ('platforms', '[\"PC\"]')");
    for (const day of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) await backups.run(new Date(`${day}T12:00:00`));
    await backups.run(new Date("2026-12-04T18:00:00")); // same day: replaces
    const names = readdirSync(join(dir, "backups")).sort();
    expect(names).toEqual(["zeta-2026-12-02.db", "zeta-2026-12-03.db", "zeta-2026-12-04.db"]);

    // Owner-only: backups hold the password hash and API keys.
    expect(statSync(join(dir, "backups")).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, "backups", "zeta-2026-12-04.db")).mode & 0o777).toBe(0o600);

    const copy = new DatabaseSync(join(dir, "backups", "zeta-2026-12-04.db"), { readOnly: true });
    expect(copy.prepare("SELECT value FROM settings WHERE key = 'platforms'").get()).toEqual({ value: '["PC"]' });
    copy.close();
    database.close();
  });

  it("backs up while a write is in progress, without blocking the server", async () => {
    const { database, backups } = await fileDatabase();
    await database.db.transaction(async (tx) => {
      await tx.run(sql`INSERT INTO settings (key, value) VALUES ('platforms', '["PC"]')`);
      let ticked = false;
      setImmediate(() => {
        ticked = true;
      });
      await backups.run();
      // The event loop kept turning while the copy ran.
      expect(ticked).toBe(true);
    });
    database.close();
  });

  it("runs one backup at a time", async () => {
    const { database, backups } = await fileDatabase();
    const [a, b] = await Promise.all([backups.run(), backups.run()]);
    expect(a).toBe(b);
    database.close();
  });

  it("keeps the last 3 upgrade backups, apart from the daily ones", async () => {
    const { dir, database, backups } = await fileDatabase();
    const folder = join(dir, "backups");
    for (const [i, version] of ["0.8.0", "0.9.0", "0.10.0"].entries()) {
      const { name } = await backups.runBeforeUpgrade(version, 8);
      utimesSync(join(folder, name), i + 1, i + 1);
    }
    await backups.runBeforeUpgrade("0.11.0", 8);
    await backups.runBeforeUpgrade("0.11.0", 8); // a restart: replaces its own file only
    for (const day of ["01", "02", "03", "04"]) await backups.run(new Date(`2026-12-${day}T12:00:00`));

    expect(readdirSync(folder).sort()).toEqual([
      "zeta-2026-12-02.db",
      "zeta-2026-12-03.db",
      "zeta-2026-12-04.db",
      "zeta-before-0.10.0-db8.db",
      "zeta-before-0.11.0-db8.db",
      "zeta-before-0.9.0-db8.db",
    ]);
    expect(backups.list()).toHaveLength(3);
    expect(statSync(join(folder, "zeta-before-0.11.0-db8.db")).mode & 0o777).toBe(0o600);
    database.close();
  });

  it("keeps upgrade backups apart when the version stays the same (source builds)", async () => {
    const { dir, database, backups } = await fileDatabase();
    await backups.runBeforeUpgrade("0.1.0", 8);
    await backups.runBeforeUpgrade("0.1.0", 9);
    expect(readdirSync(join(dir, "backups")).sort()).toEqual(["zeta-before-0.1.0-db8.db", "zeta-before-0.1.0-db9.db"]);
    database.close();
  });

  it("never deletes a copy I made, and a failed cleanup doesn't fail the backup", async () => {
    const { dir, database, backups } = await fileDatabase();
    const folder = join(dir, "backups");
    mkdirSync(join(folder, "zeta-before-0.1.0-db1.db"), { recursive: true }); // rmSync can't delete a folder
    utimesSync(join(folder, "zeta-before-0.1.0-db1.db"), 1, 1);
    writeFileSync(join(folder, "zeta-before-big-import.db"), "mine");
    utimesSync(join(folder, "zeta-before-big-import.db"), 1, 1);
    for (const n of [2, 3, 4]) await backups.runBeforeUpgrade("0.2.0", n);
    expect(readdirSync(folder)).toContain("zeta-before-big-import.db");
    expect(readdirSync(folder)).toContain("zeta-before-0.2.0-db4.db");
    database.close();
  });

  it("ignores other files in the folder", async () => {
    const { dir, database, backups } = await fileDatabase();
    await backups.run();
    writeFileSync(join(dir, "backups", "notes.txt"), "hi");
    expect(backups.list().map((b) => b.name)).toEqual([expect.stringMatching(/^zeta-\d{4}-\d{2}-\d{2}\.db$/)]);
    database.close();
  });

  it("runs from the API and lists backups", async () => {
    const { database, backups } = await fileDatabase();
    const { app } = await testApp({ database, backups });
    expect(await (await app.request("/api/data/backups")).json()).toEqual({ available: true, backups: [], keep: 3 });
    const res = await app.request("/api/data/backups", { method: "POST" });
    const status = (await res.json()) as BackupStatus;
    expect(status.backups).toHaveLength(1);
    expect(status.backups[0]!.bytes).toBeGreaterThan(0);
    database.close();
  });

  it("clears what a crash left half written", async () => {
    const { dir, database, backups } = await fileDatabase();
    const folder = join(dir, "backups");
    mkdirSync(folder);
    for (const name of ["zeta-2026-01-01.db.tmp", "zeta-before-0.2.0-db4.db.tmp", "mine.db.tmp"]) writeFileSync(join(folder, name), "half");
    const { name } = await backups.run();
    expect(readdirSync(folder).sort()).toEqual(["mine.db.tmp", name].sort());
    database.close();
  });

  it("says why a backup failed", async () => {
    const { dir, database, backups } = await fileDatabase();
    // A file where the folder should be.
    writeFileSync(join(dir, "backups"), "");
    const { app } = await testApp({ database, backups });
    const res = await app.request("/api/data/backups", { method: "POST" });
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toMatch(/^Couldn't write the backup: EEXIST/);
    database.close();
  });

  it("is unavailable without a database file", async () => {
    const { app } = await testApp();
    expect(await (await app.request("/api/data/backups")).json()).toMatchObject({ available: false });
  });
});
