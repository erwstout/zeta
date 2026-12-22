import { type DiscoverPick, entryKey, type PickKey } from "@zeta/shared";
import { imageUrl } from "../images.ts";
import { DAY } from "../time.ts";
import type { LibraryRow } from "./library.ts";
import { featuresOf, monthYear, type Profile, tasteScore, ttbLabel } from "./score.ts";

/** Picks from my own backlog: worked out on each request, from local data only. */

/** Backlog picks of each kind (short, forgotten). */
const BACKLOG_EACH = 6;
/** "Short and sweet": time to beat at most this, in minutes. */
const SHORT_MINUTES = 10 * 60;
/** "Forgotten gems": in the backlog at least this long. */
const FORGOTTEN_DAYS = 30;

/** Backlog games that can be picked: not queued already, not hidden. */
const waitingGames = (library: LibraryRow[], hidden: ReadonlySet<PickKey>) =>
  library.filter((g) => g.status === "backlog" && !g.queued && !hidden.has(entryKey(g.entryId)));

const isForgotten = (g: LibraryRow, now: Date) => Date.parse(g.createdAt) <= now.getTime() - FORGOTTEN_DAYS * DAY;
const backlogSince = (g: LibraryRow) => `In your backlog since ${monthYear(g.createdAt)}`;

/**
 * Games I own and haven't started, not already queued: short ones that fit
 * my taste, and ones that have waited longest. Alternated, short first.
 */
export function backlogPicks(library: LibraryRow[], profile: Profile, hidden: ReadonlySet<PickKey>, now: Date): DiscoverPick[] {
  const waiting = waitingGames(library, hidden);
  const taste = (g: LibraryRow) => tasteScore(featuresOf(g.meta, g.genres), profile);
  const short = waiting
    .flatMap((g) => (g.ttbMinutes != null && g.ttbMinutes > 0 && g.ttbMinutes <= SHORT_MINUTES ? [{ ...g, ttbMinutes: g.ttbMinutes }] : []))
    .sort((a, b) => taste(b) - taste(a) || a.ttbMinutes - b.ttbMinutes || a.entryId - b.entryId)
    .slice(0, BACKLOG_EACH);
  const picked = new Set(short.map((g) => g.entryId));
  const forgotten = waiting
    .filter((g) => !picked.has(g.entryId) && isForgotten(g, now))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.entryId - b.entryId)
    .slice(0, BACKLOG_EACH);
  const out: DiscoverPick[] = [];
  for (let i = 0; i < Math.max(short.length, forgotten.length); i++) {
    const s = short[i];
    const f = forgotten[i];
    if (s) out.push(backlogPick(s, ttbLabel(s.ttbMinutes)));
    if (f) out.push(backlogPick(f, backlogSince(f)));
  }
  return out;
}

/** Every backlog game that can be picked, best fit first: what a filtered view searches. */
export function backlogByTaste(library: LibraryRow[], profile: Profile, hidden: ReadonlySet<PickKey>, now: Date): DiscoverPick[] {
  return waitingGames(library, hidden)
    .map((g) => ({ g, taste: tasteScore(featuresOf(g.meta, g.genres), profile) }))
    .sort((a, b) => b.taste - a.taste || a.g.entryId - b.g.entryId)
    .map(({ g }) => {
      if (g.ttbMinutes != null && g.ttbMinutes > 0) return backlogPick(g, ttbLabel(g.ttbMinutes));
      return backlogPick(g, isForgotten(g, now) ? backlogSince(g) : "In your backlog");
    });
}

function backlogPick(g: LibraryRow, why: string): DiscoverPick {
  return {
    key: entryKey(g.entryId),
    igdbId: g.igdbId,
    entryId: g.entryId,
    title: g.title,
    releaseYear: g.releaseYear,
    coverUrl: imageUrl(g.coverPath),
    heroUrl: imageUrl(g.heroPath),
    genres: g.meta?.genres.map((x) => x.name) ?? g.genres,
    summary: g.summary,
    why,
    comingSoon: false,
  };
}
