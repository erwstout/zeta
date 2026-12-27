import type { LibraryEntry, PlaySession } from "./library.ts";

// Rules for reading a library list, shared by the web app and what the server sends to Home Assistant.

/** Orders two times of play, oldest first. A day alone comes before a known moment on it. */
export const comparePlayed = (a: LibraryEntry["lastPlayed"], b: LibraryEntry["lastPlayed"]): number =>
  (a?.on ?? "").localeCompare(b?.on ?? "") || (a?.at ?? "").localeCompare(b?.at ?? "");

/** What I'm playing, last played (or started) first. The first one is "now playing". */
export const playingOrder = (list: LibraryEntry[]): LibraryEntry[] =>
  list.filter((e) => e.status === "playing").sort((a, b) => comparePlayed(b.lastPlayed, a.lastPlayed) || b.id - a.id);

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

/**
 * Time played over these sessions. A game's own session and Steam's on the same
 * day are likely the same play, so the larger counts (as playDays on the server).
 */
export function sessionsMinutes(sessions: PlaySession[]): number {
  const days = new Map<string, { own: number; steam: number }>();
  for (const s of sessions) {
    const key = `${s.entryId} ${s.playedOn}`;
    const day = days.get(key) ?? { own: 0, steam: 0 };
    day[s.fromSteam ? "steam" : "own"] += s.minutes ?? 0;
    days.set(key, day);
  }
  return [...days.values()].reduce((sum, d) => sum + Math.max(d.own, d.steam), 0);
}
