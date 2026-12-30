import type { GameRatings, TimeToBeat } from "@zeta/shared";
import { AppError, networkErrorMessage } from "../errors.ts";
import type { GameMeta } from "../discover/types.ts";

/** A search hit from a game database. */
export interface ProviderSearchHit {
  id: number;
  title: string;
  releaseYear: number | null;
  platforms: string[];
  /** Provider image id for a small cover, if any. */
  coverImageId: string | null;
}

/** Facts the game page shows: the About section's, and what others think of the game. */
export interface GameFacts {
  /** The first release's day, YYYY-MM-DD. Null unless the database knows the exact day. */
  releasedOn: string | null;
  /** Developers' names. */
  studios: string[];
  gameModes: string[];
  ratings: GameRatings;
}

/** Full details for adding a game. */
export interface ProviderGame extends GameFacts {
  id: number;
  title: string;
  releaseYear: number | null;
  /** Unix seconds. Null = no date yet. */
  releaseDate: number | null;
  genres: string[];
  summary: string | null;
  platforms: string[];
  coverImageId: string | null;
  /** Wide art for the hero: an artwork, else a screenshot. */
  heroImageId: string | null;
  /** In minutes. Null when the database has none. */
  timeToBeat: TimeToBeat | null;
}

/** An expansion or DLC of a base game. */
export interface ProviderAddon extends Omit<ProviderSearchHit, "platforms"> {
  kind: "expansion" | "dlc";
}

/** A game as Discover sees it: what to show, plus what to score with. */
export interface ProviderCandidate extends GameMeta {
  id: number;
  title: string;
  releaseYear: number | null;
  /** Unix seconds. Null = no date yet. */
  releaseDate: number | null;
  summary: string | null;
  coverImageId: string | null;
  /** Wide art (an IGDB artwork), if any. */
  heroImageId: string | null;
  /** IGDB's 0–100 rating (critics and players), if rated. */
  rating: number | null;
  ratingCount: number;
}

/** A library game's details, kept up to date: what Discover needs, plus the facts and time to beat its page shows. */
export interface ProviderLibraryGame extends ProviderCandidate, GameFacts {
  /** In minutes. Null when the database has none, undefined when its answer doesn't say for sure. */
  timeToBeat: TimeToBeat | null | undefined;
}

/** How IGDB links a game to its other versions. Each list is by IGDB id. */
export interface VersionLinks {
  id: number;
  /** Unix seconds. Null = no date yet. */
  releaseDate: number | null;
  /** The same game again: remasters, ports and expanded versions. */
  sameGame: number[];
  remakes: number[];
  /** The main game, when this is an edition of it (a Gold edition). */
  editionOf: number | null;
}

export interface SeriesHighlights {
  rated: ProviderCandidate[];
  next: ProviderCandidate | null;
  unrated: ProviderCandidate[];
}

export type ImageSize = "thumb" | "cover" | "cover-large" | "hero" | "screenshot" | "screenshot-full";

/**
 * A game database. IGDB is the only one now; RAWG or SteamGridDB (extra art)
 * can be added behind this later. All calls run on the server, never in the
 * browser.
 */
export interface GameProvider {
  search(query: string): Promise<ProviderSearchHit[]>;
  /** Null when the id is unknown. */
  game(id: number): Promise<ProviderGame | null>;
  /** Image ids of the game's screenshots, in the database's order. */
  screenshots(id: number): Promise<string[]>;
  /** Expansions and DLC whose parent is this game. */
  addons(id: number): Promise<ProviderAddon[]>;
  /** IGDB game ids for Steam app ids. Apps IGDB doesn't know are left out. */
  steamGames(appIds: number[]): Promise<Map<number, number>>;
  /**
   * Discover details for these games. `mainOnly` leaves out DLC, bundles
   * and editions (for suggestions).
   */
  discoverMeta(ids: number[], mainOnly: boolean): Promise<ProviderCandidate[]>;
  /** Details of games in my library, whatever type they are. */
  libraryGames(ids: number[]): Promise<ProviderLibraryGame[]>;
  /** Version links of these games, and of every game that lists one of them as its remaster, remake, port or expanded version. */
  versionLinks(ids: number[]): Promise<VersionLinks[]>;
  /**
   * A fixed list of well-rated, well-known games (about 1,500). The same for everyone:
   * nothing about my taste goes into the query; picks are scored locally.
   */
  popular(): Promise<ProviderCandidate[]>;
  /**
   * A fixed list of well-known games released since `since` (unix seconds),
   * plus the most anticipated upcoming ones. The same for everyone; studio
   * matches are found locally.
   */
  recentAndUpcoming(since: number, now: number): Promise<ProviderCandidate[]>;
  /** Main games in these series (IGDB collections), released or not. */
  inSeries(seriesIds: number[]): Promise<ProviderCandidate[]>;
  /**
   * The best-known games of these series, most rated first (`limit` of them),
   * the next one coming after `now` (unix seconds), and some that nobody has rated.
   */
  seriesHighlights(seriesIds: number[], limit: number, now: number): Promise<SeriesHighlights>;
  /** Downloads an image. */
  image(imageId: string, size: ImageSize): Promise<Uint8Array<ArrayBuffer>>;
}

/** Something needs the game database and it can't be used: lookups are off or no key is saved, maybe since a moment ago. */
export class LookupsOffError extends AppError {
  constructor() {
    super("Game lookups are off or no IGDB key is set", 409);
  }
}

/** The provider could not be reached, or rejected us. */
export class ProviderError extends AppError {
  /** True when the credentials were refused. */
  readonly badCredentials: boolean;

  constructor(message: string, badCredentials = false) {
    super(message, badCredentials ? 400 : 502);
    this.badCredentials = badCredentials;
  }
}

/** Runs a network step (a request, or reading its answer): a dropped connection or timeout is a ProviderError naming the `service`. */
export async function reaching<T>(service: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (err) {
    throw new ProviderError(`Can't reach ${service}: ${networkErrorMessage(err)}`);
  }
}
