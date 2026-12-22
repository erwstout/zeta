import type { RelatedGame } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { isReleased } from "./discover/index.ts";
import { entryIdForIgdb } from "./library.ts";
import type { GameProvider } from "./providers/types.ts";

/** Most games from the same series: a long series mustn't push out the similar games. */
const MAX_SERIES = 8;
/** Most games in the row. */
const MAX_RELATED = 18;

/**
 * Games related to one IGDB game: its series first (best known first), then
 * the games IGDB lists as similar, in IGDB's order. IGDB only sees this game's
 * id, its series and its similar games: nothing about my library.
 */
export async function relatedGames(db: Db, provider: GameProvider, igdbId: number, now = new Date()): Promise<RelatedGame[]> {
  const [game] = await provider.discoverMeta([igdbId], false);
  if (!game) return [];
  const [inSeries, similar] = await Promise.all([
    game.series.length ? provider.inSeries(game.series.map((s) => s.id)) : [],
    provider.discoverMeta(game.similar, true),
  ]);

  // A game in several of the series comes back once per batch: keep one.
  const series = [...new Map(inSeries.map((c) => [c.id, c])).values()]
    .filter((c) => c.id !== igdbId)
    .sort((a, b) => b.ratingCount - a.ratingCount || a.id - b.id)
    .slice(0, MAX_SERIES);
  const seriesIds = new Set(inSeries.map((c) => c.id));
  const rank = new Map(game.similar.map((id, i) => [id, i]));
  const others = similar
    .filter((c) => c.id !== igdbId && !seriesIds.has(c.id))
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));

  const related = [...series, ...others].slice(0, MAX_RELATED);
  const inLibrary = await entryIdForIgdb(db, related.map((c) => c.id));
  return related.map((c) => ({
    igdbId: c.id,
    title: c.title,
    relation: seriesIds.has(c.id) ? "series" : "similar",
    releaseYear: c.releaseYear,
    comingSoon: !isReleased(c, now.getTime() / 1000),
    genres: c.genres.map((g) => g.name),
    summary: c.summary,
    // Through the server: the browser never talks to IGDB.
    coverUrl: c.coverImageId ? `/api/lookups/cover/${c.coverImageId}` : null,
    inLibrary: inLibrary.get(c.id) ?? null,
  }));
}
