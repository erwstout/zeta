import { and, desc, eq, inArray, lt, notInArray } from "drizzle-orm";
import {
  IMPORT_KEEP_DAYS,
  type ImportChange,
  type ImportItem,
  type ImportJob,
  type ImportJobSummary,
  type ImportRow,
  type ImportSource,
  type MatchState,
  MAX_IMPORT_ROWS,
  workingImportStatuses,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { importJobs } from "../db/schema.ts";
import type { ImageStore } from "../images.ts";
import { AppError, errorMessage } from "../errors.ts";
import type { Lookups } from "../lookups.ts";
import { NO_GAMES_HELP } from "../providers/steam.ts";
import { LookupsOffError } from "../providers/types.ts";
import type { Steam } from "../steam.ts";
import { applyItems } from "./apply.ts";
import { LibraryIndex, matchRows } from "./match.ts";
import { log } from "../log.ts";
import { DAY } from "../time.ts";

/** Write progress to the database at most this often (rows). */
const PROGRESS_EVERY = 10;

type JobRow = typeof importJobs.$inferSelect;

/** Every column but the (possibly large) results. */
const summaryColumns = {
  id: importJobs.id,
  source: importJobs.source,
  status: importJobs.status,
  label: importJobs.label,
  error: importJobs.error,
  notice: importJobs.notice,
  progressDone: importJobs.progressDone,
  progressTotal: importJobs.progressTotal,
  counts: importJobs.counts,
  createdAt: importJobs.createdAt,
  finishedAt: importJobs.finishedAt,
};

const countStates = (items: ImportItem[]) => {
  const out: Record<MatchState, number> = { auto: 0, review: 0, notFound: 0 };
  for (const it of items) out[it.state]++;
  return out;
};

function toSummary(row: Omit<JobRow, "results">): ImportJobSummary {
  return {
    id: row.id,
    source: row.source,
    status: row.status,
    label: row.label,
    error: row.error,
    notice: row.notice,
    progress: { done: row.progressDone, total: row.progressTotal },
    counts: row.counts,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  };
}

/** Most Steam app ids listed in a notice. */
const MAX_LISTED_APPS = 10;

/**
 * Says which games Steam sent that can't be imported, or null when all can.
 * One per game: its app id, which lets me look it up on Steam, or null when Steam didn't send a usable one.
 */
function leftOutNotice(leftOut: (number | null)[]): string | null {
  if (!leftOut.length) return null;
  const [games, them] = leftOut.length === 1 ? ["1 game was", "it"] : [`${leftOut.length.toLocaleString("en-US")} games were`, "them"];
  const text = `${games} left out because Steam didn't send enough about ${them}.`;
  const apps = leftOut.filter((id) => id !== null);
  if (!apps.length) return text;
  const listed = apps.slice(0, MAX_LISTED_APPS).join(", ");
  const more = apps.length > MAX_LISTED_APPS ? ` and ${apps.length - MAX_LISTED_APPS} more` : "";
  return `${text} Look up these app ids on Steam to add them by hand: ${listed}${more}.`;
}

/**
 * Once applied, an import keeps only what its results screen shows: titles
 * and outcomes. Notes, ratings, dates and playtime stay in the library only.
 */
const trimmed = (items: ImportItem[]): ImportItem[] =>
  items.map((it) => ({ index: it.index, row: { title: it.row.title }, state: it.state, reason: null, target: it.target, candidates: [], result: it.result }));

/**
 * At startup: an import cut off by a restart can't resume, so it is marked
 * failed. Then old imports are removed.
 */
export async function cleanUpImports(db: Db, now = new Date()): Promise<{ interrupted: number; removed: number }> {
  const interrupted = await db.transaction(async (tx) => {
    const jobs = await tx
      .select({ id: importJobs.id, results: importJobs.results })
      .from(importJobs)
      .where(inArray(importJobs.status, workingImportStatuses))
      .all();
    for (const job of jobs) {
      await tx
        .update(importJobs)
        // A cut-off apply may hold full rows: keep only titles.
        .set({ status: "failed", error: "Stopped by a server restart. Start the import again.", results: trimmed(job.results), finishedAt: now.toISOString() })
        .where(eq(importJobs.id, job.id))
        .run();
    }
    return jobs.length;
  });
  return { interrupted, removed: await removeOldImports(db, now) };
}

/** Deletes imports older than IMPORT_KEEP_DAYS, except ones still working. At startup and nightly. */
export async function removeOldImports(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IMPORT_KEEP_DAYS * DAY).toISOString();
  const removed = await db
    .delete(importJobs)
    .where(and(lt(importJobs.createdAt, cutoff), notInArray(importJobs.status, workingImportStatuses)))
    .returning({ id: importJobs.id })
    .all();
  return removed.length;
}

/**
 * Imports: match in the background, wait for review, then apply in the
 * background. One import runs at a time; the server keeps no state between
 * steps but the import_jobs row, so a review survives a restart.
 */
export class Imports {
  /** The job step working now, if any. */
  private working: Promise<void> | null = null;
  /** A start or apply is being set up (it may still call Steam). */
  private claimed = false;

  private readonly db: Db;
  private readonly lookups: Lookups;
  private readonly images: ImageStore;
  private readonly steam: Steam;

  constructor(db: Db, lookups: Lookups, images: ImageStore, steam: Steam) {
    this.db = db;
    this.lookups = lookups;
    this.images = images;
    this.steam = steam;
  }

  async list(): Promise<ImportJobSummary[]> {
    const rows = await this.db.select(summaryColumns).from(importJobs).orderBy(desc(importJobs.id)).limit(50).all();
    return rows.map(toSummary);
  }

  /** Status and progress only: cheap enough to poll. */
  async summary(id: number): Promise<ImportJobSummary> {
    const row = await this.db.select(summaryColumns).from(importJobs).where(eq(importJobs.id, id)).get();
    if (!row) throw new AppError("Import not found", 404);
    return toSummary(row);
  }

  async get(id: number): Promise<ImportJob> {
    const row = await this.db.select().from(importJobs).where(eq(importJobs.id, id)).get();
    if (!row) throw new AppError("Import not found", 404);
    return { ...toSummary(row), items: row.results };
  }

  async remove(id: number): Promise<void> {
    // Checked by the delete itself: an apply starting at the same moment can't lose its import.
    const gone = await this.db
      .delete(importJobs)
      .where(and(eq(importJobs.id, id), notInArray(importJobs.status, workingImportStatuses)))
      .returning({ id: importJobs.id })
      .get();
    if (gone) return;
    await this.summary(id); // 404 when there's no such import
    throw new AppError("Wait for this import to finish", 409);
  }

  // ── Starting and applying ─────────────────────────────────────────

  /** Reads my Steam library now, then matches it in the background. */
  async startSteam(): Promise<ImportJobSummary> {
    const key = await this.steam.requireKey();
    const release = this.claim();
    try {
      // A row needs a title, so a game without a name is left out.
      const { games, unreadable } = await this.steam.ownedGames(key);
      const owned = games.flatMap((g) => (g.title ? [{ ...g, title: g.title }] : []));
      const leftOut = leftOutNotice([...games.flatMap((g) => (g.title ? [] : [g.appId])), ...unreadable]);
      // Steam did send games when some were left out: then the key and privacy settings are fine.
      if (!owned.length) throw new AppError(leftOut ?? `Steam sent no games to import. ${NO_GAMES_HELP}`, 400);
      // Very large libraries: take the most played games and say so.
      const kept = owned.length > MAX_IMPORT_ROWS ? [...owned].sort((a, b) => b.minutes - a.minutes).slice(0, MAX_IMPORT_ROWS) : owned;
      const notices: string[] = [];
      if (kept.length < owned.length) {
        notices.push(
          `Your Steam library has ${owned.length.toLocaleString("en-US")} games. This import has the ${MAX_IMPORT_ROWS.toLocaleString("en-US")} you played most.`,
        );
      }
      if (leftOut) notices.push(leftOut);
      const rows: ImportRow[] = kept.map((g) => ({ title: g.title, platform: "PC", steamAppId: g.appId, steamMinutes: g.minutes }));
      return await this.start("steam", null, notices.join(" ") || null, rows);
    } finally {
      release();
    }
  }

  /** Matches rows read from a file, in the background. */
  async startFile(source: Exclude<ImportSource, "steam">, label: string, notice: string | null, rows: ImportRow[]): Promise<ImportJobSummary> {
    const release = this.claim();
    try {
      return await this.start(source, label.slice(0, 200), notice, rows);
    } finally {
      release();
    }
  }

  /**
   * Changes what happens to some items. Only while the import waits for
   * review. Read and write happen in one transaction, so two quick choices
   * can't overwrite each other, and none can land after apply has started.
   * Returns only the changed items.
   */
  async choose(id: number, changes: ImportChange[]): Promise<{ items: ImportItem[] }> {
    return this.db.transaction(async (tx) => {
      const row = await tx.select({ status: importJobs.status, results: importJobs.results }).from(importJobs).where(eq(importJobs.id, id)).get();
      if (!row) throw new AppError("Import not found", 404);
      if (row.status !== "review") throw new AppError("This import can't be changed now", 409);
      const items = [...row.results];
      const changed = new Map<number, ImportItem>();
      for (const { index, target, status } of changes) {
        const item = items[index];
        if (!item) throw new AppError(`No game at position ${index}`, 400);
        items[index] = { ...item, ...(target && { target }), ...(status && { row: { ...item.row, status } }) };
        changed.set(index, items[index]);
      }
      await tx.update(importJobs).set({ results: items }).where(eq(importJobs.id, id)).run();
      return { items: [...changed.values()] };
    });
  }

  /** Adds and merges the games as chosen, in the background. */
  async apply(id: number): Promise<ImportJobSummary> {
    const release = this.claim();
    try {
      // Read before the switch: if this throws, the import stays in review.
      const provider = await this.lookups.provider();
      // Status check and switch to "applying" in one transaction: after it,
      // no choice can change the items being applied. Nothing that can
      // throw runs between the switch and the background step.
      const { job, items } = await this.db.transaction(async (tx) => {
        const row = await tx
          .select({ ...summaryColumns, results: importJobs.results })
          .from(importJobs)
          .where(eq(importJobs.id, id))
          .get();
        if (!row) throw new AppError("Import not found", 404);
        if (row.status !== "review") throw new AppError("This import isn't waiting for review", 409);
        const { results, ...rest } = row;
        // Those games would all fail, and their matches would be gone: stay in review instead.
        if (!provider && results.some((r) => r.target.type === "igdb")) throw new LookupsOffError();
        const set = { status: "applying" as const, progressDone: 0, progressTotal: results.length };
        await tx.update(importJobs).set(set).where(eq(importJobs.id, id)).run();
        return { job: toSummary({ ...rest, ...set }), items: results };
      });
      this.run(id, job.source, async () => {
        const applied = await applyItems(this.db, items, {
          source: job.source,
          provider,
          images: this.images,
          onProgress: (done) => this.progress(id, done, items.length),
        });
        await this.update(id, { status: "done", results: trimmed(applied), progressDone: applied.length, finishedAt: new Date().toISOString() });
      });
      return job;
    } finally {
      release();
    }
  }

  private async start(source: ImportSource, label: string | null, notice: string | null, rows: ImportRow[]): Promise<ImportJobSummary> {
    const row = await this.db
      .insert(importJobs)
      .values({ source, label, notice, status: "running", progressTotal: rows.length })
      .returning(summaryColumns)
      .get();
    this.run(row.id, source, async () => {
      const provider = await this.lookups.provider();
      const appIds = rows.flatMap((r) => (r.steamAppId != null ? [r.steamAppId] : []));
      const steamToIgdb = provider && appIds.length ? await provider.steamGames(appIds) : new Map<number, number>();
      const library = await LibraryIndex.load(this.db);
      const items = await matchRows(library, rows, {
        provider,
        steamToIgdb,
        onProgress: (done) => this.progress(row.id, done, rows.length),
      });
      await this.update(row.id, { status: "review", results: items, counts: countStates(items), progressDone: rows.length });
    });
    return toSummary(row);
  }

  /** Takes the one import slot until the step is running (then `working` holds it). */
  private claim(): () => void {
    if (this.working || this.claimed) throw new AppError("Another import is running. Wait for it to finish.", 409);
    this.claimed = true;
    return () => {
      this.claimed = false;
    };
  }

  /** Runs a job step in the background; an error fails the job with its message. */
  private run(id: number, source: ImportSource, step: () => Promise<void>) {
    this.working = (async () => {
      try {
        await step();
      } catch (err) {
        // The message only: rows and keys never go to the log.
        log.error({ err, importId: id, source }, "Import failed");
        await this.failed(id, errorMessage(err)).catch((e: unknown) => log.error({ err: e, importId: id }, "Couldn't mark the import failed"));
      } finally {
        this.working = null;
      }
    })();
  }

  /** Marks the job failed, keeping only titles and outcomes. */
  private async failed(id: number, error: string) {
    const row = await this.db.select({ results: importJobs.results }).from(importJobs).where(eq(importJobs.id, id)).get();
    await this.update(id, { status: "failed", error, results: trimmed(row?.results ?? []), finishedAt: new Date().toISOString() });
  }

  private async progress(id: number, done: number, total: number) {
    if (done % PROGRESS_EVERY === 0 || done === total) await this.update(id, { progressDone: done });
  }

  private async update(id: number, set: Partial<typeof importJobs.$inferInsert>) {
    await this.db.update(importJobs).set(set).where(eq(importJobs.id, id)).run();
  }
}
