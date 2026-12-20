import { and, asc, desc, eq, inArray, isNotNull, lt, or, isNull, sql } from "drizzle-orm";
import {
  DISCOVER_MIN_RATED, type DiscoverBrowse, type DiscoverBrowseQuery, type DiscoverFacet, type DiscoverGenreFacet, type DiscoverPick, type DiscoverRow,
  type DiscoverRowId, type DiscoverState, discoverBrowseSchema, type HiddenPick, type HidePick, type Released, type ReleasedRange,
  releasedRanges, releasedYear, errorMessage,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { discoverHidden, discoverPicks, discoverPool, games, libraryEntries, playSessions, upNext } from "../db/schema.ts";
import { shownArt } from "../db/art.ts";
import { imageUrl } from "../images.ts";
import { LibraryError, normalizeTitle } from "../library.ts";
import type { GameProvider, ProviderCandidate } from "../providers/types.ts";
import { getSetting, setSetting } from "../settings.ts";
import {
  buildProfile, featuresOf, type LibraryGame, type Profile, quality, shortName, starsLabel, tasteScore, topLikes, ttbLabel, weightOf,
} from "./score.ts";
import { log } from "../log.ts";
import type { ArtCache, ArtRef } from "./artCache.ts";

/** Picks per row. */
const ROW_SIZE = 12;
/** Backlog picks of each kind (short, forgotten). */
const BACKLOG_EACH = 6;
/** "Short and sweet": time to beat at most this, in minutes. */
const SHORT_MINUTES = 10 * 60;
/** "Forgotten gems": in the backlog at least this long. */
const FORGOTTEN_DAYS = 30;
/** Library details from IGDB are fetched again after this. */
const META_MAX_AGE_DAYS = 30;
/** New-game picks are worked out again after this. */
const REFRESH_EVERY_MS = 24 * 60 * 60 * 1000;
/** Studios' games from the last this many years count as new. */
const STUDIO_YEARS = 3;
/** After a failed refresh, opening Discover retries no sooner than this. */
const RETRY_AFTER_MS = 15 * 60 * 1000;
/** Most series asked about in one refresh. */
const MAX_SERIES = 200;
/** Most similar games asked about in one refresh. */
const MAX_SIMILAR = 2500;
/** Most games kept in the pool that Discover's filters search. */
const POOL_SIZE = 1500;
/** Most backlog games a filtered view shows. */
const BROWSE_BACKLOG = 24;
/** Pool games rows are inserted in chunks of this many. */
const INSERT_CHUNK = 100;
/** Heroes cached at refresh: the overall best this many, plus the best of each genre and each year. */
const HERO_TOP = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

const rowTitles: Record<DiscoverRowId, string> = {
  backlog: "From your backlog",
  loved: "Because you loved…",
  forYou: "Made for you",
  series: "Series and studios",
};

/** A scored suggestion, before it is stored. */
interface Scored {
  c: ProviderCandidate;
  score: number;
  why: string;
}

/** Where Discover's games come from. Null when lookups are off or no key is saved. */
export type ProviderSource = () => Promise<GameProvider | null>;

interface LibraryRow extends LibraryGame {
  createdAt: string;
  coverPath: string | null;
  heroPath: string | null;
  releaseYear: number | null;
  summary: string | null;
  ttbMinutes: number | null;
  metaAt: string | null;
  queued: boolean;
}

/**
 * Discover: picks from my own library, worked out on the server.
 *
 * The backlog row is built on each request from local data. The other rows
 * suggest new games from IGDB and are worked out on a refresh (daily, and on
 * demand), then stored.
 *
 * What IGDB sees: ids of games in my library, the similar games and series
 * of every game I played (sorted, unranked), and two fixed lists that are the
 * same for everyone (popular games; recent and upcoming games). My ratings,
 * favorites, taste profile, top genres and favorite studios never go out:
 * every pick is chosen and scored here.
 */
export class Discover {
  private running: Promise<void> | null = null;
  /** A refresh was asked for while one ran: run once more, so the newest data counts. */
  private again = false;
  private lastError: string | null = null;
  private lastAttemptAt: number | null = null;
  private timers: NodeJS.Timeout[] = [];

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
        .catch((err: Error) => log.error(`Discover refresh failed: ${err.message}`))
        // Also catches up on art a restart or failed download left out (cheap when nothing is missing).
        .then(() => (this.running ? undefined : this.warmArtInBackground()));
    };
    const first = setTimeout(check, firstCheckMs);
    const hourly = setInterval(check, 60 * 60 * 1000);
    first.unref();
    hourly.unref();
    this.timers = [first, hourly];
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  /** Refreshes when lookups are on, enough games are rated, and picks are over a day old (or never made). */
  async refreshIfStale(): Promise<void> {
    if (this.running || !(await this.lookupsAvailable())) return;
    const last = await getSetting(this.db, "discoverRefreshedAt");
    if (last && this.now().getTime() - Date.parse(last.at) < REFRESH_EVERY_MS) return;
    if ((await this.ratedCount()) < DISCOVER_MIN_RATED) return;
    await this.refresh();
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
          this.lastAttemptAt = this.now().getTime();
          await this.doRefresh();
        } while (this.again);
        // If a run fails, a rerun asked for meanwhile is dropped: the next retry covers it.
        this.lastError = null;
        this.warmArtInBackground();
      } catch (err) {
        this.lastError = errorMessage(err);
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
    const [pool, picks, library, hiddenRows] = await Promise.all([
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
      this.library(),
      this.db.select({ key: discoverHidden.key }).from(discoverHidden).all(),
    ]);
    // Heroes go to games browse can still lead with: not owned, not hidden.
    const owned = new Set(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
    const ownedByHand = handAdded(library);
    const hidden = new Set(hiddenRows.map((h) => h.key));
    const shown = pool.filter((p) => !owned.has(p.igdbId) && !ownedByHand(p) && !hidden.has(`igdb:${p.igdbId}`));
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
    this.refresh().catch((err: Error) => log.error(`Discover refresh failed: ${err.message}`));
  }

  /** The Discover screen. Starts the first refresh when there are no picks yet. */
  async state(): Promise<DiscoverState> {
    const [library, hiddenRows, unreleased, refreshed, lookups] = await Promise.all([
      this.library(),
      this.db.select().from(discoverHidden).all(),
      getSetting(this.db, "discoverUnreleased"),
      getSetting(this.db, "discoverRefreshedAt"),
      this.lookupsAvailable(),
    ]);
    const hidden = new Set(hiddenRows.map((h) => h.key));
    const profile = buildProfile(library, genreHides(hiddenRows));
    const rated = library.filter((g) => g.rating != null).length;

    const rows: DiscoverRow[] = [];
    const backlog = this.backlogPicks(library, profile, hidden);
    if (backlog.length) rows.push({ id: "backlog", title: rowTitles.backlog, picks: backlog });

    const canSuggest = lookups && rated >= DISCOVER_MIN_RATED;
    if (canSuggest) {
      const owned = new Set(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
      const ownedByHand = handAdded(library);
      const nowSec = this.now().getTime() / 1000;
      const showUnreleased = unreleased?.enabled ?? true;
      const stored = await this.db.select().from(discoverPicks).orderBy(asc(discoverPicks.row), asc(discoverPicks.position)).all();
      for (const id of ["loved", "forYou", "series"] as const) {
        const picks = stored
          .filter((p) => p.row === id && !owned.has(p.igdbId) && !ownedByHand(p) && !hidden.has(`igdb:${p.igdbId}`))
          .map((p) => storedPick(p, isReleased(p, nowSec)))
          .filter((p) => showUnreleased || !p.comingSoon);
        if (picks.length) rows.push({ id, title: rowTitles[id], picks });
      }
      // First visit: work picks out now. After a failure, wait before trying
      // again (the page polls while refreshing); the hourly check and the
      // Refresh button still retry.
      const recentlyTried = this.lastAttemptAt != null && this.now().getTime() - this.lastAttemptAt < RETRY_AFTER_MS;
      if (!refreshed && !this.running && !recentlyTried) this.refreshInBackground();
    }

    return {
      rows,
      refreshedAt: refreshed?.at ?? null,
      refreshing: this.running !== null,
      error: this.lastError,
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
    const released = q.released ?? null;
    const genre = q.genre ?? null;
    const [library, hiddenRows, unreleased, refreshed, lookups] = await Promise.all([
      this.library(),
      this.db.select().from(discoverHidden).all(),
      getSetting(this.db, "discoverUnreleased"),
      getSetting(this.db, "discoverRefreshedAt"),
      this.lookupsAvailable(),
    ]);
    const hidden = new Set(hiddenRows.map((h) => h.key));
    const profile = buildProfile(library, genreHides(hiddenRows));
    const rated = library.filter((g) => g.rating != null).length;
    const now = this.now();
    const nowSec = now.getTime() / 1000;
    const showUnreleased = unreleased?.enabled ?? true;

    const items: BrowseItem[] = [];
    if (lookups && rated >= DISCOVER_MIN_RATED) {
      const owned = new Set(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
      const ownedByHand = handAdded(library);
      const stored = await this.db.select().from(discoverPool).orderBy(desc(discoverPool.score), asc(discoverPool.igdbId)).all();
      for (const p of stored) {
        if (owned.has(p.igdbId) || ownedByHand(p) || hidden.has(`igdb:${p.igdbId}`)) continue;
        const out = isReleased(p, nowSec);
        if (!out && !showUnreleased) continue;
        // With a cache, only art already on disk is linked: browsing never makes the server ask IGDB for an image.
        const cover = p.coverImageId && (!this.art || this.art.has("cover", p.coverImageId)) ? p.coverImageId : null;
        const hero = p.heroImageId && (!this.art || this.art.has("hero", p.heroImageId)) ? p.heroImageId : null;
        items.push({
          kind: "new",
          pick: { ...storedPick({ ...p, coverImageId: cover }, out), heroUrl: hero ? `/api/lookups/hero/${hero}` : null },
          date: p.releaseDate,
          year: p.releaseYear,
          released: out,
        });
      }
    }
    const thisYear = now.getUTCFullYear();
    const cutoff = now.getTime() - FORGOTTEN_DAYS * DAY_MS;
    const waiting = library
      .filter((g) => g.status === "backlog" && !g.queued && !hidden.has(`entry:${g.entryId}`))
      .map((g) => ({ g, taste: tasteScore(featuresOf(g.meta, g.genres), profile) }))
      .sort((a, b) => b.taste - a.taste || a.g.entryId - b.g.entryId);
    for (const { g } of waiting) {
      const why =
        g.ttbMinutes != null && g.ttbMinutes > 0
          ? ttbLabel(g.ttbMinutes)
          : Date.parse(g.createdAt) <= cutoff
            ? `In your backlog since ${monthYear(g.createdAt)}`
            : "In your backlog";
      items.push({
        kind: "backlog",
        pick: this.backlogPick(g, why),
        date: null,
        year: g.releaseYear,
        // Only a year is known for library games: a later year isn't out yet.
        released: g.releaseYear == null || g.releaseYear <= thisYear,
      });
    }

    const byRelease = (r: Released | null) => (i: BrowseItem) => matchesReleased(i, r, now);
    const byGenre = (name: string | null) => (i: BrowseItem) => name == null || i.pick.genres.includes(name);
    const matching = items.filter(byRelease(released)).filter(byGenre(genre));
    const picks = matching.filter((i) => i.kind === "new").map((i) => i.pick);
    const backlog = matching.filter((i) => i.kind === "backlog").map((i) => i.pick);

    const inGenre = items.filter(byGenre(genre));
    const ranges: DiscoverFacet<ReleasedRange>[] = releasedRanges
      .filter((r) => showUnreleased || r !== "coming-soon")
      .map((r) => ({ value: r, count: inGenre.filter(byRelease(r)).length }));
    const years = new Map<number, number>();
    // Only years a filter can ask for.
    for (const i of inGenre) if (i.year != null && releasedYear.test(String(i.year))) years.set(i.year, (years.get(i.year) ?? 0) + 1);
    // Items are best fit first, new games before backlog: a genre's first covers are its best picks.
    const genres = new Map<string, DiscoverGenreFacet>();
    for (const i of items.filter(byRelease(released))) {
      for (const name of new Set(i.pick.genres)) {
        const g = genres.get(name) ?? { value: name, count: 0, covers: [] };
        g.count++;
        if (g.covers.length < 3) g.covers.push({ title: i.pick.title, url: i.pick.coverUrl });
        genres.set(name, g);
      }
    }

    return {
      released,
      genre,
      picks: picks.slice(0, q.limit),
      total: picks.length,
      backlog: backlog.slice(0, BROWSE_BACKLOG),
      backlogTotal: backlog.length,
      anyTime: inGenre.length,
      ranges,
      years: [...years]
        .sort((a, b) => b[0] - a[0])
        .map(([year, count]) => ({ value: String(year) as `${number}`, count })),
      genres: [...genres.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
      refreshedAt: refreshed?.at ?? null,
      refreshing: this.running !== null,
      lookups,
      rated,
      ratedNeeded: DISCOVER_MIN_RATED,
    };
  }

  /** Hides a pick for good (until restored). Hiding a genre refreshes picks so it counts at once. */
  async hide(input: HidePick): Promise<HiddenPick> {
    const [kind, idText] = input.key.split(":") as ["igdb" | "entry", string];
    const id = Number(idText);
    let title: string | undefined;
    if (kind === "igdb") {
      // Filtered results come from the pool, which holds more than the rows.
      title =
        (await this.db.select({ title: discoverPicks.title }).from(discoverPicks).where(eq(discoverPicks.igdbId, id)).get())?.title ??
        (await this.db.select({ title: discoverPool.title }).from(discoverPool).where(eq(discoverPool.igdbId, id)).get())?.title;
    } else {
      title = (
        await this.db
          .select({ title: games.title })
          .from(libraryEntries)
          .innerJoin(games, eq(games.id, libraryEntries.gameId))
          .where(eq(libraryEntries.id, id))
          .get()
      )?.title;
    }
    if (!title) throw new LibraryError("That pick is gone. Refresh Discover.", 404);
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
   * Backlog picks are built per request and need no refresh.
   */
  async unhide(key: string): Promise<void> {
    const row = await this.db.delete(discoverHidden).where(eq(discoverHidden.key, key)).returning({ reason: discoverHidden.reason }).get();
    if (!row) return;
    // A pick hidden since the last refresh is still stored: it simply shows again.
    const stored =
      key.startsWith("igdb:") &&
      ((await this.db.select({ id: discoverPicks.igdbId }).from(discoverPicks).where(eq(discoverPicks.igdbId, Number(key.slice(5)))).get()) ||
        (await this.db.select({ id: discoverPool.igdbId }).from(discoverPool).where(eq(discoverPool.igdbId, Number(key.slice(5)))).get()));
    const needsRefresh = row.reason === "genre" || (key.startsWith("igdb:") && !stored);
    if (needsRefresh && (await this.lookupsAvailable())) this.refreshInBackground();
  }

  /** Hidden picks, newest first. */
  async hidden(): Promise<HiddenPick[]> {
    return this.db.select().from(discoverHidden).orderBy(desc(discoverHidden.hiddenAt), desc(discoverHidden.key)).all();
  }

  private async ratedCount(): Promise<number> {
    const row = await this.db.select({ n: sql<number>`count(*)` }).from(libraryEntries).where(isNotNull(libraryEntries.rating)).get();
    return Number(row?.n ?? 0);
  }

  /** Every library game with what scoring needs. */
  private async library(): Promise<LibraryRow[]> {
    const [rows, minutes, queued] = await Promise.all([
      this.db
        .select({ entry: libraryEntries, game: games })
        .from(libraryEntries)
        .innerJoin(games, eq(games.id, libraryEntries.gameId))
        .all(),
      this.db
        .select({ entryId: playSessions.entryId, total: sql<number>`coalesce(sum(${playSessions.minutes}), 0)` })
        .from(playSessions)
        .groupBy(playSessions.entryId)
        .all(),
      this.db.select({ entryId: upNext.entryId }).from(upNext).all(),
    ]);
    const logged = new Map(minutes.map((m) => [m.entryId, Number(m.total)]));
    const inQueue = new Set(queued.map((q) => q.entryId));
    return rows.map(({ entry, game }) => ({
      entryId: entry.id,
      igdbId: game.source === "igdb" && game.sourceId ? Number(game.sourceId) : null,
      title: game.title,
      status: entry.status,
      rating: entry.rating,
      minutes: (logged.get(entry.id) ?? 0) + (entry.steamMinutes ?? 0),
      genres: game.genres,
      meta: game.discoverMeta ?? null,
      metaAt: game.discoverMetaAt,
      createdAt: entry.createdAt,
      coverPath: shownArt(game, "cover"),
      heroPath: shownArt(game, "hero"),
      releaseYear: game.releaseYear,
      summary: game.summary,
      ttbMinutes: entry.customTtbMinutes ?? game.ttbNormal ?? game.ttbRushed ?? game.ttbComplete,
      queued: inQueue.has(entry.id),
    }));
  }

  /**
   * Games I own and haven't started, not already queued: short ones that fit
   * my taste, and ones that have waited longest. Alternated, short first.
   */
  private backlogPicks(library: LibraryRow[], profile: Profile, hidden: Set<string>): DiscoverPick[] {
    const waiting = library.filter((g) => g.status === "backlog" && !g.queued && !hidden.has(`entry:${g.entryId}`));
    const taste = (g: LibraryRow) => tasteScore(featuresOf(g.meta, g.genres), profile);
    const short = waiting
      .flatMap((g) => (g.ttbMinutes != null && g.ttbMinutes > 0 && g.ttbMinutes <= SHORT_MINUTES ? [{ ...g, ttbMinutes: g.ttbMinutes }] : []))
      .sort((a, b) => taste(b) - taste(a) || a.ttbMinutes - b.ttbMinutes || a.entryId - b.entryId)
      .slice(0, BACKLOG_EACH);
    const picked = new Set(short.map((g) => g.entryId));
    const cutoff = this.now().getTime() - FORGOTTEN_DAYS * DAY_MS;
    const forgotten = waiting
      .filter((g) => !picked.has(g.entryId) && Date.parse(g.createdAt) <= cutoff)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.entryId - b.entryId)
      .slice(0, BACKLOG_EACH);
    const pick = (g: LibraryRow, why: string) => this.backlogPick(g, why);
    const out: DiscoverPick[] = [];
    for (let i = 0; i < Math.max(short.length, forgotten.length); i++) {
      const s = short[i];
      const f = forgotten[i];
      if (s) out.push(pick(s, ttbLabel(s.ttbMinutes)));
      if (f) out.push(pick(f, `In your backlog since ${monthYear(f.createdAt)}`));
    }
    return out;
  }

  private backlogPick(g: LibraryRow, why: string): DiscoverPick {
    return {
      key: `entry:${g.entryId}`,
      igdbId: g.igdbId,
      entryId: g.entryId,
      title: g.title,
      releaseYear: g.releaseYear,
      coverUrl: imageUrl(g.coverPath),
      heroUrl: imageUrl(g.heroPath),
      genres: g.meta?.genres.map((x) => x.name) ?? g.genres,
      summary: g.summary,
      why,
      comingSoon: false,
    };
  }

  private async doRefresh(): Promise<void> {
    const provider = await this.provider();
    if (!provider) return;
    await this.updateLibraryMeta(provider);

    const [library, hiddenRows] = await Promise.all([this.library(), this.db.select().from(discoverHidden).all()]);
    const rated = library.filter((g) => g.rating != null).length;
    let picks: { row: DiscoverRowId; s: Scored }[] = [];
    /** Every candidate seen, scored, best reason kept: what filters search. */
    const pool = new Map<number, Scored>();
    if (rated >= DISCOVER_MIN_RATED) {
      const profile = buildProfile(library, genreHides(hiddenRows));
      const taken = new Set<number>(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
      for (const h of hiddenRows) if (h.key.startsWith("igdb:")) taken.add(Number(h.key.slice(5)));
      const ownedByHand = handAdded(library);
      const ok = (c: ProviderCandidate) => !taken.has(c.id) && !ownedByHand(c);
      const nowSec = this.now().getTime() / 1000;
      const released = (c: ProviderCandidate) => isReleased(c, nowSec);

      // Most specific first, so a game shows in the row with the best reason.
      const claim = (row: DiscoverRowId, list: Scored[]) => {
        for (const s of list) {
          const cur = pool.get(s.c.id);
          if (ok(s.c) && (!cur || s.score > cur.score)) pool.set(s.c.id, s);
        }
        const chosen = list
          .filter((s) => ok(s.c))
          .sort((a, b) => b.score - a.score || a.c.id - b.c.id)
          .slice(0, ROW_SIZE);
        for (const s of chosen) taken.add(s.c.id);
        picks = picks.concat(chosen.map((s) => ({ row, s })));
      };
      // Fixed public lists, the same for everyone. Fetched once: rows and the pool share them.
      const popular = await provider.popular();
      const recent = await provider.recentAndUpcoming(nowSec - STUDIO_YEARS * 365 * 24 * 60 * 60, nowSec);
      claim("series", await this.seriesAndStudios(provider, library, profile, ok, nowSec, recent));
      const okReleased = (c: ProviderCandidate) => ok(c) && released(c);
      claim("loved", await this.becauseYouLoved(provider, library, profile, okReleased));
      claim("forYou", this.madeForYou(popular, profile, okReleased));
      // Everything else on the public lists joins the pool with a general reason.
      for (const c of [...popular, ...recent]) {
        if (pool.has(c.id) || !ok(c)) continue;
        pool.set(c.id, { c, score: 0.7 * tasteScore(featuresOf(c), profile) + 0.3 * quality(c), why: generalWhy(c, profile, nowSec) });
      }
    }
    const pooled = [...pool.values()].sort((a, b) => b.score - a.score || a.c.id - b.c.id).slice(0, POOL_SIZE);

    const at = this.now().toISOString();
    await this.db.transaction(async (tx) => {
      await tx.delete(discoverPicks).run();
      const positions = new Map<DiscoverRowId, number>();
      for (const { row, s } of picks) {
        const position = positions.get(row) ?? 0;
        positions.set(row, position + 1);
        await tx
          .insert(discoverPicks)
          .values({
            igdbId: s.c.id,
            row,
            position,
            title: s.c.title,
            releaseYear: s.c.releaseYear,
            releaseDate: s.c.releaseDate,
            ratingCount: s.c.ratingCount,
            coverImageId: s.c.coverImageId,
            genres: s.c.genres.map((g) => g.name),
            summary: s.c.summary,
            why: s.why,
          })
          .run();
      }
      await tx.delete(discoverPool).run();
      for (let i = 0; i < pooled.length; i += INSERT_CHUNK) {
        await tx
          .insert(discoverPool)
          .values(
            pooled.slice(i, i + INSERT_CHUNK).map(({ c, score, why }) => ({
              igdbId: c.id,
              title: c.title,
              releaseYear: c.releaseYear,
              releaseDate: c.releaseDate,
              ratingCount: c.ratingCount,
              coverImageId: c.coverImageId,
              heroImageId: c.heroImageId,
              genres: c.genres.map((g) => g.name),
              summary: c.summary,
              why,
              score,
            })),
          )
          .run();
      }
      await setSetting(tx, "discoverRefreshedAt", { at });
    });
  }

  /** Fetches IGDB details for library games that have none, or old ones. */
  private async updateLibraryMeta(provider: GameProvider): Promise<void> {
    const cutoff = new Date(this.now().getTime() - META_MAX_AGE_DAYS * DAY_MS).toISOString();
    const stale = await this.db
      .select({ id: games.id, sourceId: games.sourceId })
      .from(games)
      .innerJoin(libraryEntries, eq(libraryEntries.gameId, games.id))
      .where(and(eq(games.source, "igdb"), or(isNull(games.discoverMetaAt), lt(games.discoverMetaAt, cutoff))))
      .all();
    const byIgdb = new Map(stale.filter((g) => g.sourceId).map((g) => [Number(g.sourceId), g.id]));
    if (!byIgdb.size) return;
    const found = await provider.discoverMeta([...byIgdb.keys()], false);
    const at = this.now().toISOString();
    await this.db.transaction(async (tx) => {
      for (const c of found) {
        const id = byIgdb.get(c.id);
        if (id == null) continue;
        const meta = { genres: c.genres, themes: c.themes, developers: c.developers, series: c.series, similar: c.similar };
        await tx.update(games).set({ discoverMeta: meta, discoverMetaAt: at, updatedAt: sql`${games.updatedAt}` }).where(eq(games.id, id)).run();
      }
      // Games IGDB no longer knows: mark them checked so they aren't asked for on every refresh.
      const missing = [...byIgdb].filter(([igdbId]) => !found.some((c) => c.id === igdbId)).map(([, id]) => id);
      if (missing.length) {
        await tx.update(games).set({ discoverMetaAt: at, updatedAt: sql`${games.updatedAt}` }).where(inArray(games.id, missing)).run();
      }
    });
  }

  /** IGDB's similar games for my favorites: top rated, or finished when unrated. */
  private async becauseYouLoved(
    provider: GameProvider,
    library: LibraryRow[],
    profile: Profile,
    ok: (c: ProviderCandidate) => boolean,
  ): Promise<Scored[]> {
    const seeds = library
      .filter((g) => g.meta?.similar.length && (g.rating != null ? g.rating >= 8 : g.status === "completed"))
      .sort((a, b) => weightOf(b) - weightOf(a) || a.entryId - b.entryId)
      .slice(0, 8);
    const seedFor = new Map<number, LibraryRow>();
    for (const seed of seeds) {
      for (const id of seed.meta?.similar.slice(0, 10) ?? []) {
        const best = seedFor.get(id);
        if (!best || weightOf(seed) > weightOf(best)) seedFor.set(id, seed);
      }
    }
    if (!seedFor.size) return [];
    // Ask about the similar games of every game I played, not just favorites,
    // so the query doesn't reveal which ones I love. Favorites are picked here.
    const ask = new Set<number>();
    for (const g of library) {
      if (g.status === "backlog" || g.status === "wishlist") continue;
      for (const id of g.meta?.similar.slice(0, 10) ?? []) ask.add(id);
    }
    for (const id of seedFor.keys()) ask.add(id);
    const askIds = [...ask].sort((a, b) => a - b).slice(0, MAX_SIMILAR);
    const candidates = (await provider.discoverMeta(askIds, true)).flatMap((c) => {
      const seed = seedFor.get(c.id);
      return seed && ok(c) ? [{ c, seed }] : [];
    });
    const scored = candidates.map(({ c, seed }): Scored & { seed: LibraryRow } => {
      const score = 0.45 * (weightOf(seed) / 1.3) + 0.35 * tasteScore(featuresOf(c), profile) + 0.2 * quality(c);
      const why = seed.rating != null ? `Because you rated ${seed.title} ${starsLabel(seed.rating)}` : `Because you finished ${seed.title}`;
      return { c, score, why, seed };
    });
    // At most 4 from one favorite, so the row isn't all one game's neighbors.
    const perSeed = new Map<number, number>();
    return scored
      .sort((a, b) => b.score - a.score || a.c.id - b.c.id)
      .filter((s) => {
        const n = perSeed.get(s.seed.entryId) ?? 0;
        perSeed.set(s.seed.entryId, n + 1);
        return n < 4;
      });
  }

  /** Well-rated games (a fixed public list) that fit my taste profile, scored here. */
  private madeForYou(popular: ProviderCandidate[], profile: Profile, ok: (c: ProviderCandidate) => boolean): Scored[] {
    const out: Scored[] = [];
    for (const c of popular.filter(ok)) {
      const taste = tasteScore(featuresOf(c), profile);
      const likes = topLikes(c, profile);
      if (taste < 0.15 || !likes.length) continue;
      out.push({ c, score: 0.7 * taste + 0.3 * quality(c), why: `You like ${likes.join(" and ")}` });
    }
    return out;
  }

  /** Other games in series I played, and new games from studios I rate highly. */
  private async seriesAndStudios(
    provider: GameProvider,
    library: LibraryRow[],
    profile: Profile,
    ok: (c: ProviderCandidate) => boolean,
    nowSec: number,
    recent: ProviderCandidate[],
  ): Promise<Scored[]> {
    // Series of games I played and didn't dislike.
    const series = new Map<number, { name: string; w: number }>();
    for (const g of library) {
      const played = g.status !== "backlog" && g.status !== "wishlist";
      const w = weightOf(g);
      if (!played) continue;
      for (const s of g.meta?.series ?? []) {
        const cur = series.get(s.id);
        if (!cur || w > cur.w) series.set(s.id, { name: s.name, w });
      }
    }
    // Every played series is asked about, disliked ones too, so the query isn't
    // a ranking. Series I didn't enjoy are dropped when scoring.
    const askSeries = [...series.keys()].sort((a, b) => a - b).slice(0, MAX_SERIES);

    const studioNames = new Map<number, string>();
    for (const g of library) for (const d of g.meta?.developers ?? []) studioNames.set(d.id, d.name);
    const topStudios = [...studioNames.keys()]
      .map((id) => ({ id, v: profile.get(`dev:${id}`) ?? 0 }))
      .filter((s) => s.v >= 0.4)
      .sort((a, b) => b.v - a.v || a.id - b.id)
      .slice(0, 5);

    const out: Scored[] = [];
    const quality_ = (c: ProviderCandidate) => (isReleased(c, nowSec) ? quality(c) : 0.6);
    if (askSeries.length) {
      for (const c of (await provider.inSeries(askSeries)).filter(ok)) {
        const best = c.series
          .flatMap((s) => {
            const info = series.get(s.id);
            return info && info.w > 0 ? [info] : [];
          })
          .sort((a, b) => b.w - a.w)[0];
        if (!best) continue;
        const score = 0.6 * (best.w / 1.3) + 0.2 * tasteScore(featuresOf(c), profile) + 0.2 * quality_(c);
        out.push({ c, score, why: `More in the ${shortName(best.name)} series` });
      }
    }
    if (topStudios.length) {
      const strength = new Map(topStudios.map((s) => [s.id, s.v]));
      // A fixed public list; my favorite studios are matched here, never sent.
      for (const c of recent.filter(ok)) {
        const dev = c.developers
          .flatMap((d) => {
            const v = strength.get(d.id);
            return v === undefined ? [] : [{ ...d, v }];
          })
          .sort((a, b) => b.v - a.v)[0];
        if (!dev || out.some((s) => s.c.id === c.id)) continue;
        const score = 0.5 * dev.v + 0.3 * tasteScore(featuresOf(c), profile) + 0.2 * quality_(c);
        out.push({ c, score, why: `New from ${studioNames.get(dev.id) ?? dev.name}` });
      }
    }
    return out;
  }
}

/** A stored pick or pool game, as the screen shows it. Covers come through the server: the browser never talks to IGDB. */
function storedPick(
  p: { igdbId: number; title: string; releaseYear: number | null; coverImageId: string | null; genres: string[]; summary: string | null; why: string },
  released: boolean,
): DiscoverPick {
  return {
    key: `igdb:${p.igdbId}`,
    igdbId: p.igdbId,
    entryId: null,
    title: p.title,
    releaseYear: p.releaseYear,
    coverUrl: p.coverImageId ? `/api/lookups/cover/${p.coverImageId}` : null,
    heroUrl: null,
    genres: p.genres,
    summary: p.summary,
    why: p.why,
    comingSoon: !released,
  };
}

/** A game a filtered view can show: a new pick or a backlog game. */
interface BrowseItem {
  kind: "new" | "backlog";
  pick: DiscoverPick;
  /** Unix seconds, when known (new games). */
  date: number | null;
  year: number | null;
  released: boolean;
}

const RANGE_YEARS: Record<Exclude<ReleasedRange, "coming-soon">, number> = { "past-year": 1, "past-2-years": 2, "past-5-years": 5 };

/**
 * Whether a game fits a release choice. "Past year" is the last 12 months
 * up to today. Library games know only a year: they count when that year
 * overlaps the range.
 */
function matchesReleased(i: BrowseItem, r: Released | null, now: Date): boolean {
  if (r == null) return true;
  if (r === "coming-soon") return !i.released;
  if (!(r in RANGE_YEARS)) return i.year === Number(r);
  if (!i.released) return false;
  const years = RANGE_YEARS[r as keyof typeof RANGE_YEARS];
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - years);
  if (i.date != null) return i.date * 1000 >= since.getTime();
  return i.year != null && i.year >= since.getUTCFullYear();
}

/** Why a pool game that no row claimed: my taste first, else what players think. */
export function generalWhy(c: ProviderCandidate, profile: Profile, nowSec: number): string {
  if (!isReleased(c, nowSec)) {
    return c.releaseDate != null ? `Coming ${monthYear(new Date(c.releaseDate * 1000).toISOString())}` : "Coming soon";
  }
  const likes = topLikes(c, profile);
  if (likes.length) return `You like ${likes.join(" and ")}`;
  if (c.releaseDate != null && nowSec - c.releaseDate <= 365 * DAY_MS / 1000) return "Out in the last year";
  if (c.rating != null && c.rating >= 85 && c.ratingCount >= 20) return "Loved by players";
  return "Popular with players";
}

/**
 * Out yet: a past release date, or (with no date) ratings from players.
 * An old game IGDB has no date for isn't "Coming soon".
 */
function isReleased(g: { releaseDate: number | null; ratingCount: number }, nowSec: number): boolean {
  return g.releaseDate != null ? g.releaseDate <= nowSec : g.ratingCount > 0;
}

/**
 * Whether a suggestion matches a game I added by hand (no IGDB id to compare).
 * Title and year must both match, so owning a 2005 game doesn't hide its
 * 2018 reboot. A missing year on either side matches on title alone.
 */
function handAdded(library: { igdbId: number | null; title: string; releaseYear: number | null }[]) {
  const byTitle = new Map<string, (number | null)[]>();
  for (const g of library) {
    if (g.igdbId != null) continue;
    const key = normalizeTitle(g.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), g.releaseYear]);
  }
  return (c: { title: string; releaseYear: number | null }) =>
    (byTitle.get(normalizeTitle(c.title)) ?? []).some((y) => y == null || c.releaseYear == null || y === c.releaseYear);
}

/** "Not into this genre" hides, counted per genre. */
function genreHides(rows: { reason: string | null; genre: string | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.reason === "genre" && r.genre) out.set(r.genre, (out.get(r.genre) ?? 0) + 1);
  return out;
}

/** "Mar 2024", from an ISO time. */
const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
