import { and, eq, gt, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { igdbKey, type PickKey } from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { shownArt } from "../db/art.ts";
import { factColumns } from "../db/facts.ts";
import { games, libraryEntries, upNext } from "../db/schema.ts";
import { igdbIdOf, minutesByEntry, normalizeTitle, playedMinutes } from "../library.ts";
import type { GameProvider } from "../providers/types.ts";
import { DAY } from "../time.ts";
import type { LibraryGame } from "./score.ts";

/** My library as Discover sees it, and which new games it rules out. */

/** Library details from IGDB are fetched again after this. */
export const META_MAX_AGE_DAYS = 30;
/** The same for games that aren't out yet, may not be, or just came out: their dates and ratings still move. */
const MOVING_MAX_AGE_DAYS = 7;
/** How long a game counts as just out. Most ratings come in by then. */
const JUST_OUT_DAYS = 60;

export interface LibraryRow extends LibraryGame {
  createdAt: string;
  coverPath: string | null;
  heroPath: string | null;
  releaseYear: number | null;
  releasedOn: string | null;
  summary: string | null;
  ttbMinutes: number | null;
  queued: boolean;
}

/** Every library game with what scoring needs. */
export async function loadLibrary(db: Db): Promise<LibraryRow[]> {
  const [rows, logged, queued] = await Promise.all([
    db.select({ entry: libraryEntries, game: games }).from(libraryEntries).innerJoin(games, eq(games.id, libraryEntries.gameId)).all(),
    minutesByEntry(db),
    db.select({ entryId: upNext.entryId }).from(upNext).all(),
  ]);
  const inQueue = new Set(queued.map((q) => q.entryId));
  return rows.map(({ entry, game }) => ({
    entryId: entry.id,
    igdbId: igdbIdOf(game),
    title: game.title,
    status: entry.status,
    rating: entry.rating,
    // Steam's hours count here with playtime sync off too, unlike in Played: for taste, old hours are still a good sign.
    minutes: playedMinutes({ logged: logged.get(entry.id) ?? 0, earlier: entry.earlierMinutes, steam: entry.steamMinutes }),
    genres: game.genres,
    meta: game.discoverMeta ?? null,
    createdAt: entry.createdAt,
    coverPath: shownArt(game, "cover"),
    heroPath: shownArt(game, "hero"),
    releaseYear: game.releaseYear,
    releasedOn: game.releasedOn,
    summary: game.summary,
    // Like the game page: my own estimate only counts while IGDB has no time.
    ttbMinutes: game.ttbNormal ?? game.ttbRushed ?? game.ttbComplete ?? entry.customTtbMinutes,
    queued: inQueue.has(entry.id),
  }));
}

/** Whether a game says what I like: I rated it, started it, or put in an hour. One I only own doesn't. */
export const showsTaste = (g: LibraryRow) => g.rating != null || (g.status !== "backlog" && g.status !== "wishlist") || g.minutes >= 60;

/**
 * Fetches IGDB details for library games that have none, or old ones: what
 * Discover scores with, and the facts, ratings and time to beat on the game's page.
 * Release dates move, so the year is brought up to date too. A time to beat is
 * an average of what players sent in: it changes, and goes when IGDB drops it.
 * It stays when IGDB's answer doesn't say for sure.
 */
export async function updateLibraryMeta(db: Db, provider: GameProvider, now: Date): Promise<void> {
  const olderThan = (days: number) => lt(games.discoverMetaAt, new Date(now.getTime() - days * DAY).toISOString());
  const justOut = new Date(now.getTime() - JUST_OUT_DAYS * DAY).toISOString().slice(0, 10);
  // No exact day and a year that wasn't over at `justOut` (or no year): it may be just out, or not out yet.
  const moving = or(
    gt(games.releasedOn, justOut),
    and(isNull(games.releasedOn), or(isNull(games.releaseYear), gte(games.releaseYear, Number(justOut.slice(0, 4))))),
  );
  const stale = await db
    .select({ id: games.id, sourceId: games.sourceId })
    .from(games)
    .innerJoin(libraryEntries, eq(libraryEntries.gameId, games.id))
    .where(and(eq(games.source, "igdb"), or(isNull(games.discoverMetaAt), olderThan(META_MAX_AGE_DAYS), and(moving, olderThan(MOVING_MAX_AGE_DAYS)))))
    .all();
  const byIgdb = new Map(stale.filter((g) => g.sourceId).map((g) => [Number(g.sourceId), g.id]));
  if (!byIgdb.size) return;
  const found = await provider.libraryGames([...byIgdb.keys()]);
  const at = now.toISOString();
  await db.transaction(async (tx) => {
    for (const c of found) {
      const id = byIgdb.get(c.id);
      if (id == null) continue;
      const meta = { genres: c.genres, themes: c.themes, developers: c.developers, series: c.series, similar: c.similar };
      await tx
        .update(games)
        .set({
          discoverMeta: meta,
          discoverMetaAt: at,
          releaseYear: c.releaseYear,
          ...factColumns(c),
          ...(c.timeToBeat !== undefined && {
            ttbRushed: c.timeToBeat?.rushed ?? null,
            ttbNormal: c.timeToBeat?.normal ?? null,
            ttbComplete: c.timeToBeat?.complete ?? null,
          }),
          updatedAt: sql`${games.updatedAt}`,
        })
        .where(eq(games.id, id))
        .run();
    }
    // Games IGDB no longer knows: mark them checked so they aren't asked for on every refresh.
    const known = new Set(found.map((c) => c.id));
    const missing = [...byIgdb].filter(([igdbId]) => !known.has(igdbId)).map(([, id]) => id);
    if (missing.length) {
      await tx
        .update(games)
        .set({ discoverMetaAt: at, updatedAt: sql`${games.updatedAt}` })
        .where(inArray(games.id, missing))
        .run();
    }
  });
}

/**
 * Whether a new game can be suggested: not in my library (by IGDB id, or by
 * title for games added by hand) and not hidden.
 */
export function suggestable(library: LibraryRow[], hidden: ReadonlySet<PickKey>) {
  const owned = new Set(library.flatMap((g) => (g.igdbId ? [g.igdbId] : [])));
  const ownedByHand = handAdded(library);
  return (g: { igdbId: number; title: string; releaseYear: number | null }) => !owned.has(g.igdbId) && !ownedByHand(g) && !hidden.has(igdbKey(g.igdbId));
}

/**
 * Whether a suggestion matches a game I added by hand (no IGDB id to compare).
 * Title and year must both match, so owning a 2005 game doesn't hide its
 * 2018 reboot. A missing year on either side matches on title alone.
 */
function handAdded(library: { igdbId: number | null; title: string; releaseYear: number | null }[]) {
  const byTitle = new Map<string, (number | null)[]>();
  for (const g of library) {
    if (g.igdbId != null) continue;
    const key = normalizeTitle(g.title);
    byTitle.set(key, [...(byTitle.get(key) ?? []), g.releaseYear]);
  }
  return (c: { title: string; releaseYear: number | null }) =>
    (byTitle.get(normalizeTitle(c.title)) ?? []).some((y) => y == null || c.releaseYear == null || y === c.releaseYear);
}

/** "Not into this genre" hides, counted per genre. */
export function genreHides(rows: { reason: string | null; genre: string | null }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.reason === "genre" && r.genre) out.set(r.genre, (out.get(r.genre) ?? 0) + 1);
  return out;
}
