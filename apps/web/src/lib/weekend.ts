import { entryKey, type LibraryEntry, type PickKey } from "@zeta/shared";
import { formatMinutes, type PickSummary } from "@zeta/ui";
import { igdbArtSeed, igdbIdOf, timeToBeat } from "./games.ts";

/** Free hours to choose from. */
export const weekendHours = ["5", "10", "15", "20"] as const;
export type WeekendHours = (typeof weekendHours)[number];
export const DEFAULT_WEEKEND_HOURS: WeekendHours = "10";

export interface WeekendGame {
  entry: LibraryEntry;
  /** Time to beat minus what I've played. Always above zero. */
  minutesLeft: number;
  /** Goes by my own estimate, not the game database's. */
  mine: boolean;
}

/** Playing, then paused, then Up next, then the rest of the backlog. Null: not a game to finish now. */
function group(e: LibraryEntry): number | null {
  if (e.status === "playing") return 0;
  if (e.status === "paused") return 1;
  if (e.status === "backlog") return e.upNextPosition != null ? 2 : 3;
  return null;
}

/**
 * Games I own and haven't finished, with how much is left. Games with no time
 * to beat are left out, and so are those played past it: there's no telling
 * how much is left.
 */
export function finishable(entries: LibraryEntry[], hidden: ReadonlySet<PickKey>): WeekendGame[] {
  return entries.flatMap((entry) => {
    const ttb = timeToBeat(entry);
    if (!ttb || group(entry) === null || hidden.has(entryKey(entry.id))) return [];
    const minutesLeft = ttb.minutes - entry.minutesPlayed;
    return minutesLeft > 0 ? [{ entry, minutesLeft, mine: ttb.mine }] : [];
  });
}

/** I've started it: playing or paused. */
export const isStarted = ({ entry }: WeekendGame) => entry.status === "playing" || entry.status === "paused";

/**
 * The games that fit in the time. Started ones first, closest to done first;
 * then Up next in its order; then the backlog, fullest weekend first (so more
 * time brings up longer games, not the same short ones).
 */
export function fitsWeekend(games: WeekendGame[], hours: WeekendHours): WeekendGame[] {
  const within = (a: WeekendGame, b: WeekendGame, g: number) => {
    if (g === 2) return (a.entry.upNextPosition ?? 0) - (b.entry.upNextPosition ?? 0);
    return g === 3 ? b.minutesLeft - a.minutesLeft : a.minutesLeft - b.minutesLeft;
  };
  return games
    .filter((g) => g.minutesLeft <= Number(hours) * 60)
    .map((game) => ({ game, g: group(game.entry) ?? 3 }))
    .sort((a, b) => a.g - b.g || within(a.game, b.game, a.g) || a.game.entry.id - b.game.entry.id)
    .map(({ game }) => game);
}

/** An estimate reads better without odd minutes: over an hour, up to the next half hour (up, so "~5h" always fits in 5h). */
const roughly = (minutes: number) => formatMinutes(minutes > 60 ? Math.ceil(minutes / 30) * 30 : minutes);

/** "Paused, ~3h left", "Up next, ~8h to beat". Short: a card has two lines for it. */
export function weekendWhy({ entry, minutesLeft, mine }: WeekendGame): string {
  const time = `~${roughly(minutesLeft)} ${entry.minutesPlayed > 0 ? "left" : "to beat"}${mine ? " (your est.)" : ""}`;
  if (entry.status === "playing") return `Playing, ${time}`;
  if (entry.status === "paused") return `Paused, ${time}`;
  return entry.upNextPosition != null ? `Up next, ${time}` : time;
}

/** A game as a pick card shows it. The action follows its status: log what I'm playing, start the rest. */
export function weekendPick(game: WeekendGame): PickSummary {
  const { entry } = game;
  return {
    id: String(entry.id),
    title: entry.game.title,
    coverUrl: entry.game.coverUrl,
    artSeed: igdbArtSeed(igdbIdOf(entry)),
    releaseYear: entry.game.releaseYear,
    why: weekendWhy(game),
    ...(entry.status === "playing" ? { actionLabel: "Log", actionIcon: "plus" as const, actionVariant: "ghost" as const } : {}),
  };
}
