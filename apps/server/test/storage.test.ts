import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { StorageUse } from "@zeta/shared";
import { Backups } from "../src/backups.ts";
import { testApp, testDatabase } from "./helpers.ts";

describe("storage", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  async function dataDir() {
    const dir = mkdtempSync(join(tmpdir(), "zeta-storage-"));
    dirs.push(dir);
    const database = await testDatabase();
    const { app } = await testApp({ database, imagesDir: join(dir, "images"), backups: new Backups(join(dir, "zeta.db"), join(dir, "backups")) });
    const storage = async () => (await (await app.request("/api/data/storage")).json()) as StorageUse;
    return { dir, app, database, storage };
  }

  it("adds up ZETA's own files, by kind", async () => {
    const { dir, database, storage } = await dataDir();
    const write = (name: string, bytes: number) => writeFileSync(join(dir, name), new Uint8Array(bytes));
    write("zeta.db", 1000);
    write("zeta.db-wal", 200);
    write("images/a.jpg", 30_000);
    write("images/b.png", 5000);
    write("igdb-cache/cover-co1.img", 700);
    mkdirSync(join(dir, "backups"));
    write("backups/zeta-2026-12-19.db", 1000);
    write("backups/zeta-before-0.13.0-db9.db", 900);
    write("someone-elses.iso", 999_999);
    expect(await storage()).toEqual({ total: 38_800, gameArt: 35_000, discoverArt: 700, backups: 1900, database: 1200 });
    rmSync(join(dir, "images/a.jpg"));
    expect(await storage()).toMatchObject({ total: 8800, gameArt: 5000 });
    database.close();
  });

  it("counts what isn't there yet as nothing", async () => {
    const { database, storage } = await dataDir();
    expect(await storage()).toEqual({ total: 0, gameArt: 0, discoverArt: 0, backups: 0, database: 0 });
    database.close();
  });

  it("names the folder instead of guessing when a folder can't be read", async () => {
    const { dir, app, database } = await dataDir();
    // A file where the folder should be.
    writeFileSync(join(dir, "backups"), "");
    const res = await app.request("/api/data/storage");
    expect(res.status).toBe(500);
    const { error } = (await res.json()) as { error: string };
    expect(error).toMatch(/^Couldn't read ZETA's files: ENOTDIR/);
    expect(error).toContain(join(dir, "backups"));
    database.close();
  });
});
