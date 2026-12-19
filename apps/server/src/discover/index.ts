import { and, asc, desc, eq, inArray, isNotNull, lt, or, isNull, sql } from "drizzle-orm";
import {
  DISCOVER_MIN_RATED, type DiscoverPick, type DiscoverRow, type DiscoverRowId, type DiscoverState, type HiddenPick, type HidePick,
} from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { discoverHidden, discoverPicks, games, libraryEntries, playSessions, upNext } from "../db/schema.ts";
import { imageUrl } from "../images.ts";
import { LibraryError, normalizeTitle } from "../library.ts";
import type { GameProvider, ProviderCandidate } from "../providers/types.ts";
import { getSetting, setSetting } from "../settings.ts";
import {
  buildProfile, featuresOf, type LibraryGame, type Profile, quality, shortName, starsLabel, tasteScore, topLikes, ttbLabel, weightOf,
} from "./score.ts";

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
 * demand), then stored. Only game ids go out to IGDB, never the profile.
 */
export class Discover {
  private running: Promise<void> | null = null;
  private lastError: string | null = null;
  private timers: NodeJS.Timeout[] = [];

  constructor(
    private readonly db: Db,
    private readonly provider: ProviderSource,
    private readonly lookupsAvailable: () => Promise<boolean>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Checks once soon after startup, then every hour, and refreshes picks older than a day. */
  start(firstCheckMs = 60_000): void {
    const check = () => {
      this.refreshIfStale().catch((err: Error) => console.error(`Discover refresh failed: ${err.message}`));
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

  /** Works out new-game picks now. A refresh already running is joined, not repeated. */
  refresh(): Promise<void> {
    if (!this.running) {
      this.running = this.doRefresh()
        .then(
          () => {
            this.lastError = null;
          },
          (err: Error) => {
            this.lastError = err.message;
            throw err;
          },
        )
        .finally(() => {
          this.running = null;
        });
    }
    return this.running;
  }

  /** Starts a refresh without waiting. Errors show in the state. */
  refreshInBackground(): void {
    this.refresh().catch((err: Error) => console.error(`Discover refresh failed: ${err.message}`));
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
      const ownedTitles = new Set(library.map((g) => normalizeTitle(g.title)));
      const nowSec = this.now().getTime() / 1000;
      const showUnreleased = unreleased?.enabled ?? true;
      const stored = await this.db.select().from(discoverPicks).orderBy(asc(discoverPicks.row), asc(discoverPicks.position)).all();
      for (const id of ["loved", "forYou", "series"] as const) {
        const picks = stored
          .filter((p) => p.row === id && !owned.has(p.igdbId) && !ownedTitles.has(normalizeTitle(p.title)) && !hidden.has(`igdb:${p.igdbId}`))
          .map((p): DiscoverPick => ({
            key: `igdb:${p.igdbId}`,
            igdbId: p.igdbId,
            entryId: null,
            title: p.title,
            releaseYear: p.releaseYear,
            // Through the server: the browser never talks to IGDB.
            coverUrl: p.coverImageId ? `/api/lookups/cover/${p.coverImageId}` : null,
            genres: p.genres,
            summary: p.summary,
            why: p.why,
            comingSoon: p.releaseDate == null || p.releaseDate > nowSec,
          }))
          .filter((p) => showUnreleased || !p.comingSoon);
        if (picks.length) rows.push({ id, title: rowTitles[id], picks });
      }
      if (!refreshed && !this.running) this.refreshInBackground();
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

  /** Hides a pick for good (until restored). Hiding a genre refreshes picks so it counts at once. */
  async hide(input: HidePick): Promise<HiddenPick> {
    const [kind, idText] = input.key.split(":") as ["igdb" | "entry", string];
    const id = Number(idText);
    let title: string | undefined;
    if (kind === "igdb") {
      title = (await this.db.select({ title: discoverPicks.title }).from(discoverPicks).where(eq(discoverPicks.igdbId, id)).get())?.title;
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

  /** Restores a hidden pick. A restored genre counts again from the next refresh. */
  async unhide(key: string): Promise<void> {
    await this.db.delete(discoverHidden).where(eq(discoverHidden.key, key)).run();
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
      coverPath: game.coverPath,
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
      .filter((g) => g.ttbMinutes != null && g.ttbMinutes > 0 && g.ttbMinutes <= SHORT_MINUTES)
      .sort((a, b) => taste(b) - taste(a) || a.ttbMinutes! - b.ttbMinutes! || a.entryId - b.entryId)
      .slice(0, BACKLOG_EACH);
    const picked = new Set(short.map((g) => g.entryId));
    const cutoff = this.now().getTime() - FORGOTTEN_DAYS * DAY_MS;
    const forgotten = waiting
      .filter((g) => !picked.has(g.entryId) && Date.parse(g.createdAt) <= cutoff)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.entryId - b.entryId)
      .slice(0, BACKLOG_EACH);
    const pick = (g: LibraryRow, why: string): DiscoverPick => ({
      key: `entry:${g.entryId}`,
      igdbId: g.igdbId,
      entryId: g.entryId,
      title: g.title,
      releaseYear: g.releaseYear,
      coverUrl: imageUrl(g.coverPath),
      genres: g.meta?.genres.map((x) => x.name) ?? g.genres,
      summary: g.summary,
      why,
      comingSoon: false,
    });
    const out: DiscoverPick[] = [];
    for (let i = 0; i < Math.max(short.length, forgotten.length); i++) {
      const s = short[i];
      const f = forgotten[i];
      if (s) out.push(pick(s, ttbLabel(s.ttbMinutes!)));
      if (f) out.push(pick(f, `In your backlog since ${monthYear(f.createdAt)}`));
    }
    return out;
  }

  private async doRefresh(): Promise<void> {
    const provider = await this.provider();
    if (!provider) return;
    await this.updateLibraryMeta(provider);

    const [library, hiddenRows] = await Promise.all([this.library(), this.db.select().from(discoverHidden).all()]);
    const rated = library.filter((g) => g.rating != null).length;
    let picks: { row: DiscoverRowId; s: Scored }[] = [];
    if (rated >= DISCOVER_MIN_RATED) {
      const profile = buildProfile(library, genreHides(hiddenRows));
      const taken = new Set<number>(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
      for (const h of hiddenRows) if (h.key.startsWith("igdb:")) taken.add(Number(h.key.slice(5)));
      const ownedTitles = new Set(library.map((g) => normalizeTitle(g.title)));
      const ok = (c: ProviderCandidate) => !taken.has(c.id) && !ownedTitles.has(normalizeTitle(c.title));
      const nowSec = this.now().getTime() / 1000;
      const released = (c: ProviderCandidate) => c.releaseDate != null && c.releaseDate <= nowSec;

      // Most specific first, so a game shows in the row with the best reason.
      const claim = (row: DiscoverRowId, list: Scored[]) => {
        const chosen = list
          .filter((s) => ok(s.c))
          .sort((a, b) => b.score - a.score || a.c.id - b.c.id)
          .slice(0, ROW_SIZE);
        for (const s of chosen) taken.add(s.c.id);
        picks = picks.concat(chosen.map((s) => ({ row, s })));
      };
      claim("series", await this.seriesAndStudios(provider, library, profile, ok, nowSec));
      claim("loved", (await this.becauseYouLoved(provider, library, profile, ok)).filter((s) => released(s.c)));
      claim("forYou", (await this.madeForYou(provider, library, profile, ok)).filter((s) => released(s.c)));
    }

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
            coverImageId: s.c.coverImageId,
            genres: s.c.genres.map((g) => g.name),
            summary: s.c.summary,
            why: s.why,
          })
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
      for (const id of seed.meta!.similar.slice(0, 10)) {
        const best = seedFor.get(id);
        if (!best || weightOf(seed) > weightOf(best)) seedFor.set(id, seed);
      }
    }
    if (!seedFor.size) return [];
    const candidates = (await provider.discoverMeta([...seedFor.keys()], true)).filter(ok);
    const scored = candidates.map((c): Scored & { seed: LibraryRow } => {
      const seed = seedFor.get(c.id)!;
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

  /** Well-rated games in my top genres and themes, scored by my taste profile. */
  private async madeForYou(
    provider: GameProvider,
    library: LibraryRow[],
    profile: Profile,
    ok: (c: ProviderCandidate) => boolean,
  ): Promise<Scored[]> {
    const ids = new Map<string, number>();
    for (const g of library) {
      for (const x of g.meta?.genres ?? []) ids.set(`genre:${x.name}`, x.id);
      for (const x of g.meta?.themes ?? []) ids.set(`theme:${x.name}`, x.id);
    }
    const top = (prefix: string, n: number) =>
      [...profile]
        .filter(([k, v]) => k.startsWith(prefix) && v >= 0.3 && ids.has(k))
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([k]) => ids.get(k)!);
    const genreIds = top("genre:", 3);
    const themeIds = top("theme:", 2);
    if (!genreIds.length && !themeIds.length) return [];
    const candidates = (await provider.popularIn({ genreIds, themeIds })).filter(ok);
    const out: Scored[] = [];
    for (const c of candidates) {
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
  ): Promise<Scored[]> {
    // Series of games I played and didn't dislike.
    const series = new Map<number, { name: string; w: number }>();
    for (const g of library) {
      const played = g.status !== "backlog" && g.status !== "wishlist";
      const w = weightOf(g);
      if (!played || w <= 0) continue;
      for (const s of g.meta?.series ?? []) {
        const cur = series.get(s.id);
        if (!cur || w > cur.w) series.set(s.id, { name: s.name, w });
      }
    }
    const topSeries = [...series].sort((a, b) => b[1].w - a[1].w || a[0] - b[0]).slice(0, 8);

    const studioNames = new Map<number, string>();
    for (const g of library) for (const d of g.meta?.developers ?? []) studioNames.set(d.id, d.name);
    const topStudios = [...studioNames.keys()]
      .map((id) => ({ id, v: profile.get(`dev:${id}`) ?? 0 }))
      .filter((s) => s.v >= 0.4)
      .sort((a, b) => b.v - a.v || a.id - b.id)
      .slice(0, 5);

    const out: Scored[] = [];
    const quality_ = (c: ProviderCandidate) => (c.releaseDate == null || c.releaseDate > nowSec ? 0.6 : quality(c));
    if (topSeries.length) {
      const wanted = new Map(topSeries);
      for (const c of (await provider.inSeries([...wanted.keys()])).filter(ok)) {
        const best = c.series.map((s) => ({ s, info: wanted.get(s.id) })).filter((x) => x.info).sort((a, b) => b.info!.w - a.info!.w)[0];
        if (!best) continue;
        const score = 0.6 * (best.info!.w / 1.3) + 0.2 * tasteScore(featuresOf(c), profile) + 0.2 * quality_(c);
        out.push({ c, score, why: `More in the ${shortName(best.info!.name)} series` });
      }
    }
    if (topStudios.length) {
      const since = nowSec - STUDIO_YEARS * 365 * 24 * 60 * 60;
      const strength = new Map(topStudios.map((s) => [s.id, s.v]));
      for (const c of (await provider.recentFromDevelopers([...strength.keys()], since)).filter(ok)) {
        const dev = c.developers.filter((d) => strength.has(d.id)).sort((a, b) => strength.get(b.id)! - strength.get(a.id)!)[0];
        if (!dev || out.some((s) => s.c.id === c.id)) continue;
        const score = 0.5 * strength.get(dev.id)! + 0.3 * tasteScore(featuresOf(c), profile) + 0.2 * quality_(c);
        out.push({ c, score, why: `New from ${studioNames.get(dev.id) ?? dev.name}` });
      }
    }
    return out;
  }
}

/** "Not into this genre" hides, counted per genre. */
function genreHides(rows: { reason: string | null; genre: string | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.reason === "genre" && r.genre) out.set(r.genre, (out.get(r.genre) ?? 0) + 1);
  return out;
}

/** "Mar 2024", from an ISO time. */
const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
