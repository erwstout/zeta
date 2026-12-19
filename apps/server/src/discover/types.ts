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
  /** Series (IGDB collections and franchises). */
  series: Named[];
  /** IGDB's similar games, by id. */
  similar: number[];
}
