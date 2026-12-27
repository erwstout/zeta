import type { LibraryEntry } from "./library.ts";

// Rules for reading a library list, shared by the web app and what the server sends to Home Assistant.

/** What I'm playing, most recently started first. The first one is "now playing". */
export const playingOrder = (list: LibraryEntry[]): LibraryEntry[] =>
  list.filter((e) => e.status === "playing").sort((a, b) => (b.startedOn ?? "").localeCompare(a.startedOn ?? "") || b.id - a.id);

/** The queued entries of a library list, in Up next order. */
export const upNextOrder = (list: LibraryEntry[]): LibraryEntry[] =>
  list
    .flatMap((e) => (e.upNextPosition == null ? [] : [{ e, at: e.upNextPosition }]))
    .sort((a, b) => a.at - b.at)
    .map(({ e }) => e);

/** Completed, with a finish date in this year, whether or not it counts in the year's total. */
export const completedIn = (entry: LibraryEntry, year: number) => entry.status === "completed" && !!entry.finishedOn?.startsWith(String(year));

/** Does this game count in the year's "Finished in" total? */
export const countsAsFinished = (entry: LibraryEntry, year = new Date().getFullYear()) => entry.finishCounts && completedIn(entry, year);

/**
 * The one time to beat to show on a card: IGDB's normal time, else rushed,
 * else 100%, else my own estimate. Null when there is none.
 */
export function timeToBeat(entry: LibraryEntry): { minutes: number; mine: boolean } | null {
  const t = entry.game.timeToBeat;
  const igdb = t?.normal ?? t?.rushed ?? t?.complete;
  if (igdb) return { minutes: igdb, mine: false };
  return entry.customTtbMinutes ? { minutes: entry.customTtbMinutes, mine: true } : null;
}

/** Percent of the time to beat played so far, 0–100, or undefined. */
export function progressPercent(entry: LibraryEntry): number | undefined {
  const ttb = timeToBeat(entry);
  if (!ttb || !entry.minutesPlayed) return undefined;
  return Math.min(100, Math.round((entry.minutesPlayed / ttb.minutes) * 100));
}
