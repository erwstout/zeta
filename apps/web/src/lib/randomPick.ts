import type { GameStatus, LibraryEntry } from "@zeta/shared";
import { formatMinutes, type ReelRun, type Rng } from "@zeta/ui";
import { formatDate } from "./format.ts";
import { timeToBeat, timeToBeatLabel } from "./games.ts";

/** Which games go on the reel. Wishlist (not owned), playing and dropped games never do. */
const sourceStatuses = {
  backlog: ["backlog"],
  paused: ["paused"],
  finished: ["completed"],
  all: ["backlog", "paused", "completed"],
} satisfies Record<string, GameStatus[]>;
export type PickSource = keyof typeof sourceStatuses;
export const sourceLabels: Record<PickSource, string> = { backlog: "Backlog", paused: "Paused", finished: "Finished", all: "All of these" };

/** By time to beat. Games without one only come up under "any". */
const lengthFits = {
  any: () => true,
  short: (h: number) => h < 10,
  medium: (h: number) => h >= 10 && h < 30,
  long: (h: number) => h >= 30,
} satisfies Record<string, (hours: number) => boolean>;
export type PickLength = keyof typeof lengthFits;
export const lengthLabels: Record<PickLength, string> = { any: "Any length", short: "Under 10h", medium: "10–30h", long: "30h+" };

const inSource = (source: PickSource) => (e: LibraryEntry) => sourceStatuses[source].some((s) => s === e.status);
const inLength = (length: PickLength) => (e: LibraryEntry) => {
  if (length === "any") return true;
  const ttb = timeToBeat(e);
  return !!ttb && lengthFits[length](ttb.minutes / 60);
};

export interface PickChoice<V> {
  value: V;
  count: number;
}

/**
 * The games in the running, and the choices worth showing. A choice with no
 * games is left out, and falls back to the first that has some.
 */
export function pickPool(entries: LibraryEntry[], want: { source: PickSource; length: PickLength }) {
  const counted = (["backlog", "paused", "finished"] as const)
    .map((value) => ({ value, count: entries.filter(inSource(value)).length }))
    .filter((s) => s.count > 0);
  const sources: PickChoice<PickSource>[] =
    counted.length > 1 ? [...counted, { value: "all", count: counted.reduce((n, s) => n + s.count, 0) }] : counted;
  const source = sources.find((s) => s.value === want.source)?.value ?? sources[0]?.value ?? "backlog";

  const games = entries.filter(inSource(source));
  const timed = (["short", "medium", "long"] as const)
    .map((value) => ({ value, count: games.filter(inLength(value)).length }))
    .filter((l) => l.count > 0);
  const lengths: PickChoice<PickLength>[] = timed.length ? [{ value: "any", count: games.length }, ...timed] : [];
  const length = lengths.find((l) => l.value === want.length)?.value ?? "any";

  return { source, sources, length, lengths, pool: games.filter(inLength(length)) };
}

/**
 * A fair pick: every game has the same chance. Games already spun up wait until
 * the rest have had a turn, and the same game never comes up twice in a row.
 * `seen` is oldest first; the new one comes back with the pick.
 */
export function pickRandom(pool: LibraryEntry[], seen: readonly number[], rng: Rng = Math.random) {
  let round = seen;
  let fresh = pool.filter((e) => !round.includes(e.id));
  if (!fresh.length) {
    // A new round for this pool only: other filters keep their turns.
    const ids = new Set(pool.map((e) => e.id));
    const last = seen.filter((id) => ids.has(id)).at(-1);
    round = seen.filter((id) => !ids.has(id));
    fresh = pool.length > 1 ? pool.filter((e) => e.id !== last) : pool;
  }
  const entry = fresh[Math.floor(rng() * fresh.length)];
  return entry ? { entry, seen: [...round, entry.id] } : null;
}

/** Random pick's state, kept while the app is open. */
export interface RandomPickState {
  source: PickSource;
  length: PickLength;
  /** Games that had their turn, oldest first. */
  seen: number[];
  /** `seen` once the current spin lands. A spin cut short by a filter change costs no turn. */
  seenOnLanding: number[];
  run: ReelRun;
  /** The game the reel is heading for, or landed on. */
  entryId: number | null;
}

/** One line on the pick's story so far. */
export function pickNote(e: LibraryEntry): string | undefined {
  if (e.upNextPosition != null) return `Number ${e.upNextPosition} in Up next`;
  if (e.status === "backlog") return `In your library since ${formatDate(e.createdAt)}`;
  if (e.status === "paused" && e.minutesPlayed) return `${formatMinutes(e.minutesPlayed)} played so far`;
  if (e.status === "completed" && e.finishedOn) return `Finished ${formatDate(e.finishedOn)}`;
  return undefined;
}

/** "PlayStation 5 · ~25h to beat". */
export const pickMeta = (e: LibraryEntry) => [e.platforms.join(", "), timeToBeatLabel(e)].filter(Boolean).join(" · ") || undefined;
