import { desc, eq, inArray } from "drizzle-orm";
import type {
  ImportItem, ImportJob, ImportJobSummary, ImportRow, ImportSource, ImportTarget, MatchState, SteamKey, SteamStatus,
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

/** Write progress to the database at most this often (rows). */
const PROGRESS_EVERY = 10;

type JobRow = typeof importJobs.$inferSelect;

const counts = (items: ImportItem[]) => {
  const out: Record<MatchState, number> = { auto: 0, review: 0, notFound: 0 };
  for (const it of items) out[it.state]++;
  return out;
};

function toSummary(row: JobRow): ImportJobSummary {
  return {
    id: row.id,
    source: row.source,
    status: row.status,
    label: row.label,
    error: row.error,
    progress: { done: row.progressDone, total: row.progressTotal },
    counts: counts(row.results as ImportItem[]),
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
  };
}

/** At startup: an import cut off by a restart can't resume, so it is marked failed. */
export async function failInterruptedImports(db: Db): Promise<number> {
  const rows = await db
    .update(importJobs)
    .set({ status: "failed", error: "Stopped by a server restart. Start the import again.", finishedAt: new Date().toISOString() })
    .where(inArray(importJobs.status, ["pending", "running", "applying"]))
    .returning({ id: importJobs.id })
    .all();
  return rows.length;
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

  constructor(
    private readonly db: Db,
    private readonly lookups: Lookups,
    private readonly images: ImageStore,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async list(): Promise<ImportJobSummary[]> {
    const rows = await this.db.select().from(importJobs).orderBy(desc(importJobs.id)).limit(50).all();
    return rows.map(toSummary);
  }

  async get(id: number): Promise<ImportJob> {
    const row = await this.db.select().from(importJobs).where(eq(importJobs.id, id)).get();
    if (!row) throw new LibraryError("Import not found", 404);
    return { ...toSummary(row), items: row.results as ImportItem[] };
  }

  async remove(id: number): Promise<void> {
    const job = await this.get(id);
    if (job.status === "running" || job.status === "applying") throw new LibraryError("Wait for this import to finish", 409);
    await this.db.delete(importJobs).where(eq(importJobs.id, id)).run();
  }

  // ── Steam settings ────────────────────────────────────────────────

  async steamStatus(): Promise<SteamStatus> {
    const [key, enabled] = await Promise.all([getSetting(this.db, "steam"), getSetting(this.db, "steamEnabled")]);
    return { enabled: enabled?.enabled ?? false, configured: !!key, steamId: key?.steamId ?? null };
  }

  async setSteamEnabled(enabled: boolean): Promise<SteamStatus> {
    await setSetting(this.db, "steamEnabled", { enabled });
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
      const rows: ImportRow[] = owned.map((g) => ({ title: g.title, platform: "PC", steamAppId: g.appId, steamMinutes: g.minutes }));
      return await this.start("steam", null, rows);
    } finally {
      release();
    }
  }

  /** Matches rows read from a file, in the background. */
  async startFile(source: Exclude<ImportSource, "steam">, label: string, rows: ImportRow[]): Promise<ImportJobSummary> {
    const release = this.claim();
    try {
      return await this.start(source, label.slice(0, 200), rows);
    } finally {
      release();
    }
  }

  /** Changes what happens to some items. Only while the import waits for review. */
  async choose(id: number, targets: { index: number; target: ImportTarget }[]): Promise<ImportJob> {
    const job = await this.get(id);
    if (job.status !== "review") throw new LibraryError("This import can't be changed now", 409);
    const items = [...job.items];
    for (const { index, target } of targets) {
      const item = items[index];
      if (!item) throw new LibraryError(`No game at position ${index}`, 400);
      items[index] = { ...item, target };
    }
    await this.db.update(importJobs).set({ results: items }).where(eq(importJobs.id, id)).run();
    return { ...job, items };
  }

  /** Adds and merges the games as chosen, in the background. */
  async apply(id: number): Promise<ImportJobSummary> {
    const release = this.claim();
    try {
      return await this.startApply(id);
    } finally {
      release();
    }
  }

  private async startApply(id: number): Promise<ImportJobSummary> {
    const job = await this.get(id);
    if (job.status !== "review") throw new LibraryError("This import isn't waiting for review", 409);
    // Checked once: the targets must point at games that exist and at IGDB only while lookups are on.
    const provider = await this.lookups.provider();
    await this.update(id, { status: "applying", progressDone: 0, progressTotal: job.items.length });
    this.run(id, async () => {
      const items = await applyItems(this.db, job.items, {
        source: job.source,
        provider,
        images: this.images,
        onProgress: (done) => this.progress(id, done, job.items.length),
      });
      await this.update(id, { status: "done", results: items, progressDone: items.length, finishedAt: new Date().toISOString() });
    });
    return toSummary((await this.db.select().from(importJobs).where(eq(importJobs.id, id)).get())!);
  }

  private async start(source: ImportSource, label: string | null, rows: ImportRow[]): Promise<ImportJobSummary> {
    const row = await this.db
      .insert(importJobs)
      .values({ source, label, status: "running", progressTotal: rows.length })
      .returning()
      .get();
    this.run(row.id, async () => {
      const provider = await this.lookups.provider();
      const appIds = rows.flatMap((r) => (r.steamAppId != null ? [r.steamAppId] : []));
      const steamToIgdb = provider && appIds.length ? await provider.steamGames(appIds) : new Map<number, number>();
      const library = await LibraryIndex.load(this.db);
      const items = await matchRows(library, rows, {
        provider,
        steamToIgdb,
        onProgress: (done) => this.progress(row.id, done, rows.length),
      });
      await this.update(row.id, { status: "review", results: items, progressDone: rows.length });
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
  private run(id: number, step: () => Promise<void>) {
    this.working = (async () => {
      try {
        await step();
      } catch (err) {
        console.error(`Import ${id} failed:`, (err as Error).message);
        await this.update(id, { status: "failed", error: (err as Error).message, finishedAt: new Date().toISOString() }).catch(() => {});
      } finally {
        this.working = null;
      }
    })();
  }

  private async progress(id: number, done: number, total: number) {
    if (done % PROGRESS_EVERY === 0 || done === total) await this.update(id, { progressDone: done });
  }

  private async update(id: number, set: Partial<typeof importJobs.$inferInsert>) {
    await this.db.update(importJobs).set(set).where(eq(importJobs.id, id)).run();
  }
}
