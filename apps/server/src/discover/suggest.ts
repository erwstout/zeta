import type { DiscoverRowId, PickKey } from "@zeta/shared";
import type { GameProvider, ProviderCandidate } from "../providers/types.ts";
import { DAY } from "../time.ts";
import { type LibraryRow, suggestable } from "./library.ts";
import { featuresOf, isReleased, monthYear, type Profile, quality, shortName, starsLabel, tasteScore, topLikes, weightOf } from "./score.ts";

/** Suggesting new games: asks IGDB for candidates, then chooses and scores them here. Writes nothing. */

/** Picks per row. */
const ROW_SIZE = 12;
/** Studios' games from the last this many years count as new. */
const STUDIO_YEARS = 3;
/** Most games kept in the pool that Discover's filters search. */
const POOL_SIZE = 1500;

/** A scored suggestion, before it is stored. */
export interface Scored {
  c: ProviderCandidate;
  score: number;
  why: string;
}

export interface Suggestions {
  /** Each row's picks, best first. */
  picks: { row: DiscoverRowId; s: Scored }[];
  /** Every candidate seen, best first: what filters search. */
  pool: Scored[];
}

/**
 * New games for my library and taste. What IGDB is asked says nothing about
 * my ratings or favorites: see the Discover class.
 */
export async function suggest(
  provider: GameProvider,
  {
    library,
    hidden,
    hideVersions,
    profile,
    nowSec,
  }: { library: LibraryRow[]; hidden: ReadonlySet<PickKey>; hideVersions: boolean; profile: Profile; nowSec: number },
): Promise<Suggestions> {
  const picks: Suggestions["picks"] = [];
  /** Best reason kept per game. */
  const pool = new Map<number, Scored>();
  const canSuggest = suggestable(library, hidden, hideVersions);
  const taken = new Set<number>();
  const ok = (c: ProviderCandidate) => !taken.has(c.id) && canSuggest({ igdbId: c.id, title: c.title, releaseYear: c.releaseYear });
  const okReleased = (c: ProviderCandidate) => ok(c) && isReleased(c, nowSec);

  // Most specific first, so a game shows in the row with the best reason.
  const claim = (row: DiscoverRowId, list: Scored[]) => {
    const fresh = list.filter((s) => ok(s.c));
    for (const s of fresh) {
      const cur = pool.get(s.c.id);
      if (!cur || s.score > cur.score) pool.set(s.c.id, s);
    }
    // IGDB can list a game twice, e.g. when it is in two series asked about in separate queries: its best entry counts.
    let left = ROW_SIZE;
    for (const s of fresh.sort(bestFirst)) {
      if (!left) break;
      if (taken.has(s.c.id)) continue;
      taken.add(s.c.id);
      picks.push({ row, s });
      left--;
    }
  };
  // Fixed public lists, the same for everyone. Fetched once: rows and the pool share them.
  const popular = await provider.popular();
  const recent = await provider.recentAndUpcoming(nowSec - (STUDIO_YEARS * 365 * DAY) / 1000, nowSec);
  claim("series", await seriesAndStudios(provider, library, profile, ok, nowSec, recent));
  claim("loved", await becauseYouLoved(provider, library, profile, okReleased));
  claim("forYou", madeForYou(popular, profile, okReleased));
  // Everything else on the public lists joins the pool with a general reason.
  for (const c of [...popular, ...recent]) {
    if (pool.has(c.id) || !ok(c)) continue;
    pool.set(c.id, { c, score: 0.7 * tasteScore(featuresOf(c), profile) + 0.3 * quality(c), why: generalWhy(c, profile, nowSec) });
  }
  return { picks, pool: [...pool.values()].sort(bestFirst).slice(0, POOL_SIZE) };
}

const wasPlayed = (g: LibraryRow) => g.status !== "backlog" && g.status !== "wishlist";

const bestFirst = (a: Scored, b: Scored) => b.score - a.score || a.c.id - b.c.id;

/** IGDB's similar games for my favorites: top rated, or finished when unrated. */
async function becauseYouLoved(provider: GameProvider, library: LibraryRow[], profile: Profile, ok: (c: ProviderCandidate) => boolean): Promise<Scored[]> {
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
  // Ask about the similar games of every game I played or rated, not just favorites,
  // so the query doesn't reveal which ones I love. Favorites are picked here. All of
  // them, however many: any cut would drop some favorites' games, or show which they are.
  const ask = new Set<number>();
  for (const g of library) {
    if (!wasPlayed(g) && g.rating == null) continue;
    for (const id of g.meta?.similar.slice(0, 10) ?? []) ask.add(id);
  }
  const askIds = [...ask].sort((a, b) => a - b);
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
  const seen = new Set<number>();
  return scored.sort(bestFirst).filter((s) => {
    // A repeat would use up one of the favorite's 4.
    if (seen.has(s.c.id)) return false;
    seen.add(s.c.id);
    const n = perSeed.get(s.seed.entryId) ?? 0;
    perSeed.set(s.seed.entryId, n + 1);
    return n < 4;
  });
}

/** Well-rated games (a fixed public list) that fit my taste profile, scored here. */
function madeForYou(popular: ProviderCandidate[], profile: Profile, ok: (c: ProviderCandidate) => boolean): Scored[] {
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
async function seriesAndStudios(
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
    if (!wasPlayed(g)) continue;
    const w = weightOf(g);
    for (const s of g.meta?.series ?? []) {
      const cur = series.get(s.id);
      if (!cur || w > cur.w) series.set(s.id, { name: s.name, w });
    }
  }
  // Every played series is asked about, disliked ones too, so the query isn't
  // a ranking. Series I didn't enjoy are dropped when scoring.
  const askSeries = [...series.keys()].sort((a, b) => a - b);

  const studioNames = new Map<number, string>();
  for (const g of library) for (const d of g.meta?.developers ?? []) studioNames.set(d.id, d.name);
  const topStudios = [...studioNames.keys()]
    .map((id) => ({ id, v: profile.get(`dev:${id}`) ?? 0 }))
    .filter((s) => s.v >= 0.4)
    .sort((a, b) => b.v - a.v || a.id - b.id)
    .slice(0, 5);

  const out: Scored[] = [];
  /** A game that isn't out has no ratings yet: a little above average. */
  const qualityOrUpcoming = (c: ProviderCandidate) => (isReleased(c, nowSec) ? quality(c) : 0.6);
  if (askSeries.length) {
    for (const c of (await provider.inSeries(askSeries)).filter(ok)) {
      const best = c.series
        .flatMap((s) => {
          const info = series.get(s.id);
          return info && info.w > 0 ? [info] : [];
        })
        .sort((a, b) => b.w - a.w)[0];
      if (!best) continue;
      const score = 0.6 * (best.w / 1.3) + 0.2 * tasteScore(featuresOf(c), profile) + 0.2 * qualityOrUpcoming(c);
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
      const score = 0.5 * dev.v + 0.3 * tasteScore(featuresOf(c), profile) + 0.2 * qualityOrUpcoming(c);
      out.push({ c, score, why: `New from ${studioNames.get(dev.id) ?? dev.name}` });
    }
  }
  return out;
}

/** Why a pool game that no row claimed: my taste first, else what players think. */
export function generalWhy(c: ProviderCandidate, profile: Profile, nowSec: number): string {
  if (!isReleased(c, nowSec)) {
    return c.releaseDate != null ? `Coming ${monthYear(new Date(c.releaseDate * 1000).toISOString())}` : "Coming soon";
  }
  const likes = topLikes(c, profile);
  if (likes.length) return `You like ${likes.join(" and ")}`;
  if (c.releaseDate != null && nowSec - c.releaseDate <= (365 * DAY) / 1000) return "Out in the last year";
  if (c.rating != null && c.rating >= 85 && c.ratingCount >= 20) return "Loved by players";
  return "Popular with players";
}
