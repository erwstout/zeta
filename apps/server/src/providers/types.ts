import type { TimeToBeat } from "@zeta/shared";

/** A search hit from a game database. */
export interface ProviderSearchHit {
  id: number;
  title: string;
  releaseYear: number | null;
  platforms: string[];
  /** Provider image id for a small cover, if any. */
  coverImageId: string | null;
}

/** Full details for adding a game. */
export interface ProviderGame {
  id: number;
  title: string;
  releaseYear: number | null;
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

export type ImageSize = "thumb" | "cover" | "hero";

/**
 * A game database. IGDB is the only one now; RAWG or SteamGridDB (extra art)
 * can be added behind this later. All calls run on the server, never in the
 * browser.
 */
export interface GameProvider {
  search(query: string): Promise<ProviderSearchHit[]>;
  /** Null when the id is unknown. */
  game(id: number): Promise<ProviderGame | null>;
  /** Expansions and DLC whose parent is this game. */
  addons(id: number): Promise<ProviderAddon[]>;
  /** IGDB game ids for Steam app ids. Apps IGDB doesn't know are left out. */
  steamGames(appIds: number[]): Promise<Map<number, number>>;
  /** Downloads an image. */
  image(imageId: string, size: ImageSize): Promise<Uint8Array>;
}

/** The provider could not be reached, or rejected us. */
export class ProviderError extends Error {
  /** True when the credentials were refused. */
  readonly badCredentials: boolean;

  constructor(message: string, badCredentials = false) {
    super(message);
    this.badCredentials = badCredentials;
  }
}
