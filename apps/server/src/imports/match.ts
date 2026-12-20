import { eq } from "drizzle-orm";
import type { ImportCandidate, ImportItem, ImportRow, ImportTarget } from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { games, libraryEntries } from "../db/schema.ts";
import { shownCoverPath } from "../db/art.ts";
import { imageUrl } from "../images.ts";
import { normalizeTitle } from "../library.ts";
import type { GameProvider, ProviderSearchHit } from "../providers/types.ts";

/** Most candidates offered for one game on the review screen. */
const MAX_CANDIDATES = 5;

interface Owned {
  entryId: number;
  title: string;
  releaseYear: number | null;
  platforms: string[];
  coverUrl: string | null;
  igdbId: number | null;
  steamAppId: number | null;
}

/** The library, indexed for matching. */
export class LibraryIndex {
  readonly bySteam = new Map<number, Owned>();
  readonly byIgdb = new Map<number, Owned>();
  readonly byTitle = new Map<string, Owned[]>();

  static async load(db: Db): Promise<LibraryIndex> {
    const rows = await db
      .select({
        entryId: libraryEntries.id,
        platforms: libraryEntries.platforms,
        steamAppId: libraryEntries.steamAppId,
        title: games.title,
        releaseYear: games.releaseYear,
        source: games.source,
        sourceId: games.sourceId,
        coverPath: shownCoverPath,
      })
      .from(libraryEntries)
      .innerJoin(games, eq(games.id, libraryEntries.gameId))
      .all();
    const index = new LibraryIndex();
    for (const r of rows) {
      index.add({
        entryId: r.entryId,
        title: r.title,
        releaseYear: r.releaseYear,
        platforms: r.platforms,
        coverUrl: imageUrl(r.coverPath),
        igdbId: r.source === "igdb" && r.sourceId ? Number(r.sourceId) : null,
        steamAppId: r.steamAppId,
      });
    }
    return index;
  }

  add(o: Owned) {
    if (o.steamAppId != null) this.bySteam.set(o.steamAppId, o);
    if (o.igdbId != null) this.byIgdb.set(o.igdbId, o);
    const key = normalizeTitle(o.title);
    if (key) this.byTitle.set(key, [...(this.byTitle.get(key) ?? []), o]);
  }
}

const entryCandidate = (o: Owned): ImportCandidate => ({
  type: "entry",
  entryId: o.entryId,
  title: o.title,
  releaseYear: o.releaseYear,
  platforms: o.platforms,
  coverUrl: o.coverUrl,
});

const igdbCandidate = (h: ProviderSearchHit): ImportCandidate => ({
  type: "igdb",
  igdbId: h.id,
  title: h.title,
  releaseYear: h.releaseYear,
  platforms: h.platforms,
  coverUrl: h.coverImageId ? `/api/lookups/thumb/${h.coverImageId}` : null,
});

const targetOf = (c: ImportCandidate): ImportTarget =>
  c.type === "entry" ? { type: "entry", entryId: c.entryId } : { type: "igdb", igdbId: c.igdbId };

/** The platform fits: either side has none, or they share it. */
const platformFits = (row: ImportRow, o: Owned) => !row.platform || !o.platforms.length || o.platforms.includes(row.platform);

/** The year fits: either side has none, or they match (a remake shares its title). */
const yearFits = (row: ImportRow, o: Owned) => !row.releaseYear || !o.releaseYear || o.releaseYear === row.releaseYear;

export interface MatchOptions {
  /** Null when lookups are off: only the library is matched. */
  provider: GameProvider | null;
  /** IGDB ids for the rows' Steam apps, when known. */
  steamToIgdb?: Map<number, number>;
  /** Called after each row. */
  onProgress?: (done: number) => Promise<void> | void;
}

/**
 * Matches imported games to the library and IGDB.
 *
 * Same Steam app or same IGDB game as a library entry: merge into it (auto).
 * Library games with no IGDB link fall back to title + platform. A known IGDB
 * game not in the library, or one exact IGDB title hit: add it (auto).
 * Anything less sure needs a look; no IGDB hit at all is "not found" and
 * would be added by hand. Nothing is written here.
 */
export async function matchRows(library: LibraryIndex, rows: ImportRow[], options: MatchOptions): Promise<ImportItem[]> {
  const { provider, steamToIgdb = new Map(), onProgress } = options;
  const items: ImportItem[] = [];
  // Several rows of the same title (one per platform) share one search.
  const searches = new Map<string, Promise<ProviderSearchHit[]>>();

  for (const [index, row] of rows.entries()) {
    const item = (state: ImportItem["state"], target: ImportTarget, candidates: ImportCandidate[] = [], reason: string | null = null) =>
      items.push({ index, row, state, target, candidates: candidates.slice(0, MAX_CANDIDATES), reason });

    const igdbId = row.steamAppId != null ? steamToIgdb.get(row.steamAppId) : undefined;
    const bySteam = row.steamAppId != null ? library.bySteam.get(row.steamAppId) : undefined;
    const byIgdb = igdbId != null ? library.byIgdb.get(igdbId) : undefined;
    const known = bySteam ?? byIgdb;
    if (known) {
      item("auto", { type: "entry", entryId: known.entryId }, [entryCandidate(known)]);
    } else {
      const key = normalizeTitle(row.title);
      // Same title, not already tied to a different IGDB game or Steam app.
      const sameTitle = (library.byTitle.get(key) ?? []).filter(
        (o) => (igdbId == null || o.igdbId == null) && (row.steamAppId == null || o.steamAppId == null),
      );
      const fits = sameTitle.filter((o) => platformFits(row, o) && yearFits(row, o));
      if (fits.length === 1 && sameTitle.length === 1) {
        item("auto", { type: "entry", entryId: fits[0]!.entryId }, [entryCandidate(fits[0]!)]);
      } else if (igdbId != null) {
        // IGDB knows this Steam game and it's not in the library: add it.
        // A same-title game on another platform still gets a look.
        const steamGame: ImportCandidate = { type: "igdb", igdbId, title: row.title, releaseYear: row.releaseYear ?? null, platforms: [], coverUrl: null };
        if (sameTitle.length) {
          // It needs a look: show IGDB's own title, year and cover, not just Steam's name.
          const details = provider ? await provider.game(igdbId).catch(() => null) : null;
          const igdb: ImportCandidate = details
            ? {
                ...steamGame,
                title: details.title,
                releaseYear: details.releaseYear,
                platforms: details.platforms,
                coverUrl: details.coverImageId ? `/api/lookups/thumb/${details.coverImageId}` : null,
              }
            : steamGame;
          item("review", { type: "igdb", igdbId }, [igdb, ...sameTitle.map(entryCandidate)], sameTitleReason(row, sameTitle));
        } else item("auto", { type: "igdb", igdbId }, [steamGame]);
      } else {
        const hits = provider && key ? await search(provider, searches, row.title) : [];
        const exact = hits.filter((h) => normalizeTitle(h.title) === key && (!row.releaseYear || !h.releaseYear || h.releaseYear === row.releaseYear));
        const ordered = [...exact, ...hits.filter((h) => !exact.includes(h))].map(igdbCandidate);
        const candidates = [...sameTitle.map(entryCandidate), ...ordered];
        if (sameTitle.length) {
          item("review", targetOf(candidates[0]!), candidates, sameTitleReason(row, sameTitle));
        } else if (exact.length === 1) {
          item("auto", targetOf(ordered[0]!), candidates);
        } else if (ordered.length) {
          item("review", targetOf(ordered[0]!), candidates, exact.length ? "Several IGDB games have this title" : "No exact title match on IGDB");
        } else {
          item("notFound", { type: "manual" }, [], provider ? "Not found on IGDB" : "Game lookups are off");
        }
      }
    }
    await onProgress?.(index + 1);
  }
  return items;
}

/** Why a same-title library game wasn't merged on its own. */
function sameTitleReason(row: ImportRow, sameTitle: Owned[]): string {
  if (sameTitle.length > 1) return "Several games in your library have this title";
  const o = sameTitle[0]!;
  if (!yearFits(row, o)) return `Same title, different year (${row.releaseYear} vs ${o.releaseYear})`;
  if (!platformFits(row, o)) return "Same title, different platform";
  return "Same title already in your library";
}

async function search(provider: GameProvider, cache: Map<string, Promise<ProviderSearchHit[]>>, title: string) {
  const key = normalizeTitle(title);
  let hits = cache.get(key);
  if (!hits) {
    hits = provider.search(title);
    cache.set(key, hits);
  }
  return hits;
}
