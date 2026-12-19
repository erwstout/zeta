import { and, desc, eq, inArray, lt, notInArray } from "drizzle-orm";
import {
  IMPORT_KEEP_DAYS, type ImportItem, type ImportJob, type ImportJobSummary, type ImportRow, type ImportSource,
  type ImportChange, MAX_IMPORT_ROWS, type MatchState, type SteamKey, type SteamStatus,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { importJobs } from "../db/schema.ts";
import type { ImageStore } from "../images.ts";
import { LibraryError } from "../library.ts";
import type { Lookups } from "../lookups.ts";
import { steamOwnedGames } from "../providers/steam.ts";
import { deleteSetting, getSetting, setSetting } from "../settings.ts";
import { applyItems } from "./apply.ts";
import { LibraryIndex, matchRows } from "./match.ts";
import { log } from "../log.ts";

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
  const interrupted = await db
    .update(importJobs)
    .set({ status: "failed", error: "Stopped by a server restart. Start the import again.", finishedAt: now.toISOString() })
    .where(inArray(importJobs.status, ["pending", "running", "applying"]))
    .returning({ id: importJobs.id, results: importJobs.results })
    .all();
  // A cut-off apply may hold full rows: keep only titles.
  for (const job of interrupted) {
    await db.update(importJobs).set({ results: trimmed(job.results as ImportItem[]) }).where(eq(importJobs.id, job.id)).run();
  }
  return { interrupted: interrupted.length, removed: await removeOldImports(db, now) };
}

/** Deletes imports older than IMPORT_KEEP_DAYS, except ones still working. At startup and nightly. */
export async function removeOldImports(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IMPORT_KEEP_DAYS * 86_400_000).toISOString();
  const removed = await db
    .delete(importJobs)
    .where(and(lt(importJobs.createdAt, cutoff), notInArray(importJobs.status, ["pending", "running", "applying"])))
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
  private readonly fetchImpl: typeof fetch;

  constructor(db: Db, lookups: Lookups, images: ImageStore, fetchImpl: typeof fetch = fetch) {
    this.db = db;
    this.lookups = lookups;
    this.images = images;
    this.fetchImpl = fetchImpl;
  }

  async list(): Promise<ImportJobSummary[]> {
    const rows = await this.db.select(summaryColumns).from(importJobs).orderBy(desc(importJobs.id)).limit(50).all();
    return rows.map(toSummary);
  }

  /** Status and progress only: cheap enough to poll. */
  async summary(id: number): Promise<ImportJobSummary> {
    const row = await this.db.select(summaryColumns).from(importJobs).where(eq(importJobs.id, id)).get();
    if (!row) throw new LibraryError("Import not found", 404);
    return toSummary(row);
  }

  async get(id: number): Promise<ImportJob> {
    const row = await this.db.select().from(importJobs).where(eq(importJobs.id, id)).get();
    if (!row) throw new LibraryError("Import not found", 404);
    return { ...toSummary(row), items: row.results as ImportItem[] };
  }

  async remove(id: number): Promise<void> {
    const job = await this.summary(id);
    if (job.status === "running" || job.status === "applying") throw new LibraryError("Wait for this import to finish", 409);
    await this.db.delete(importJobs).where(eq(importJobs.id, id)).run();
  }

  // ── Steam settings ────────────────────────────────────────────────

  async steamStatus(): Promise<SteamStatus> {
    const [key, enabled] = await Promise.all([getSetting(this.db, "steam"), getSetting(this.db, "steamEnabled")]);
    return { enabled: enabled?.enabled ?? false, configured: !!key, steamId: key?.steamId ?? null };
  }

  /** Off also removes the saved key: off means nothing of Steam's is kept. */
  async setSteamEnabled(enabled: boolean): Promise<SteamStatus> {
    await this.db.transaction(async (tx) => {
      await setSetting(tx, "steamEnabled", { enabled });
      if (!enabled) await deleteSetting(tx, "steam");
    });
    return this.steamStatus();
  }

  /** Checks the key and SteamID with Steam, then saves them. Only while Steam import is on. */
  async saveSteamKey(key: SteamKey): Promise<SteamStatus> {
    if (!(await this.steamStatus()).enabled) throw new LibraryError("Turn on Steam import first", 409);
    await steamOwnedGames(key, this.fetchImpl);
    await setSetting(this.db, "steam", key);
    return this.steamStatus();
  }

  async clearSteamKey(): Promise<SteamStatus> {
    await deleteSetting(this.db, "steam");
    return this.steamStatus();
  }

  // ── Starting and applying ─────────────────────────────────────────

  /** Reads my Steam library now, then matches it in the background. */
  async startSteam(): Promise<ImportJobSummary> {
    const [status, key] = await Promise.all([this.steamStatus(), getSetting(this.db, "steam")]);
    if (!status.enabled) throw new LibraryError("Steam import is off. Turn it on in Settings.", 409);
    if (!key) throw new LibraryError("Add your Steam key and SteamID in Settings first", 409);
    const release = this.claim();
    try {
      const owned = await steamOwnedGames(key, this.fetchImpl);
      if (!owned.length) throw new LibraryError("Your Steam library is empty", 400);
      // Very large libraries: take the most played games and say so.
      const kept = owned.length > MAX_IMPORT_ROWS ? [...owned].sort((a, b) => b.minutes - a.minutes).slice(0, MAX_IMPORT_ROWS) : owned;
      const notice =
        kept.length < owned.length
          ? `Your Steam library has ${owned.length.toLocaleString("en-US")} games. This import has the ${MAX_IMPORT_ROWS.toLocaleString("en-US")} you played most.`
          : null;
      const rows: ImportRow[] = kept.map((g) => ({ title: g.title, platform: "PC", steamAppId: g.appId, steamMinutes: g.minutes }));
      return await this.start("steam", null, notice, rows);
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
      if (!row) throw new LibraryError("Import not found", 404);
      if (row.status !== "review") throw new LibraryError("This import can't be changed now", 409);
      const items = [...(row.results as ImportItem[])];
      const changed = new Map<number, ImportItem>();
      for (const { index, target, status } of changes) {
        const item = items[index];
        if (!item) throw new LibraryError(`No game at position ${index}`, 400);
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
        const row = await tx.select({ ...summaryColumns, results: importJobs.results }).from(importJobs).where(eq(importJobs.id, id)).get();
        if (!row) throw new LibraryError("Import not found", 404);
        if (row.status !== "review") throw new LibraryError("This import isn't waiting for review", 409);
        const { results, ...rest } = row;
        const list = results as ImportItem[];
        const set = { status: "applying" as const, progressDone: 0, progressTotal: list.length };
        await tx.update(importJobs).set(set).where(eq(importJobs.id, id)).run();
        return { job: toSummary({ ...rest, ...set }), items: list };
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
    if (this.working || this.claimed) throw new LibraryError("Another import is running. Wait for it to finish.", 409);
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
        log.error(`Import ${id} (${source}) failed:`, (err as Error).message);
        await this.failed(id, (err as Error).message).catch(() => {});
      } finally {
        this.working = null;
      }
    })();
  }

  /** Marks the job failed, keeping only titles and outcomes. */
  private async failed(id: number, error: string) {
    const row = await this.db.select({ results: importJobs.results }).from(importJobs).where(eq(importJobs.id, id)).get();
    await this.update(id, { status: "failed", error, results: trimmed((row?.results ?? []) as ImportItem[]), finishedAt: new Date().toISOString() });
  }

  private async progress(id: number, done: number, total: number) {
    if (done % PROGRESS_EVERY === 0 || done === total) await this.update(id, { progressDone: done });
  }

  private async update(id: number, set: Partial<typeof importJobs.$inferInsert>) {
    await this.db.update(importJobs).set(set).where(eq(importJobs.id, id)).run();
  }
}
