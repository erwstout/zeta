import { type LibraryEntry, type PlaytimeStats, z } from "@zeta/shared";
import type { Bar } from "@zeta/ui";
import { completedIn, countedSteamMinutes, countsAsFinished, timeToBeat } from "./games.ts";
import { optionalParam } from "./search.ts";

/** A calendar year, or everything. */
export type Period = number | "all";

/**
 * Years worth a chip, a bar or a link. Dates can be mistyped (0202, 2206):
 * those count in all time, but don't get a year of their own.
 */
const inRange = (year: number) => Number.isInteger(year) && year >= 1970 && year <= new Date().getFullYear() + 1;

const statsSearchSchema = z.object({
  /** Left out: this year. */
  year: optionalParam(z.union([z.literal("all"), z.coerce.number().refine(inRange)])),
});
export type StatsSearch = z.infer<typeof statsSearchSchema>;

export const validateStatsSearch = (search: Record<string, unknown>): StatsSearch => statsSearchSchema.parse(search);

export interface RankedGame {
  entry: LibraryEntry;
  minutes: number;
}

/** A platform or genre and the games in it. */
export interface RankedGroup {
  name: string;
  minutes: number;
  games: number;
}

export interface Stats {
  minutes: number;
  sessions: number;
  /** Sessions with no time. */
  untimed: number;
  days: number;
  /** Games with a session (or, for all time, with any playtime). */
  gamesPlayed: number;
  /** Part of `minutes` from before ZETA. Only in all time: it has no date. */
  earlierMinutes: number;
  /** Part of `minutes` only Steam counted. Only in all time: it has no date either. */
  steamMinutes: number;
  /** Logged minutes by month, or by year for all time. */
  bars: Bar[];
  barsBy: "month" | "year";
  /** Most played first; only games with time. */
  games: RankedGame[];
  platforms: RankedGroup[];
  genres: RankedGroup[];
  /** Latest finish first. */
  finished: LibraryEntry[];
}

const yearOf = (month: string) => Number(month.slice(0, 4));

/** Years to pick from, newest first: this one, and any with a session or a finish. A finish left out keeps its year here, so it can be brought back. */
export function statYears(entries: LibraryEntry[], playtime: PlaytimeStats, thisYear = new Date().getFullYear()): number[] {
  const years = new Set([thisYear, ...playtime.days.map((d) => d.year).filter(inRange)]);
  for (const e of entries) {
    const year = Number(e.finishedOn?.slice(0, 4));
    if (inRange(year) && completedIn(e, year)) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

function groupBy(games: RankedGame[], names: (e: LibraryEntry) => string[]): RankedGroup[] {
  const groups = new Map<string, RankedGroup>();
  for (const { entry, minutes } of games) {
    for (const name of new Set(names(entry))) {
      const g = groups.get(name) ?? { name, minutes: 0, games: 0 };
      groups.set(name, { name, minutes: g.minutes + minutes, games: g.games + 1 });
    }
  }
  return [...groups.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name));
}

function monthBars(months: PlaytimeStats["months"], year: number): Bar[] {
  const totals = Array.from({ length: 12 }, () => 0);
  for (const m of months) if (yearOf(m.month) === year) totals[Number(m.month.slice(5)) - 1]! += m.minutes;
  return totals.map((value, i) => {
    const date = new Date(year, i, 1);
    return {
      label: date.toLocaleDateString(undefined, { month: "narrow" }),
      name: date.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
      value,
    };
  });
}

/** One bar per year, gaps included. From seven years on, the labels shorten to fit. */
function yearBars(months: PlaytimeStats["months"], first: number, last: number): Bar[] {
  const totals = new Map<number, number>();
  for (const m of months) totals.set(yearOf(m.month), (totals.get(yearOf(m.month)) ?? 0) + m.minutes);
  const short = last - first >= 6;
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const year = first + i;
    return { label: short ? `’${String(year).slice(2)}` : String(year), name: String(year), value: totals.get(year) ?? 0 };
  });
}

export function periodStats(entries: LibraryEntry[], playtime: PlaytimeStats, period: Period): Stats {
  const all = period === "all";
  const byId = new Map(entries.map((e) => [e.id, e]));
  // A game deleted a moment ago may still have rows here: leave them out.
  const months = playtime.months.filter((m) => byId.has(m.entryId) && (all || yearOf(m.month) === period));

  const minutesById = new Map<number, number>();
  for (const m of months) minutesById.set(m.entryId, (minutesById.get(m.entryId) ?? 0) + m.minutes);
  let earlierMinutes = 0;
  let steamMinutes = 0;
  if (all) {
    for (const e of entries) {
      const earlier = e.earlier?.minutes ?? 0;
      const own = (minutesById.get(e.id) ?? 0) + earlier;
      // The larger of the two, as in minutesPlayed: Steam's hours may hold the same play.
      const steam = Math.max(0, countedSteamMinutes(e) - own);
      if (!earlier && !steam) continue;
      earlierMinutes += earlier;
      steamMinutes += steam;
      minutesById.set(e.id, own + steam);
    }
  }
  const games = [...minutesById]
    .flatMap(([id, minutes]) => (minutes > 0 ? [{ entry: byId.get(id)!, minutes }] : []))
    .sort((a, b) => b.minutes - a.minutes || a.entry.game.title.localeCompare(b.entry.game.title));

  const played = months.map((m) => yearOf(m.month)).filter(inRange);
  const [first, last] = [Math.min(...played), Math.max(...played)];
  // All time within a single year would be one lonely bar: show its months.
  const barYear = all ? (first === last ? first : null) : period;

  return {
    minutes: games.reduce((sum, g) => sum + g.minutes, 0),
    sessions: months.reduce((sum, m) => sum + m.sessions, 0),
    untimed: months.reduce((sum, m) => sum + m.untimed, 0),
    days: playtime.days.reduce((sum, d) => sum + (all || d.year === period ? d.days : 0), 0),
    gamesPlayed: minutesById.size,
    earlierMinutes,
    steamMinutes,
    bars: played.length === 0 ? [] : barYear !== null ? monthBars(months, barYear) : yearBars(months, first, last),
    barsBy: barYear !== null ? "month" : "year",
    games,
    platforms: groupBy(games, (e) => e.platforms),
    genres: groupBy(games, (e) => e.game.genres),
    // Ignoring a game is about yearly stats, so all time has every completed game.
    finished: entries
      .filter((e) => (all ? e.status === "completed" : countsAsFinished(e, period)))
      .sort((a, b) => (b.finishedOn ?? "").localeCompare(a.finishedOn ?? "") || b.id - a.id),
  };
}

/** The backlog as it stands, and the time left to beat it, going by the games that have a time to beat. */
export function backlogStats(entries: LibraryEntry[]) {
  const backlog = entries.filter((e) => e.status === "backlog");
  const left = backlog.flatMap((e) => {
    const ttb = timeToBeat(e);
    return ttb ? [Math.max(0, ttb.minutes - e.minutesPlayed)] : [];
  });
  return { count: backlog.length, timed: left.length, minutesLeft: left.reduce((sum, m) => sum + m, 0) };
}
