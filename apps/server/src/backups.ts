import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { type BackupInfo, type BackupStatus, localIsoDate } from "@zeta/shared";
import { AppError, errorMessage } from "./errors.ts";
import { log } from "./log.ts";
import { DAY } from "./time.ts";

/** One file per day: a manual backup later the same day replaces it. */
const NAME = /^zeta-\d{4}-\d{2}-\d{2}\.db$/;

/**
 * Nightly copies of the SQLite file in /data/backups, keeping the last 7.
 *
 * Copies use SQLite's online backup API from a separate read-only connection,
 * a few hundred pages per step, so the server keeps answering while a backup
 * runs and a write in progress is never blocked. Each file is a complete
 * database that can simply replace zeta.db.
 */
export class Backups {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<BackupInfo> | null = null;

  /** The live database file, or null when there is none (in-memory tests). */
  private readonly dbFile: string | null;
  private readonly dir: string;
  readonly keep: number;

  constructor(dbFile: string | null, dir: string, keep = 7) {
    this.dbFile = dbFile;
    this.dir = dir;
    this.keep = keep;
  }

  status(): BackupStatus {
    return { available: !!this.dbFile, backups: this.list(), keep: this.keep };
  }

  /** Newest first. */
  list(): BackupInfo[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((n) => NAME.test(n));
    } catch {
      return [];
    }
    return names
      .map((name) => {
        const s = statSync(join(this.dir, name));
        return { name, bytes: s.size, createdAt: s.mtime.toISOString() };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  /** Backs up now (replacing today's file), then deletes all but the newest `keep`. One at a time. */
  run(now = new Date()): Promise<BackupInfo> {
    this.running ??= this.write(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async write(now: Date): Promise<BackupInfo> {
    if (!this.dbFile) throw new AppError("Backups need a database file", 409);
    // Owner-only: a backup holds the password hash and API keys.
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const name = `zeta-${localIsoDate(now)}.db`;
    const file = join(this.dir, name);
    // Write to a temp name first, so a crash never leaves a half-written backup.
    const tmp = `${file}.tmp`;
    rmSync(tmp, { force: true });
    const source = new DatabaseSync(this.dbFile, { readOnly: true });
    try {
      // If the server writes mid-copy, SQLite restarts the copy from the start.
      // Fine at this size; under constant writes a backup would just take longer.
      await backup(source, tmp, { rate: 200 });
    } catch (err) {
      rmSync(tmp, { force: true });
      throw err;
    } finally {
      source.close();
    }
    chmodSync(tmp, 0o600);
    renameSync(tmp, file);
    for (const old of this.list().slice(this.keep)) rmSync(join(this.dir, old.name), { force: true });
    const s = statSync(file);
    return { name, bytes: s.size, createdAt: s.mtime.toISOString() };
  }

  /**
   * Runs a backup now if the newest is over a day old (or there is none),
   * then every night at 3:00 server time. `nightly` runs after each night's
   * backup is started; its errors are logged.
   */
  start(hour = 3, nightly?: () => Promise<unknown>): void {
    if (!this.dbFile) return;
    const newest = this.list()[0];
    if (!newest || Date.now() - Date.parse(newest.createdAt) > DAY) this.safeRun();
    const schedule = () => {
      const next = new Date();
      next.setHours(hour, 0, 0, 0);
      if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
      this.timer = setTimeout(() => {
        this.safeRun();
        nightly?.().catch((err: unknown) => log.error(`Nightly cleanup failed: ${errorMessage(err)}`));
        schedule();
      }, next.getTime() - Date.now());
      this.timer.unref();
    };
    schedule();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private safeRun() {
    this.run().then(
      (b) => log.info(`Backup written: ${b.name}`),
      (err: unknown) => log.error(`Backup failed: ${errorMessage(err)}`),
    );
  }
}
