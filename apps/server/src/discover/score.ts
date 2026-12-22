import type { GameStatus } from "@zeta/shared";
import type { GameMeta, Named } from "./types.ts";

/** A library game, as Discover scores it. */
export interface LibraryGame {
  entryId: number;
  igdbId: number | null;
  title: string;
  status: GameStatus;
  /** Half stars, 1 to 10. */
  rating: number | null;
  /** Logged plus Steam playtime. */
  minutes: number;
  /** Genre names from the library (also set for manual games). */
  genres: string[];
  meta: GameMeta | null;
}

/** Feature keys: `genre:<name>`, `theme:<name>`, `dev:<id>`. */
export type Profile = Map<string, number>;

/** Each "not into this genre" hide lowers the genre by this much (the top liked feature is 1). */
export const GENRE_HIDE_PENALTY = 0.6;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * How much a game says about my taste, about -1 (disliked) to 1.3 (loved).
 * The rating counts most. Without one, the status hints: finished is good,
 * dropped is bad, owning it is mild interest. Hours played add a little.
 */
export function weightOf(g: Pick<LibraryGame, "rating" | "status" | "minutes">): number {
  let w: number;
  if (g.rating != null) w = (g.rating - 5) / 5;
  else if (g.status === "completed") w = 0.5;
  else if (g.status === "playing") w = 0.3;
  else if (g.status === "dropped") w = -0.5;
  else if (g.status === "paused") w = 0;
  else w = 0.1;
  // Up to +0.3, at about 100 hours. Not for games I clearly disliked.
  if (g.minutes > 0 && w > -0.5) w += Math.min(0.3, Math.log10(1 + g.minutes / 60) * 0.15);
  return clamp(w, -1, 1.3);
}

/** A game's features. Library genres stand in when IGDB details are missing (manual games). */
export function featuresOf(meta: Pick<GameMeta, "genres" | "themes" | "developers"> | null, genres: string[] = []): string[] {
  const out = new Set<string>();
  for (const g of meta?.genres.length ? meta.genres.map((x) => x.name) : genres) out.add(`genre:${g}`);
  for (const t of meta?.themes ?? []) out.add(`theme:${t.name}`);
  for (const d of meta?.developers ?? []) out.add(`dev:${d.id}`);
  return [...out];
}

/**
 * My taste profile: each feature's weight, summed over my games and damped
 * by how often it shows up, so one loved game doesn't outweigh ten liked
 * ones. Scaled so the top feature is 1. `genreHides` counts "not into this
 * genre" hides per genre name.
 */
export function buildProfile(games: LibraryGame[], genreHides: Map<string, number> = new Map()): Profile {
  const sums = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const g of games) {
    const w = weightOf(g);
    for (const f of featuresOf(g.meta, g.genres)) {
      sums.set(f, (sums.get(f) ?? 0) + w);
      counts.set(f, (counts.get(f) ?? 0) + 1);
    }
  }
  const profile: Profile = new Map();
  for (const [f, sum] of sums) profile.set(f, sum / Math.sqrt((counts.get(f) ?? 0) + 1));
  const top = Math.max(0, ...profile.values());
  if (top > 0) for (const [f, v] of profile) profile.set(f, v / top);
  for (const [genre, n] of genreHides) {
    const key = `genre:${genre}`;
    profile.set(key, (profile.get(key) ?? 0) - GENRE_HIDE_PENALTY * n);
  }
  return profile;
}

/** How well a game fits my taste, roughly -1 to 1. */
export function tasteScore(features: string[], profile: Profile): number {
  if (!features.length) return 0;
  let sum = 0;
  for (const f of features) sum += profile.get(f) ?? 0;
  return clamp(sum / Math.sqrt(features.length), -1.5, 1.5);
}

/** IGDB's rating as 0–1. Few votes pull it toward a neutral 0.6; no rating is 0.5. */
export function quality(c: { rating: number | null; ratingCount: number }): number {
  if (c.rating == null) return 0.5;
  const trust = Math.min(1, c.ratingCount / 20);
  return (c.rating / 100) * trust + 0.6 * (1 - trust);
}

/** "Role-playing (RPG)" → "Role-playing": shorter for a why line. */
export const shortName = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").trim() || name;

/** The genres and themes of a game I like most, best first. */
export function topLikes(meta: Pick<GameMeta, "genres" | "themes">, profile: Profile, n = 2, min = 0.25): string[] {
  const named: [string, Named][] = [
    ...meta.genres.map((g): [string, Named] => [`genre:${g.name}`, g]),
    ...meta.themes.map((t): [string, Named] => [`theme:${t.name}`, t]),
  ];
  return named
    .map(([key, x]) => ({ name: shortName(x.name), v: profile.get(key) ?? 0 }))
    .filter((x) => x.v >= min)
    .sort((a, b) => b.v - a.v)
    .map((x) => x.name)
    .filter((name, i, all) => all.indexOf(name) === i)
    .slice(0, n);
}

/** "5 stars", "4.5 stars", "1 star", from half stars. */
export function starsLabel(rating: number): string {
  const stars = rating / 2;
  return `${stars} star${stars === 1 ? "" : "s"}`;
}

/**
 * Minutes played, for scoring. Steam's counter may already hold hours logged
 * or entered as earlier playtime in ZETA, so take the larger of the two
 * rather than adding them. This undercounts hours split across platforms
 * (100h on PlayStation as earlier playtime plus 20h on Steam gives 100h):
 * fine for a taste weight, which flattens big totals anyway.
 */
export function playedMinutes({ logged, earlier, steam }: { logged: number; earlier: number | null; steam: number | null }): number {
  return Math.max(logged + (earlier ?? 0), steam ?? 0);
}

/** "About 6 hours to beat", from minutes. */
export function ttbLabel(minutes: number): string {
  if (minutes < 60) return "Under an hour to beat";
  const hours = Math.round(minutes / 60);
  return `About ${hours} hour${hours === 1 ? "" : "s"} to beat`;
}

/** "Mar 2024", from an ISO time. */
export const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Out yet: a past release date, or (with no date) ratings from players.
 * An old game IGDB has no date for isn't "Coming soon".
 */
export function isReleased(g: { releaseDate: number | null; ratingCount: number }, nowSec: number): boolean {
  return g.releaseDate != null ? g.releaseDate <= nowSec : g.ratingCount > 0;
}
