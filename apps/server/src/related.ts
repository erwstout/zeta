import { and, eq } from "drizzle-orm";
import type { RelatedGame } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { games } from "./db/schema.ts";
import { META_MAX_AGE_DAYS } from "./discover/library.ts";
import { isReleased } from "./discover/score.ts";
import type { GameMeta } from "./discover/types.ts";
import { providerImageUrl } from "./images.ts";
import type { GameProvider, ProviderCandidate } from "./providers/types.ts";
import { DAY, HOUR } from "./time.ts";

/** Most games from the same series: a long series mustn't push out the similar games. */
const MAX_SERIES = 8;
/** Most games in the row. */
const MAX_RELATED = 18;
/** A game's related games are asked for again after this. */
const CACHE_MS = 6 * HOUR;
/** Most games whose related games are kept in memory. */
const CACHE_MAX = 200;

/**
 * Games related to one IGDB game: its series first (best known first, then
 * the next one coming), then the games IGDB lists as similar, in IGDB's order.
 * IGDB only sees this game's id, its series and its similar games: nothing
 * about my library. Answers are kept in memory for a while; what I own isn't
 * part of them, so it can't go stale here.
 */
export class RelatedGames {
  private readonly cache = new Map<number, { at: number; games: RelatedGame[] }>();
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  async get(provider: GameProvider, igdbId: number): Promise<RelatedGame[]> {
    const at = this.now().getTime();
    const cached = this.cache.get(igdbId);
    if (cached && at - cached.at < CACHE_MS) return cached.games;
    const found = await this.find(provider, igdbId);
    // Oldest answer out first.
    this.cache.delete(igdbId);
    this.cache.set(igdbId, { at, games: found });
    const [oldest] = this.cache.keys();
    if (this.cache.size > CACHE_MAX && oldest !== undefined) this.cache.delete(oldest);
    return found;
  }

  private async find(provider: GameProvider, igdbId: number): Promise<RelatedGame[]> {
    const meta = (await this.storedMeta(igdbId)) ?? (await provider.discoverMeta([igdbId], false))[0];
    if (!meta) return [];
    const nowSec = this.now().getTime() / 1000;
    const seriesIds = new Set(meta.series.map((s) => s.id));
    const [inSeries, similar] = await Promise.all([
      seriesIds.size ? provider.seriesHighlights([...seriesIds], MAX_SERIES + 1, nowSec) : { rated: [], next: null, unrated: [] },
      provider.discoverMeta(meta.similar, true),
    ]);

    const notSelf = (c: ProviderCandidate) => c.id !== igdbId;
    const unrated = inSeries.unrated.filter(notSelf);
    // Few have rated a game that isn't out: the next one (dated, else announced) keeps a place among the well-known ones.
    const next = [...(inSeries.next ? [inSeries.next] : []), ...unrated.filter((c) => c.releaseDate == null && !isReleased(c, nowSec))]
      .filter(notSelf)
      .slice(0, 1);
    const rated = inSeries.rated.filter((c) => notSelf(c) && c.id !== next[0]?.id);
    const series = [...rated.slice(0, MAX_SERIES - next.length), ...next, ...unrated.filter((c) => c.id !== next[0]?.id)].slice(0, MAX_SERIES);

    const rank = new Map(meta.similar.map((id, i) => [id, i]));
    const others = similar
      .filter((c) => notSelf(c) && !c.series.some((s) => seriesIds.has(s.id)))
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));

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
  private async storedMeta(igdbId: number): Promise<GameMeta | null> {
    const row = await this.db
      .select({ meta: games.discoverMeta, at: games.discoverMetaAt })
      .from(games)
      .where(and(eq(games.source, "igdb"), eq(games.sourceId, String(igdbId))))
      .get();
    if (!row?.meta || !row.at) return null;
    return this.now().getTime() - Date.parse(row.at) < META_MAX_AGE_DAYS * DAY ? row.meta : null;
  }
}
