/** Disk space ZETA's data takes, in bytes. The app itself (its Docker image) isn't counted. */
export interface StorageUse {
  /** Everything below, added up. */
  total: number;
  /** Covers and heroes of the games in the library. */
  gameArt: number;
  /** IGDB art kept for Discover. Pruned after each refresh. */
  discoverArt: number;
  /** Nightly and before-upgrade copies of the database. */
  backups: number;
  /** The database, with SQLite's files next to it. */
  database: number;
}
