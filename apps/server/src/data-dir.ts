import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { errorMessage } from "@zeta/shared";

/**
 * Makes sure the data dir exists and is writable, with a clear fix when not.
 * The usual cause is a bind mount owned by root while ZETA runs as uid 1000.
 */
export function ensureWritableDataDir(dir: string): void {
  try {
    mkdirSync(dir, { recursive: true });
    accessSync(dir, constants.W_OK);
  } catch (err) {
    const uid = process.getuid?.() ?? "unknown";
    const gid = process.getgid?.() ?? "unknown";
    throw new Error(
      [
        `ZETA can't write to its data folder ${dir} (running as uid ${uid}, gid ${gid}).`,
        "If it is a bind mount, give it to that user on the host, e.g.:",
        `  sudo chown -R ${uid}:${gid} /path/to/zeta-data`,
        "or run the container as the folder's owner with `user: \"<uid>:<gid>\"` in docker-compose.yml.",
        `(${errorMessage(err)})`,
      ].join("\n"),
    );
  }
}

/**
 * Owner-only access for the files that hold secrets: the database and its
 * backups carry the password hash and the IGDB and Steam keys. New files get
 * this from the umask set at startup; this fixes files made before it.
 * Returns the files it couldn't change (e.g. a read-only mount).
 */
export function restrictSecretFiles(dbFile: string, backupsDir: string): string[] {
  const files = [dbFile, `${dbFile}-wal`, `${dbFile}-shm`, backupsDir];
  const failed: string[] = [];
  if (existsSync(backupsDir)) {
    // An unreadable folder (e.g. left root-owned) is reported, never fatal.
    try {
      files.push(...readdirSync(backupsDir).map((name) => join(backupsDir, name)));
    } catch {
      failed.push(backupsDir);
    }
  }
  for (const file of files) {
    // Never follow a link: it could point at something that isn't ZETA's.
    if (!existsSync(file) || lstatSync(file).isSymbolicLink()) continue;
    try {
      chmodSync(file, file === backupsDir ? 0o700 : 0o600);
    } catch {
      failed.push(file);
    }
  }
  return [...new Set(failed)];
}
