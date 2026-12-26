import { asc, count, desc, eq, isNotNull } from "drizzle-orm";
import {
  DISCOVER_MIN_RATED,
  type DiscoverBrowse,
  type DiscoverBrowseQuery,
  discoverBrowseSchema,
  type DiscoverRow,
  type DiscoverRowId,
  type DiscoverState,
  type HiddenPick,
  type HidePick,
  parsePickKey,
  type PickKey,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { discoverHidden, discoverPicks, discoverPool, games, libraryEntries } from "../db/schema.ts";
import { AppError, errorMessage } from "../errors.ts";
import { providerImageUrl } from "../images.ts";
import { log } from "../log.ts";
import { type GameProvider, LookupsOffError } from "../providers/types.ts";
import { deleteSetting, getSetting, hidesVersions, setSetting } from "../settings.ts";
import { DAY, HOUR, MINUTE } from "../time.ts";
import type { ArtCache, ArtRef } from "./artCache.ts";
import { BacklogRow, backlogByTaste } from "./backlog.ts";
import { type BrowseItem, browseItems, storedPick } from "./browse.ts";
import { genreHides as countGenreHides, loadLibrary, showsTaste, suggestable, updateLibraryMeta } from "./library.ts";
import { buildProfile, isReleased } from "./score.ts";
import { type Scored, suggest, type Suggestions } from "./suggest.ts";

/** New-game picks are worked out again after this. */
const REFRESH_EVERY_MS = DAY;
/** After a failed refresh, opening Discover retries no sooner than this. */
const RETRY_AFTER_MS = 15 * MINUTE;
/** Shown when a refresh failed for a reason that says nothing to the person, like a database error. */
const REFRESH_FAILED = "Something went wrong in ZETA. It will try again by itself, and its log has the details.";
/** Pool rows are inserted in chunks of this many. */
const INSERT_CHUNK = 100;
/** Heroes cached at refresh: the overall best this many, plus the best of each genre and each year. */
const HERO_TOP = 10;

const rowTitles: Record<DiscoverRowId, string> = {
  backlog: "From your backlog",
  forYou: "Made for you",
  loved: "Because you loved…",
  series: "Series and studios",
};

/** Where Discover's games come from. Null when lookups are off or no key is saved. */
export type ProviderSource = () => Promise<GameProvider | null>;

/**
 * Discover: picks from my own library, worked out on the server.
 *
 * The backlog row is drawn once a day from local data. The other rows
 * suggest new games from IGDB and are worked out on a refresh (daily, and on
 * demand), then stored.
 *
 * What IGDB sees: ids of games in my library and, while those are hidden, of
 * their other versions (originals, remasters, remakes), the similar games and series
 * of every game I played (sorted, unranked), and two fixed lists that are the
 * same for everyone (popular games; recent and upcoming games). My ratings,
 * favorites, taste profile, top genres and favorite studios never go out:
 * every pick is chosen and scored here (suggest.ts).
 *
 * One thing can still be guessed from: the wide art for the best matches.
 * It is too big to keep for the whole pool, so IGDB's image servers can see
 * which images this server fetched (no key or name goes with those requests).
 */
export class Discover {
  private running: Promise<void> | null = null;
  /** Library details being brought up to date outside a refresh. */
  private updatingDetails: Promise<void> | null = null;
  /** A refresh was asked for while one ran: run once more, so the newest data counts. */
  private again = false;
  private lastError: string | null = null;
  private lastFailedAt: number | null = null;

  private readonly backlogRow = new BacklogRow();
  private readonly db: Db;
  private readonly provider: ProviderSource;
  private readonly lookupsAvailable: () => Promise<boolean>;
  private readonly now: () => Date;
  private readonly art: ArtCache | null;
  private warming: Promise<void> | null = null;
  /** A warm was asked for while one ran: run once more, with the newest pool. */
  private warmAgain = false;

  constructor(
    db: Db,
    provider: ProviderSource,
    lookupsAvailable: () => Promise<boolean>,
    now: () => Date = () => new Date(),
    /** Where the pool's art is kept. Null: covers are linked as they are (tests). */
    art: ArtCache | null = null,
  ) {
    this.db = db;
    this.provider = provider;
    this.lookupsAvailable = lookupsAvailable;
    this.now = now;
    this.art = art;
  }

  /** Checks once soon after startup, then every hour, and refreshes picks older than a day. */
  start(firstCheckMs = 60_000): void {
    const check = () => {
      this.refreshIfStale()
        .catch((err: unknown) => log.error(`Discover refresh failed: ${errorMessage(err)}`))
        // Also catches up on art a restart or failed download left out (cheap when nothing is missing).
        .then(() => (this.running ? undefined : this.warmArtInBackground()));
    };
    setTimeout(check, firstCheckMs).unref();
    setInterval(check, HOUR).unref();
  }

  /**
   * Refreshes when lookups are on, enough games are rated, and picks are over
   * a day old (or never made). Otherwise only brings library games' details up
   * to date: their pages show some of them, with or without Discover.
   */
  async refreshIfStale(): Promise<void> {
    if (this.running || !(await this.lookupsAvailable())) return;
    const last = await getSetting(this.db, "discoverRefreshedAt");
    const fresh = last && this.now().getTime() - Date.parse(last.at) < REFRESH_EVERY_MS;
    if (!fresh && (await this.ratedCount()) >= DISCOVER_MIN_RATED) return this.refresh();
    await this.updateDetails();
  }

  /** Brings library games' details up to date. A failure is only logged: the next check tries again. */
  private async updateDetails(): Promise<void> {
    const provider = await this.provider();
    // A refresh started meanwhile updates them itself.
    if (!provider || this.running || this.updatingDetails) return;
    this.updatingDetails = updateLibraryMeta(this.db, provider, this.now())
      .catch((err: unknown) => {
        // Lookups went off halfway: nothing failed.
        if (!(err instanceof LookupsOffError)) log.error(`Updating game details from IGDB failed: ${errorMessage(err)}`);
      })
      .finally(() => {
        this.updatingDetails = null;
      });
    await this.updatingDetails;
  }

  /**
   * Works out new-game picks now. Asked for while one runs, that run is
   * joined and then runs once more, since it may have read older data (e.g.
   * before a hide).
   */
  refresh(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.doRefresh();
        } while (this.again);
        // If a run fails, a rerun asked for meanwhile is dropped: the next retry covers it.
        this.lastError = null;
        this.lastFailedAt = null;
        this.warmArtInBackground();
      } catch (err) {
        // Lookups went off halfway: nothing failed, and turning them on again starts afresh.
        if (err instanceof LookupsOffError) return;
        // Only errors written for people are shown. Anything else is ours to fix, and is in the log.
        this.lastError = err instanceof AppError ? err.message : REFRESH_FAILED;
        this.lastFailedAt = this.now().getTime();
        throw err;
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /**
   * Downloads the art the pool shows (every cover, and heroes for the best
   * picks) and drops art no longer shown. Runs after each refresh, so
   * browsing filters later fetches nothing from IGDB.
   */
  warmArt(): Promise<void> {
    if (this.warming) {
      this.warmAgain = true;
      return this.warming;
    }
    this.warming = (async () => {
      try {
        do {
          this.warmAgain = false;
          await this.doWarmArt();
        } while (this.warmAgain);
      } catch (err) {
        log.error(`Discover art caching failed: ${errorMessage(err)}`);
      } finally {
        this.warming = null;
      }
    })();
    return this.warming;
  }

  private async doWarmArt(): Promise<void> {
    const provider = await this.provider();
    if (!provider || !this.art) return;
    const [pool, picks, library, hiddenRows, hideVersions] = await Promise.all([
      this.db
        .select({
          igdbId: discoverPool.igdbId,
          title: discoverPool.title,
          cover: discoverPool.coverImageId,
          hero: discoverPool.heroImageId,
          releaseYear: discoverPool.releaseYear,
          genres: discoverPool.genres,
        })
        .from(discoverPool)
        .orderBy(desc(discoverPool.score), asc(discoverPool.igdbId))
        .all(),
      this.db.select({ cover: discoverPicks.coverImageId }).from(discoverPicks).all(),
      loadLibrary(this.db),
      this.db.select({ key: discoverHidden.key }).from(discoverHidden).all(),
      hidesVersions(this.db),
    ]);
    // Heroes go to games browse can still lead with: not owned, not hidden.
    const shown = pool.filter(suggestable(library, new Set(hiddenRows.map((h) => h.key)), hideVersions));
    const wanted: ArtRef[] = [];
    for (const p of [...pool, ...picks]) if (p.cover) wanted.push({ size: "cover", imageId: p.cover });
    const heroes = new Set<string>();
    const seen = new Set<string>();
    for (const [i, p] of shown.entries()) {
      if (!p.hero) continue;
      const groups = [`year:${p.releaseYear}`, ...p.genres.map((g) => `genre:${g}`)];
      if (i < HERO_TOP || groups.some((g) => !seen.has(g))) heroes.add(p.hero);
      for (const g of groups) seen.add(g);
    }
    for (const imageId of heroes) wanted.push({ size: "hero", imageId });
    await this.art.warm(provider, wanted);
  }

  private warmArtInBackground(): void {
    if (this.art) void this.warmArt();
  }

  /** Starts a refresh without waiting. Errors show in the state. */
  refreshInBackground(): void {
    this.refresh().catch((err: unknown) => log.error(`Discover refresh failed: ${errorMessage(err)}`));
  }

  /** What the Discover screen and browse both start from: my library, hides, taste and settings. */
  private async context() {
    const [library, hiddenRows, unreleased, hideVersions, refreshed, lookups] = await Promise.all([
      loadLibrary(this.db),
      this.db.select().from(discoverHidden).all(),
      getSetting(this.db, "discoverUnreleased"),
      hidesVersions(this.db),
      getSetting(this.db, "discoverRefreshedAt"),
      this.lookupsAvailable(),
    ]);
    const hidden = new Set(hiddenRows.map((h) => h.key));
    const genreHides = countGenreHides(hiddenRows);
    const profile = buildProfile(library, genreHides);
    const rated = library.filter((g) => g.rating != null).length;
    return { library, hidden, profile, genreHides, rated, showUnreleased: unreleased?.enabled ?? true, hideVersions, refreshed, lookups };
  }

  /** The Discover screen. Starts the first refresh when there are no picks yet. */
  async state(): Promise<DiscoverState> {
    const { library, hidden, profile, genreHides, rated, showUnreleased, hideVersions, refreshed, lookups } = await this.context();

    const rows: DiscoverRow[] = [];
    let coversMissing = false;
    const playedProfile = buildProfile(library.filter(showsTaste), genreHides);
    const backlog = this.backlogRow.picks({ library, profile, playedProfile, genreHides, hidden }, this.now());
    if (backlog.length) rows.push({ id: "backlog", title: rowTitles.backlog, picks: backlog });

    const canSuggest = lookups && rated >= DISCOVER_MIN_RATED;
    if (canSuggest) {
      const canSuggestGame = suggestable(library, hidden, hideVersions);
      const nowSec = this.now().getTime() / 1000;
      const stored = await this.db.select().from(discoverPicks).orderBy(asc(discoverPicks.row), asc(discoverPicks.position)).all();
      for (const id of ["forYou", "loved", "series"] as const) {
        const picks = stored
          .filter((p) => p.row === id && canSuggestGame(p))
          .filter((p) => showUnreleased || isReleased(p, nowSec))
          .map((p) => {
            // Until the cover is on disk there is none: linking it would have IGDB's image servers asked for just the picks.
            const coverImageId = this.cachedArt("cover", p.coverImageId);
            if (coverImageId !== p.coverImageId) coversMissing = true;
            return storedPick({ ...p, coverImageId }, isReleased(p, nowSec));
          });
        if (picks.length) rows.push({ id, title: rowTitles[id], picks });
      }
      // First visit: work picks out now. After a failure, wait before trying
      // again (the page polls while refreshing); the hourly check and the
      // Refresh button still retry.
      const recentlyFailed = this.lastFailedAt != null && this.now().getTime() - this.lastFailedAt < RETRY_AFTER_MS;
      if (!refreshed && !this.running && !recentlyFailed) this.refreshInBackground();
    }

    return {
      rows,
      // With lookups off, there are no picks these say anything about.
      refreshedAt: (lookups && refreshed?.at) || null,
      // Still at it while covers download, so the page keeps asking until they show.
      refreshing: lookups && (this.running !== null || (coversMissing && this.warming !== null)),
      error: lookups ? this.lastError : null,
      lookups,
      rated,
      ratedNeeded: DISCOVER_MIN_RATED,
    };
  }

  /**
   * Discover filtered by release date and genre. Searches the pool the last
   * refresh stored, plus my backlog, here on the server: the filter never
   * goes to IGDB. Counts per choice come back too, so the pickers only offer
   * choices that have picks.
   */
  async browse(query: DiscoverBrowseQuery): Promise<DiscoverBrowse> {
    const q = discoverBrowseSchema.parse(query);
    const { library, hidden, profile, rated, showUnreleased, hideVersions, refreshed, lookups } = await this.context();
    const now = this.now();

    const items: BrowseItem[] = [];
    if (lookups && rated >= DISCOVER_MIN_RATED) {
      const canSuggest = suggestable(library, hidden, hideVersions);
      const stored = await this.db.select().from(discoverPool).orderBy(desc(discoverPool.score), asc(discoverPool.igdbId)).all();
      for (const p of stored) {
        if (!canSuggest(p)) continue;
        const released = isReleased(p, now.getTime() / 1000);
        if (!released && !showUnreleased) continue;
        const pick = storedPick({ ...p, coverImageId: this.cachedArt("cover", p.coverImageId) }, released);
        items.push({
          kind: "new",
          pick: { ...pick, heroUrl: providerImageUrl("hero", this.cachedArt("hero", p.heroImageId)) },
          date: p.releaseDate,
          year: p.releaseYear,
          released,
        });
      }
    }
    const releaseDays = new Map(library.map((g) => [g.entryId, g.releasedOn]));
    for (const pick of backlogByTaste(library, profile, hidden, now)) {
      const year = pick.releaseYear;
      const day = pick.entryId != null ? releaseDays.get(pick.entryId) : null;
      const date = day ? Date.parse(day) / 1000 : null;
      // With only a year, a later one isn't out yet.
      const released = date != null ? date * 1000 <= now.getTime() : year == null || year <= now.getUTCFullYear();
      items.push({ kind: "backlog", pick, date, year, released });
    }

    return {
      ...browseItems(items, { released: q.released ?? null, genre: q.genre ?? null, limit: q.limit, showUnreleased, now }),
      refreshedAt: (lookups && refreshed?.at) || null,
      refreshing: lookups && this.running !== null,
      lookups,
      rated,
      ratedNeeded: DISCOVER_MIN_RATED,
    };
  }

  /** The image if it can be linked. With a cache, only art already on disk: browsing never makes the server ask IGDB for an image. */
  private cachedArt(size: ArtRef["size"], imageId: string | null): string | null {
    return imageId && (!this.art || this.art.has(size, imageId)) ? imageId : null;
  }

  /** Hides a pick for good (until restored). Hiding a genre refreshes the new-game picks so it counts at once; the backlog row reads hides on each request. */
  async hide(input: HidePick): Promise<HiddenPick> {
    const title = await this.pickTitle(input.key);
    if (!title) throw new AppError("That pick is gone. Refresh Discover.", 404);
    const values = { key: input.key, title, reason: input.reason ?? null, genre: input.reason === "genre" ? (input.genre ?? null) : null };
    const row = await this.db
      .insert(discoverHidden)
      .values(values)
      .onConflictDoUpdate({ target: discoverHidden.key, set: { ...values, hiddenAt: this.now().toISOString() } })
      .returning()
      .get();
    if (input.reason === "genre" && (await this.lookupsAvailable())) this.refreshInBackground();
    return row;
  }

  /**
   * Restores a hidden pick. A new game's pick was left out of the stored
   * picks, and a genre hide lowered the profile, so both refresh at once.
   * Backlog picks come from local data and need no refresh.
   */
  async unhide(key: PickKey): Promise<void> {
    const row = await this.db.delete(discoverHidden).where(eq(discoverHidden.key, key)).returning({ reason: discoverHidden.reason }).get();
    if (!row) return;
    // A pick hidden since the last refresh is still stored: it simply shows again.
    const { kind, id } = parsePickKey(key);
    const needsRefresh = row.reason === "genre" || (kind === "igdb" && (await this.storedTitle(id)) === undefined);
    if (needsRefresh && (await this.lookupsAvailable())) this.refreshInBackground();
  }

  /** Lookups were turned off, or the key deleted: an old failure says nothing about when they are on again. */
  lookupsWentOff(): void {
    this.lastError = null;
    this.lastFailedAt = null;
  }

  /**
   * Hiding other versions was turned on or off. On, the versions are still to
   * be looked up. Off, the stored picks were made without those games.
   */
  async hideVersionsChanged(): Promise<void> {
    if (await this.lookupsAvailable()) this.refreshInBackground();
  }

  /** The title of a pick's game, or undefined when it's gone. */
  private async pickTitle(key: PickKey): Promise<string | undefined> {
    const { kind, id } = parsePickKey(key);
    if (kind === "igdb") return this.storedTitle(id);
    const row = await this.db
      .select({ title: games.title })
      .from(libraryEntries)
      .innerJoin(games, eq(games.id, libraryEntries.gameId))
      .where(eq(libraryEntries.id, id))
      .get();
    return row?.title;
  }

  /** The title of a new game the last refresh stored: in a row, or in the pool that filters search. */
  private async storedTitle(igdbId: number): Promise<string | undefined> {
    const inRow = await this.db.select({ title: discoverPicks.title }).from(discoverPicks).where(eq(discoverPicks.igdbId, igdbId)).get();
    if (inRow) return inRow.title;
    const inPool = await this.db.select({ title: discoverPool.title }).from(discoverPool).where(eq(discoverPool.igdbId, igdbId)).get();
    return inPool?.title;
  }

  /** Hidden picks, newest first. */
  async hidden(): Promise<HiddenPick[]> {
    return this.db.select().from(discoverHidden).orderBy(desc(discoverHidden.hiddenAt), desc(discoverHidden.key)).all();
  }

  private async ratedCount(): Promise<number> {
    const row = await this.db.select({ n: count() }).from(libraryEntries).where(isNotNull(libraryEntries.rating)).get();
    return row?.n ?? 0;
  }

  private async doRefresh(): Promise<void> {
    const provider = await this.provider();
    if (!provider) return;
    // What that fetched isn't asked for again.
    await this.updatingDetails;
    await updateLibraryMeta(this.db, provider, this.now());

    const { library, hidden, hideVersions, profile, rated } = await this.context();
    const nowSec = this.now().getTime() / 1000;
    if (rated >= DISCOVER_MIN_RATED) {
      await this.store(await suggest(provider, { library, hidden, hideVersions, profile, nowSec }), this.now().toISOString());
    } else {
      // Not a refresh that counts: the first real one comes as soon as enough games are rated, not a day later.
      await this.store({ picks: [], pool: [] }, null);
    }
  }

  /** Replaces the stored picks and pool, all at once. `at`: when they were worked out, or null for never. */
  private async store({ picks, pool }: Suggestions, at: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(discoverPicks).run();
      const positions = new Map<DiscoverRowId, number>();
      for (const { row, s } of picks) {
        const position = positions.get(row) ?? 0;
        positions.set(row, position + 1);
        await tx
          .insert(discoverPicks)
          .values({ ...storedColumns(s), row, position })
          .run();
      }
      await tx.delete(discoverPool).run();
      for (let i = 0; i < pool.length; i += INSERT_CHUNK) {
        const rows = pool.slice(i, i + INSERT_CHUNK).map((s) => ({ ...storedColumns(s), heroImageId: s.c.heroImageId, score: s.score }));
        await tx.insert(discoverPool).values(rows).run();
      }
      if (at) await setSetting(tx, "discoverRefreshedAt", { at });
      else await deleteSetting(tx, "discoverRefreshedAt");
    });
  }
}

/** What a stored pick and a stored pool game share. */
const storedColumns = ({ c, why }: Scored) => ({
  igdbId: c.id,
  title: c.title,
  releaseYear: c.releaseYear,
  releaseDate: c.releaseDate,
  ratingCount: c.ratingCount,
  coverImageId: c.coverImageId,
  genres: c.genres.map((g) => g.name),
  summary: c.summary,
  why,
});
