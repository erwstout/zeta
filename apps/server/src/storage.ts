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

/** One at a time: asking for every size at once would hold up Node's few file threads, and with them the art on screen. */
async function totalSize(files: string[]): Promise<number> {
  let total = 0;
  for (const file of files) total += await fileSize(file);
  return total;
}

/** The files right in `dir`: none of ZETA's folders have folders in them. */
async function folderSize(dir: string): Promise<number> {
  const names = await readdir(dir).catch(whenMissing<string[]>([]));
  return totalSize(names.map((name) => join(dir, name)));
}

/**
 * Measures ZETA's own files, not the whole data folder: a bind mount can hold
 * other things too. Read from disk each time, so it's right after any change.
 */
export async function storageUse({ dbFile, imagesDir, discoverArtDir, backupsDir }: StoragePaths): Promise<StorageUse> {
  const gameArt = await folderSize(imagesDir);
  const discoverArt = await folderSize(discoverArtDir);
  const backups = await folderSize(backupsDir);
  const database = await totalSize(dbFile ? [dbFile, `${dbFile}-wal`, `${dbFile}-shm`] : []);
  return { total: gameArt + discoverArt + backups + database, gameArt, discoverArt, backups, database };
}
