import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureWritableDataDir, restrictSecretFiles } from "../src/data-dir.ts";

describe("ensureWritableDataDir", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) {
      chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("creates a missing folder", () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-data-"));
    expect(() => ensureWritableDataDir(join(dir!, "a", "b"))).not.toThrow();
  });

  // root ignores file permissions, so this check only means something as non-root.
  it.skipIf(process.getuid?.() === 0)("explains how to fix a read-only folder", () => {
    dir = mkdtempSync(join(tmpdir(), "zeta-data-"));
    chmodSync(dir, 0o500);
    expect(() => ensureWritableDataDir(dir!)).toThrow(/chown/);
  });
});

describe("restrictSecretFiles", () => {
  it("makes the database and backups owner-only", () => {
    const dir = mkdtempSync(join(tmpdir(), "zeta-data-"));
    const db = join(dir, "zeta.db");
    const backups = join(dir, "backups");
    mkdirSync(backups, { mode: 0o755 });
    for (const file of [db, `${db}-wal`, join(backups, "zeta-2026-12-01.db")]) writeFileSync(file, "", { mode: 0o644 });
    // A link in backups/ is skipped, so what it points at keeps its mode.
    const outside = join(dir, "outside.txt");
    writeFileSync(outside, "", { mode: 0o644 });
    symlinkSync(outside, join(backups, "link.db"));
    expect(restrictSecretFiles(db, backups)).toEqual([]);
    expect(statSync(outside).mode & 0o777).toBe(0o644);
    for (const file of [db, `${db}-wal`, join(backups, "zeta-2026-12-01.db")]) expect(statSync(file).mode & 0o777, file).toBe(0o600);
    expect(statSync(backups).mode & 0o777).toBe(0o700);
    rmSync(dir, { recursive: true, force: true });
  });

  // root can read any folder, so this check only means something as non-root.
  it.skipIf(process.getuid?.() === 0)("reports an unreadable backups folder instead of failing", () => {
    const dir = mkdtempSync(join(tmpdir(), "zeta-data-"));
    const backups = join(dir, "backups");
    mkdirSync(backups, { mode: 0o300 });
    try {
      expect(restrictSecretFiles(join(dir, "zeta.db"), backups)).toContain(backups);
    } finally {
      chmodSync(backups, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
