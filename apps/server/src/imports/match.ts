import { eq } from "drizzle-orm";
import type { ImportCandidate, ImportItem, ImportRow, ImportTarget } from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { games, libraryEntries } from "../db/schema.ts";
import { shownCoverPath } from "../db/art.ts";
import { imageUrl, providerImageUrl } from "../images.ts";
import { igdbIdOf, normalizeTitle } from "../library.ts";
import { type GameProvider, LookupsOffError, ProviderError, type ProviderSearchHit } from "../providers/types.ts";
import { log } from "../log.ts";

/** After this many games in a row IGDB didn't answer for, it isn't asked about the rest. */
export const MAX_FAILED_SEARCHES = 3;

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
        igdbId: igdbIdOf(r),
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
  coverUrl: providerImageUrl("thumb", h.coverImageId),
});

const targetOf = (c: ImportCandidate): ImportTarget => (c.type === "entry" ? { type: "entry", entryId: c.entryId } : { type: "igdb", igdbId: c.igdbId });

/** The platform fits: either side has none, or they share it. */
const platformFits = (row: ImportRow, o: Owned) => !row.platform || !o.platforms.length || o.platforms.includes(row.platform);

/** The year fits: either side has none, or they match (a remake shares its title). */
export const yearFits = (row: ImportRow, o: { releaseYear?: number | null }) => !row.releaseYear || !o.releaseYear || o.releaseYear === row.releaseYear;

export interface MatchOptions {
  /** Null when lookups are off: only the library is matched. */
  provider: GameProvider | null;
  /** IGDB ids for the rows' Steam apps, when known. */
  steamToIgdb?: Map<number, number>;
  /**
   * Nobody looks at the matches before they are applied, so only the same Steam app or IGDB game is sure (auto):
   * a match by title goes to review. A title IGDB doesn't answer for is left out of the items and told here instead.
   */
  onUnanswered?: (row: ImportRow) => void;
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
 *
 * A title IGDB doesn't answer for needs a look too, and the rest carry on: a
 * big library takes many minutes. Only when IGDB answered nothing at all does
 * its error end the import.
 */
export async function matchRows(library: LibraryIndex, rows: ImportRow[], options: MatchOptions): Promise<ImportItem[]> {
  const { provider, steamToIgdb = new Map(), onUnanswered, onProgress } = options;
  const items: ImportItem[] = [];
  const searches = provider && new Searches(provider, !!onUnanswered);
  const unattended = !!onUnanswered;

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
      const sameGame = sameTitle.length === 1 ? fits[0] : undefined;
      if (sameGame && !unattended) {
        item("auto", { type: "entry", entryId: sameGame.entryId }, [entryCandidate(sameGame)]);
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
                coverUrl: providerImageUrl("thumb", details.coverImageId),
              }
            : steamGame;
          const mine = sameTitle.map(entryCandidate);
          item("review", sameGame ? { type: "entry", entryId: sameGame.entryId } : { type: "igdb", igdbId }, [igdb, ...mine], sameTitleReason(row, sameTitle));
        } else item("auto", { type: "igdb", igdbId }, [steamGame]);
      } else {
        const answer = searches && key ? await searches.find(row.title) : [];
        if (answer === "unanswered" && onUnanswered) {
          onUnanswered(row);
          await onProgress?.(index + 1);
          continue;
        }
        const hits = Array.isArray(answer) ? answer : [];
        const exact = hits.filter((h) => normalizeTitle(h.title) === key && yearFits(row, h));
        const ordered = [...exact, ...hits.filter((h) => !exact.includes(h))].map(igdbCandidate);
        const candidates = [...sameTitle.map(entryCandidate), ...ordered];
        const [best] = candidates;
        if (best && sameTitle.length) {
          item("review", targetOf(best), candidates, sameTitleReason(row, sameTitle));
        } else if (best && exact.length === 1 && !unattended) {
          item("auto", targetOf(best), candidates);
        } else if (best) {
          item("review", targetOf(best), candidates, exactReason(exact.length));
        } else if (answer === "unanswered") {
          item("review", { type: "manual" }, [], "IGDB didn't answer. Import it again later, or add it by hand");
        } else {
          item("notFound", { type: "manual" }, [], provider && answer !== "off" ? "Not found on IGDB" : "Game lookups are off");
        }
      }
    }
    await onProgress?.(index + 1);
  }
  return items;
}

/** Why a game found on IGDB by its title needs a look. */
const exactReason = (exact: number) =>
  exact > 1 ? "Several IGDB games have this title" : exact ? "Found on IGDB by its title only" : "No exact title match on IGDB";

/** Why a same-title library game wasn't merged on its own. */
function sameTitleReason(row: ImportRow, sameTitle: Owned[]): string {
  const [o, another] = sameTitle;
  if (!o || another) return "Several games in your library have this title";
  if (!yearFits(row, o)) return `Same title, different year (${row.releaseYear} vs ${o.releaseYear})`;
  if (!platformFits(row, o)) return "Same title, different platform";
  return "Same title already in your library";
}

/** What a search came to: hits, no answer from IGDB, or lookups turned off since the import started. */
type Answer = ProviderSearchHit[] | "unanswered" | "off";

/** One import's title searches. */
class Searches {
  /** Several rows of the same title (one per platform) share one search. */
  private readonly answers = new Map<string, Answer>();
  /** Titles in a row that IGDB didn't answer for. */
  private failed = 0;
  private answered = false;
  private stopped: "unanswered" | "off" | null = null;
  private readonly provider: GameProvider;
  /** Never end the import with IGDB's error: the titles it didn't answer for say so themselves. */
  private readonly keepGoing: boolean;

  constructor(provider: GameProvider, keepGoing: boolean) {
    this.provider = provider;
    this.keepGoing = keepGoing;
  }

  async find(title: string): Promise<Answer> {
    // A title with no letters or numbers normalizes to nothing: go by the title itself.
    const key = normalizeTitle(title) || title;
    const known = this.answers.get(key) ?? this.stopped;
    if (known) return known;
    const answer = await this.ask(title);
    // "unanswered" isn't kept: a later row with this title asks again.
    if (Array.isArray(answer)) this.answers.set(key, answer);
    return answer;
  }

  private async ask(title: string): Promise<Answer> {
    try {
      // Once more after a failure: most are a dropped connection or a busy server.
      const hits = await this.provider.search(title).catch((err: unknown) => {
        if (err instanceof ProviderError && !err.badCredentials) return this.provider.search(title);
        throw err;
      });
      this.failed = 0;
      this.answered = true;
      return hits;
    } catch (err) {
      if (err instanceof LookupsOffError) return this.stop("off");
      if (!(err instanceof ProviderError)) throw err;
      this.failed++;
      if (!err.badCredentials && this.failed < MAX_FAILED_SEARCHES) return "unanswered";
      if (!this.answered && !this.keepGoing) throw err;
      log.warn(`Import: IGDB stopped answering, so the rest of the titles aren't looked up: ${err.message}`);
      return this.stop("unanswered");
    }
  }

  private stop(why: "unanswered" | "off"): Answer {
    this.stopped = why;
    return why;
  }
}
