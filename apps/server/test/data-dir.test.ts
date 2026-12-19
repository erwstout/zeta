import { chmodSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureWritableDataDir } from "../src/data-dir.ts";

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
