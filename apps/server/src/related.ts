import { and, eq } from "drizzle-orm";
import type { RelatedGame } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { games, libraryEntries } from "./db/schema.ts";
import { META_MAX_AGE_DAYS, versionsNotOwned } from "./discover/library.ts";
import { isReleased } from "./discover/score.ts";
import type { LibraryMeta } from "./discover/types.ts";
import { otherVersions } from "./discover/versions.ts";
import { providerImageUrl } from "./images.ts";
import { igdbIdOf } from "./library.ts";
import type { GameProvider, ProviderCandidate, SeriesHighlights } from "./providers/types.ts";
import { hidesVersions } from "./settings.ts";
import { DAY, HOUR } from "./time.ts";

/** Most games from the same series: a long series mustn't push out the similar games. */
const MAX_SERIES = 8;
/** Rated games asked for in the series: some to spare, for those that are the game itself or a version I don't want to see. */
const SERIES_ASKED = 24;
/** Most games in the row. */
const MAX_RELATED = 18;
/** A game's related games are asked for again after this. */
const CACHE_MS = 6 * HOUR;
/** Most games whose related games are kept in memory. */
const CACHE_MAX = 200;

/** What IGDB answered for one game. What the row shows of it depends on my library: see `row`. */
interface Found {
  /** Ids of the game's series. */
  series: Set<number>;
  inSeries: SeriesHighlights;
  /** In IGDB's order. */
  similar: ProviderCandidate[];
  /** The game's own other versions. Null until they are needed. */
  versions: number[] | null;
}

/**
 * Games related to one IGDB game: its series first (best known first, then
 * the next one coming), then the games IGDB lists as similar, in IGDB's order.
 * IGDB only sees this game's id, its series, its similar games and its other
 * versions: nothing else about my library. Answers are kept in memory for a
 * while; what I own isn't part of them, so it can't go stale here: other
 * versions of games I own are left out each time.
 */
export class RelatedGames {
  private readonly cache = new Map<number, { at: number } & Found>();
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  async get(provider: GameProvider, igdbId: number): Promise<RelatedGame[]> {
    const at = this.now().getTime();
    const cached = this.cache.get(igdbId);
    if (cached && at - cached.at < CACHE_MS) return this.row(provider, igdbId, cached);
    const found = { at, ...(await this.find(provider, igdbId)) };
    // Oldest answer out first.
    this.cache.delete(igdbId);
    this.cache.set(igdbId, found);
    const [oldest] = this.cache.keys();
    if (this.cache.size > CACHE_MAX && oldest !== undefined) this.cache.delete(oldest);
    return this.row(provider, igdbId, found);
  }

  /** Other versions of my games (this one too, if it is mine), unless I have them too or turned hiding off. */
  private async hiddenVersions(provider: GameProvider, igdbId: number, found: Found): Promise<Set<number>> {
    if (!(await hidesVersions(this.db))) return new Set();
    const rows = await this.db
      .select({ source: games.source, sourceId: games.sourceId, meta: games.discoverMeta })
      .from(games)
      .innerJoin(libraryEntries, eq(libraryEntries.gameId, games.id))
      .where(eq(games.source, "igdb"))
      .all();
    const mine = rows.map((g) => ({ igdbId: igdbIdOf(g), meta: g.meta }));
    const hide = versionsNotOwned(mine);
    const game = mine.find((g) => g.igdbId === igdbId);
    if (!game) return hide;
    // A game added a moment ago has none stored yet. A failed lookup is tried again on the next visit.
    if (!game.meta?.versions) found.versions ??= (await otherVersions(provider, [igdbId]))?.get(igdbId) ?? null;
    const owned = new Set(mine.map((g) => g.igdbId));
    for (const id of found.versions ?? []) if (!owned.has(id)) hide.add(id);
    return hide;
  }

  private async find(provider: GameProvider, igdbId: number): Promise<Found> {
    const meta = (await this.storedMeta(igdbId)) ?? (await provider.discoverMeta([igdbId], false))[0];
    const none: SeriesHighlights = { rated: [], next: null, unrated: [] };
    if (!meta) return { series: new Set(), inSeries: none, similar: [], versions: [] };
    const series = new Set(meta.series.map((s) => s.id));
    const [inSeries, similar] = await Promise.all([
      series.size ? provider.seriesHighlights([...series], SERIES_ASKED, this.now().getTime() / 1000) : none,
      provider.discoverMeta(meta.similar, true),
    ]);
    const rank = new Map(meta.similar.map((id, i) => [id, i]));
    similar.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    return { series, inSeries, similar, versions: null };
  }

  private async row(provider: GameProvider, igdbId: number, found: Found): Promise<RelatedGame[]> {
    const { inSeries } = found;
    const anything = inSeries.rated.length || inSeries.next || inSeries.unrated.length || found.similar.length;
    if (!anything) return [];
    const hide = await this.hiddenVersions(provider, igdbId, found);
    const nowSec = this.now().getTime() / 1000;
    const ok = (c: ProviderCandidate) => c.id !== igdbId && !hide.has(c.id);

    const unrated = inSeries.unrated.filter(ok);
    // Few have rated a game that isn't out: the next one (dated, else announced) keeps a place among the well-known ones.
    const coming = unrated.filter((c) => !isReleased(c, nowSec)).sort((a, b) => (a.releaseDate ?? Number.MAX_VALUE) - (b.releaseDate ?? Number.MAX_VALUE));
    const next = [...(inSeries.next && ok(inSeries.next) ? [inSeries.next] : []), ...coming].slice(0, 1);
    const rated = inSeries.rated.filter((c) => ok(c) && c.id !== next[0]?.id);
    const series = [...rated.slice(0, MAX_SERIES - next.length), ...next, ...unrated.filter((c) => c.id !== next[0]?.id)].slice(0, MAX_SERIES);
    const others = found.similar.filter((c) => ok(c) && !c.series.some((s) => found.series.has(s.id)));

    const toRelated =
      (relation: RelatedGame["relation"]) =>
      (c: ProviderCandidate): RelatedGame => ({
        igdbId: c.id,
        title: c.title,
        relation,
        releaseYear: c.releaseYear,
        comingSoon: !isReleased(c, nowSec),
        genres: c.genres.map((g) => g.name),
        summary: c.summary,
        coverUrl: providerImageUrl("cover", c.coverImageId),
      });
    return [...series.map(toRelated("series")), ...others.map(toRelated("similar"))].slice(0, MAX_RELATED);
  }

  /** The series and similar games Discover already keeps for a library game, unless they are old. */
  private async storedMeta(igdbId: number): Promise<LibraryMeta | null> {
    const row = await this.db
      .select({ meta: games.discoverMeta, at: games.discoverMetaAt })
      .from(games)
      .where(and(eq(games.source, "igdb"), eq(games.sourceId, String(igdbId))))
      .get();
    if (!row?.meta || !row.at) return null;
    return this.now().getTime() - Date.parse(row.at) < META_MAX_AGE_DAYS * DAY ? row.meta : null;
  }
}
