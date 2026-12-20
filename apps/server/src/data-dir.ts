import { accessSync, constants, mkdirSync } from "node:fs";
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
