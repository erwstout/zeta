import { chmodSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { type BackupInfo, type BackupStatus, localIsoDate } from "@zeta/shared";
import { AppError, errorMessage } from "./errors.ts";
import { log } from "./log.ts";
import { DAY } from "./time.ts";

/** One file per day: a manual backup later the same day replaces it. */
const NAME = /^zeta-\d{4}-\d{2}-\d{2}\.db$/;
/** From before an upgrade, e.g. zeta-before-0.13.0-db9.db. Kept apart, so nightly backups never push it out. */
const UPGRADE_NAME = /^zeta-before-[\w.-]+-db\d+\.db$/;
/** A backup being written, or one a crash cut off. */
const TEMP_NAME = /^zeta-(\d{4}-\d{2}-\d{2}|before-[\w.-]+-db\d+)\.db\.tmp$/;
const KEEP_UPGRADES = 3;

/**
 * Nightly copies of the SQLite file in /data/backups, keeping the last 7,
 * plus one from before each database upgrade, keeping the last 3.
 *
 * Copies use SQLite's online backup API from a separate read-only connection,
 * a few hundred pages per step, so the server keeps answering while a backup
 * runs and a write in progress is never blocked. Each file is a complete
 * database that can simply replace zeta.db.
 */
export class Backups {
  private timer: NodeJS.Timeout | null = null;
  /** Sets the timer for the next night. Null until started. */
  private schedule: (() => void) | null = null;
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

  /** The daily backups, newest first. */
  list(): BackupInfo[] {
    return this.files(NAME).sort((a, b) => b.name.localeCompare(a.name));
  }

  private files(pattern: RegExp): BackupInfo[] {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((n) => pattern.test(n));
    } catch {
      return [];
    }
    return names.map((name) => this.info(name));
  }

  private info(name: string): BackupInfo {
    const s = statSync(join(this.dir, name));
    return { name, bytes: s.size, createdAt: s.mtime.toISOString() };
  }

  /** Backs up now (replacing today's file), then deletes all but the newest `keep`. One at a time. */
  run(now = new Date()): Promise<BackupInfo> {
    this.running ??= this.write(now).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Backs up before `version` changes the database's layout, which the version
   * before it may not be able to read. `applied` is how many migrations the
   * copy has: source builds all share one version, and this tells them apart.
   * The name stays the same across restarts, so a restart loop replaces one
   * file instead of pushing out the others.
   */
  async runBeforeUpgrade(version: string, applied: number): Promise<BackupInfo> {
    const made = await this.copyTo(`zeta-before-${version.replace(/[^\w.-]/g, "-")}-db${applied}.db`);
    // By date: version names don't sort as text (0.9.0 and 0.10.0).
    const old = this.files(UPGRADE_NAME)
      .filter((b) => b.name !== made.name)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(KEEP_UPGRADES - 1);
    this.remove(old);
    return made;
  }

  private async write(now: Date): Promise<BackupInfo> {
    const made = await this.copyTo(`zeta-${localIsoDate(now)}.db`);
    this.remove(this.list().slice(this.keep));
    return made;
  }

  /** Deletes old backups. A file that won't go is only a warning. */
  private remove(old: BackupInfo[]): void {
    for (const { name } of old) {
      try {
        rmSync(join(this.dir, name), { force: true });
      } catch (err) {
        log.warn(`Couldn't delete the old backup ${name}: ${errorMessage(err)}`);
      }
    }
  }

  /** Copies the database to `name` in the backups folder, replacing that file. */
  private async copyTo(name: string): Promise<BackupInfo> {
    if (!this.dbFile) throw new AppError("Backups need a database file", 409);
    // Owner-only: a backup holds the password hash and API keys.
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const file = join(this.dir, name);
    // Write to a temp name first, so a crash never leaves a half-written backup.
    const tmp = `${file}.tmp`;
    // Only one is written at a time: any temp file here is a crash's, and as big as the database.
    this.remove(this.files(TEMP_NAME));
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
    return this.info(name);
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
    this.schedule = () => {
      const next = new Date();
      next.setHours(hour, 0, 0, 0);
      if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
      this.timer = setTimeout(() => {
        this.safeRun();
        nightly?.().catch((err: unknown) => log.error(`Nightly cleanup failed: ${errorMessage(err)}`));
        this.schedule?.();
      }, next.getTime() - Date.now());
      this.timer.unref();
    };
    this.schedule();
  }

  /** After the time zone changes: 3:00 is now another moment. Does nothing before start(). */
  reschedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.schedule?.();
  }

  stop(): void {
    this.schedule = null;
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
