/** A named IGDB thing (genre, theme, company, series). */
export interface Named {
  id: number;
  name: string;
}

/** IGDB details Discover scores with. */
export interface GameMeta {
  genres: Named[];
  themes: Named[];
  /** Developers only (not publishers or porters). */
  developers: Named[];
  /** Series (IGDB collections). */
  series: Named[];
  /** IGDB's similar games, by id. */
  similar: number[];
}

/** What is kept for a library game: the same, plus its other versions. */
export interface LibraryMeta extends GameMeta {
  /** Other versions of this game, by IGDB id: see versions.ts. Missing until they are looked up. */
  versions?: number[];
}
