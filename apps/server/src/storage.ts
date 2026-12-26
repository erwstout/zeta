import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { StorageUse } from "@zeta/shared";

export interface StoragePaths {
  /** Null when the database is not a file (tests). */
  dbFile: string | null;
  imagesDir: string;
  discoverArtDir: string;
  backupsDir: string;
}

/** For something that isn't there: art can be deleted while it's being measured, and the first backup makes its folder. */
const whenMissing =
  <T>(value: T) =>
  (err: NodeJS.ErrnoException): T => {
    if (err.code === "ENOENT") return value;
    throw err;
  };

const fileSize = (file: string) => stat(file).then((s) => (s.isFile() ? s.size : 0), whenMissing(0));

const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);

/** The files right in `dir`: none of ZETA's folders have folders in them. */
async function folderSize(dir: string): Promise<number> {
  const names = await readdir(dir).catch(whenMissing<string[]>([]));
  return sum(await Promise.all(names.map((name) => fileSize(join(dir, name)))));
}

/**
 * Measures ZETA's own files, not the whole data folder: a bind mount can hold
 * other things too. Read from disk each time, so it's right after any change.
 */
export async function storageUse({ dbFile, imagesDir, discoverArtDir, backupsDir }: StoragePaths): Promise<StorageUse> {
  const dbFiles = dbFile ? [dbFile, `${dbFile}-wal`, `${dbFile}-shm`] : [];
  const [gameArt, discoverArt, backups, database] = await Promise.all([
    folderSize(imagesDir),
    folderSize(discoverArtDir),
    folderSize(backupsDir),
    Promise.all(dbFiles.map(fileSize)).then(sum),
  ]);
  return { total: gameArt + discoverArt + backups + database, gameArt, discoverArt, backups, database };
}
