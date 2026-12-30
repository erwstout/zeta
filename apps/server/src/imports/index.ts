import { and, desc, eq, inArray, lt, not, notInArray } from "drizzle-orm";
import {
  IMPORT_KEEP_DAYS,
  type ImportChange,
  type ImportItem,
  type ImportJob,
  type ImportJobSummary,
  type ImportRow,
  type ImportSource,
  isNewGamesReview,
  type MatchState,
  MAX_IMPORT_ROWS,
  NEW_GAMES_LABEL,
  workingImportStatuses,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { importJobs } from "../db/schema.ts";
import type { ImageStore } from "../images.ts";
import { AppError, errorMessage } from "../errors.ts";
import type { Lookups } from "../lookups.ts";
import { NO_GAMES_HELP, type SteamOwnedGame } from "../providers/steam.ts";
import { LookupsOffError, ProviderError } from "../providers/types.ts";
import { type NewGamesOutcome, newGamesReview, rememberSteamGames, type Steam, seenSteamGames } from "../steam.ts";
import { getSetting } from "../settings.ts";
import { applyItems } from "./apply.ts";
import { LibraryIndex, type MatchOptions, matchRows, MAX_FAILED_SEARCHES } from "./match.ts";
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

const steamRow = (g: SteamOwnedGame & { title: string }): ImportRow => ({ title: g.title, platform: "PC", steamAppId: g.appId, steamMinutes: g.minutes });

const appIdsOf = (rows: ImportRow[]) => rows.flatMap((r) => (r.steamAppId != null ? [r.steamAppId] : []));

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
 * failed. Except auto-import's unsure games, which can't be started again: they go back to review, and
 * applying them again merges what was already added. Then old imports are removed.
 */
export async function cleanUpImports(db: Db, now = new Date()): Promise<{ interrupted: number; removed: number }> {
  const interrupted = await db.transaction(async (tx) => {
    const jobs = await tx
      .select({ id: importJobs.id, results: importJobs.results, source: importJobs.source, label: importJobs.label })
      .from(importJobs)
      .where(inArray(importJobs.status, workingImportStatuses))
      .all();
    let failed = 0;
    for (const job of jobs) {
      if (isNewGamesReview({ ...job, status: "review" })) {
        await tx.update(importJobs).set({ status: "review", progressDone: job.results.length }).where(eq(importJobs.id, job.id)).run();
        continue;
      }
      failed++;
      await tx
        .update(importJobs)
        // A cut-off apply may hold full rows: keep only titles.
        .set({ status: "failed", error: "Stopped by a server restart. Start the import again.", results: trimmed(job.results), finishedAt: now.toISOString() })
        .where(eq(importJobs.id, job.id))
        .run();
    }
    return failed;
  });
  return { interrupted, removed: await removeOldImports(db, now) };
}

/** Deletes imports older than IMPORT_KEEP_DAYS, except ones still working and auto-import's unsure games. At startup and nightly. */
export async function removeOldImports(db: Db, now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IMPORT_KEEP_DAYS * DAY).toISOString();
  const removed = await db
    .delete(importJobs)
    .where(and(lt(importJobs.createdAt, cutoff), notInArray(importJobs.status, workingImportStatuses), not(newGamesReview)))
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
  /** Auto-import has the slot. It lists no import until it is done. */
  private addingNew = false;

  private readonly db: Db;
  private readonly lookups: Lookups;
  private readonly images: ImageStore;
  private readonly steam: Steam;

  constructor(db: Db, lookups: Lookups, images: ImageStore, steam: Steam) {
    this.db = db;
    this.lookups = lookups;
    this.images = images;
    this.steam = steam;
    steam.addNewGames = (steamId, owned) => this.addNewSteamGames(steamId, owned);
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
      const rows: ImportRow[] = kept.map(steamRow);
      return await this.start("steam", null, notices.join(" ") || null, rows, key.steamId);
    } finally {
      release();
    }
  }

  /**
   * Adds the owned games that are new since auto-import was turned on, without asking: those that are surely
   * the same Steam app or IGDB game. The rest become an import that waits for review.
   *
   * A game is marked as seen only once its result is saved, so a failure or a restart halfway means the
   * next check tries again: what was already added is then merged with itself. Throws when Steam's ids can't
   * be looked up at all. IGDB not answering for some games is a `problem`: the others go through.
   */
  private async addNewSteamGames(steamId: string, owned: SteamOwnedGame[]): Promise<NewGamesOutcome> {
    // Null once turned off, or the account changed: then nothing is new.
    const findNew = async () => {
      const seen = await seenSteamGames(this.db, steamId);
      // A game without a name yet stays new: Steam may send one later.
      return seen ? owned.flatMap((g) => (g.title && !seen.has(g.appId) ? [{ ...g, title: g.title }] : [])) : [];
    };
    if (!(await findNew()).length) return { problem: null };
    if (this.working || this.claimed) return "busy";
    const release = this.claim();
    this.addingNew = true;
    try {
      // Again: an import that just finished may have had them.
      const rows = (await findNew()).map(steamRow);
      if (!rows.length) return { problem: null };
      const unanswered: string[] = [];
      const items = await this.match(rows, { onUnanswered: (row) => unanswered.push(row.title) });
      const done: ImportItem[] = [];
      let failedInARow = 0;
      const unsure = items.filter((it) => it.state !== "auto");
      for (const item of items.filter((it) => it.state === "auto")) {
        // Asked before each game, since each downloads its art: turned off meanwhile, no more are added.
        if (!(await seenSteamGames(this.db, steamId))) break;
        const asksIgdb = item.target.type === "igdb";
        if (asksIgdb && failedInARow >= MAX_FAILED_SEARCHES) {
          unanswered.push(item.row.title);
          continue;
        }
        try {
          const provider = await this.lookups.provider();
          done.push(...(await applyItems(this.db, [item], { source: "steam", provider, images: this.images, rethrow: true })));
          if (asksIgdb) failedInARow = 0;
        } catch (err) {
          // Lookups went off: it stays new, and the next check puts it up for review.
          if (err instanceof LookupsOffError) continue;
          if (err instanceof ProviderError) {
            failedInARow++;
            unanswered.push(item.row.title);
          }
          // Trying again wouldn't help, such as when IGDB no longer has the game.
          else unsure.push({ ...item, state: "review", target: { type: "manual" }, candidates: [], reason: `Couldn't be added: ${errorMessage(err)}` });
        }
      }
      await this.saveNewGames(steamId, done, unsure);
      log.info({ done: done.length, review: unsure.length, unanswered: unanswered.length }, "New Steam games imported");
      const [first, ...more] = unanswered;
      if (!first) return { problem: null };
      return { problem: `IGDB didn't answer about ${first}${more.length ? ` and ${more.length} more` : ""}. ZETA tries again at the next check.` };
    } finally {
      this.addingNew = false;
      release();
    }
  }

  /** Records what auto-import did as past imports, and marks those games as seen. */
  private async saveNewGames(steamId: string, done: ImportItem[], unsure: ImportItem[]): Promise<void> {
    const at = new Date().toISOString();
    const values = (items: ImportItem[]) => ({
      source: "steam" as const,
      label: NEW_GAMES_LABEL,
      // The position is how a review names an item.
      results: items.map((it, index) => ({ ...it, index })),
      counts: countStates(items),
      progressDone: items.length,
      progressTotal: items.length,
    });
    await this.db.transaction(async (tx) => {
      if (done.length) {
        const job = values(done);
        await tx
          .insert(importJobs)
          .values({ ...job, status: "done", results: trimmed(job.results), finishedAt: at })
          .run();
      }
      // Turned off meanwhile: nothing more is asked of me.
      if (!(await seenSteamGames(tx, steamId))) return;
      if (unsure.length)
        await tx
          .insert(importJobs)
          .values({ ...values(unsure), status: "review" })
          .run();
      const titles = done.flatMap((it) => (it.result?.outcome === "added" ? [it.row.title] : []));
      const appIds = appIdsOf([...done, ...unsure].map((it) => it.row));
      await rememberSteamGames(tx, steamId, appIds, titles.length ? { at, titles } : null);
    });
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

  /** Matches rows to my library and IGDB. Writes nothing. */
  private async match(rows: ImportRow[], options: Pick<MatchOptions, "onUnanswered" | "onProgress">): Promise<ImportItem[]> {
    const provider = await this.lookups.provider();
    const appIds = appIdsOf(rows);
    const steamToIgdb = provider && appIds.length ? await provider.steamGames(appIds) : new Map<number, number>();
    return matchRows(await LibraryIndex.load(this.db), rows, { provider, steamToIgdb, ...options });
  }

  /** `steamId`: whose library the rows are, for an import from Steam. A file's Steam games count for the account in use. */
  private async start(source: ImportSource, label: string | null, notice: string | null, rows: ImportRow[], steamId?: string): Promise<ImportJobSummary> {
    const row = await this.db
      .insert(importJobs)
      .values({ source, label, notice, status: "running", progressTotal: rows.length })
      .returning(summaryColumns)
      .get();
    this.run(row.id, source, async () => {
      const items = await this.match(rows, { onProgress: (done) => this.progress(row.id, done, rows.length) });
      await this.db.transaction(async (tx) => {
        const set = { status: "review" as const, results: items, counts: countStates(items), progressDone: rows.length };
        await tx.update(importJobs).set(set).where(eq(importJobs.id, row.id)).run();
        // Mine to decide on now: auto-import must not add one I skip here.
        const account = steamId ?? (await getSetting(tx, "steam"))?.steamId;
        if (account) await rememberSteamGames(tx, account, appIdsOf(rows));
      });
    });
    return toSummary(row);
  }

  /** Takes the one import slot until the step is running (then `working` holds it). */
  private claim(): () => void {
    if (this.addingNew) throw new AppError("ZETA is adding new Steam games. Try again in a moment.", 409);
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
