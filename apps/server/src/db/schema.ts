import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import {
  discoverRowIds,
  gameSources,
  gameStatuses,
  hideReasons,
  type ImportItem,
  importJobStatuses,
  importSources,
  type MatchState,
  type PickKey,
} from "@zeta/shared";
import type { LibraryMeta } from "../discover/types.ts";
import type { SettingValue } from "../settings.ts";

const createdAt = () => text("created_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

const updatedAt = () =>
  text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`)
    .$onUpdate(() => new Date().toISOString());

/** Cached metadata for a game, from IGDB or entered by hand. */
export const games = sqliteTable(
  "games",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: gameSources }).notNull().default("manual"),
    /** The game's id in its source database. Null for manual games. */
    sourceId: text("source_id"),
    title: text("title").notNull(),
    releaseYear: integer("release_year"),
    /** The first release's day, YYYY-MM-DD. Null when IGDB only knows a year, quarter or month, or nothing. */
    releasedOn: text("released_on"),
    /** Developers' names. */
    studios: text("studios", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    gameModes: text("game_modes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    summary: text("summary"),
    /** Paths under the data dir's images folder. Art from the game database (or none). */
    coverPath: text("cover_path"),
    heroPath: text("hero_path"),
    /** Art the user uploaded. Shown instead of the art above; removing it brings that back. */
    customCoverPath: text("custom_cover_path"),
    customHeroPath: text("custom_hero_path"),
    /** Time to beat from the game database, in minutes. */
    ttbRushed: integer("ttb_rushed"),
    ttbNormal: integer("ttb_normal"),
    ttbComplete: integer("ttb_complete"),
    /** Average scores from the game database, 0 to 100, and how many scores each is made of. Both null when nobody rated it. */
    criticsScore: integer("critics_score"),
    criticsCount: integer("critics_count"),
    playersScore: integer("players_score"),
    playersCount: integer("players_count"),
    /** IGDB details Discover uses (themes, studios, series, similar games, other versions). A cache: updateLibraryMeta fetches it again. */
    discoverMeta: text("discover_meta", { mode: "json" }).$type<LibraryMeta>(),
    discoverMetaAt: text("discover_meta_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("games_source_uq").on(t.source, t.sourceId)],
);

/** My copy of a game. */
export const libraryEntries = sqliteTable(
  "library_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    gameId: integer("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    status: text("status", { enum: gameStatuses }).notNull().default("backlog"),
    /** When I last picked the status, on adding or later. Null = not since this was recorded. The Steam sync doesn't undo a later choice. */
    statusSetAt: text("status_set_at"),
    /** When I last changed the status to Playing myself. Not on adding, nor when a logged session did it. */
    playingSetAt: text("playing_set_at"),
    platforms: text("platforms", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    storefront: text("storefront"),
    /** Half stars, 1 to 10. */
    rating: integer("rating"),
    notes: text("notes"),
    startedOn: text("started_on"),
    finishedOn: text("finished_on"),
    /**
     * Finish dates I left out of the yearly "Finished in" total. Kept by date, so
     * each finish keeps its own choice when finishedOn moves to another finish.
     */
    uncountedFinishes: text("uncounted_finishes", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    /** My own time to beat, in minutes. Can only be set, and only counts, while the game has none from the database. */
    customTtbMinutes: integer("custom_ttb_minutes"),
    /** Linked Steam app, from a Steam import. One entry per app. */
    steamAppId: integer("steam_app_id"),
    /** Steam's playtime in minutes, as of the last Steam import or sync. Kept apart from the play log. */
    steamMinutes: integer("steam_minutes"),
    /**
     * Steam's playtime at the last sync that saw this game, for spotting new play.
     * Only the sync writes it: steamMinutes also grows with an import. Null = not synced yet.
     */
    steamSyncedMinutes: integer("steam_synced_minutes"),
    /** Earlier playtime: minutes played before ZETA, one total that is not a session. */
    earlierMinutes: integer("earlier_minutes"),
    /** The day earlier playtime is counted up to. Set whenever earlierMinutes is. */
    earlierUntil: text("earlier_until"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("library_entries_game_uq").on(t.gameId), uniqueIndex("library_entries_steam_uq").on(t.steamAppId)],
);

/** The ordered "Up next" queue. */
export const upNext = sqliteTable(
  "up_next",
  {
    entryId: integer("entry_id")
      .primaryKey()
      .references(() => libraryEntries.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
  },
  (t) => [index("up_next_position_idx").on(t.position)],
);

/** Play log: one row per logged session. */
export const playSessions = sqliteTable(
  "play_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entryId: integer("entry_id")
      .notNull()
      .references(() => libraryEntries.id, { onDelete: "cascade" }),
    playedOn: text("played_on").notNull(),
    minutes: integer("minutes"),
    note: text("note"),
    finished: integer("finished", { mode: "boolean" }).notNull().default(false),
    /** Added by the Steam playtime sync: one per game and day. */
    fromSteam: integer("from_steam", { mode: "boolean" }).notNull().default(false),
    /** When Steam says I last played that day. Null for my own sessions, which count from when I logged them. */
    playedAt: text("played_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("play_sessions_entry_idx").on(t.entryId, t.playedOn),
    // The timeline: newest first, over all games.
    index("play_sessions_played_idx").on(t.playedOn, t.id),
  ],
);

/** Key/value app settings (login, lookups, theme, owned platforms...). Values are JSON. */
export const settings = sqliteTable(
  "settings",
  {
    key: text("key").notNull(),
    value: text("value", { mode: "json" }).$type<SettingValue>().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.key] })],
);

/** Import runs and their match results. */
export const importJobs = sqliteTable("import_jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  source: text("source", { enum: importSources }).notNull(),
  status: text("status", { enum: importJobStatuses }).notNull().default("pending"),
  /** File name, for file imports. */
  label: text("label"),
  /** Games matched or applied so far, of the total. */
  progressDone: integer("progress_done").notNull().default(0),
  progressTotal: integer("progress_total").notNull().default(0),
  /** How many matched with confidence, need a look, or weren't found. Kept apart so lists don't parse results. */
  counts: text("counts", { mode: "json" }).$type<Record<MatchState, number>>().notNull().default(sql`'{"auto":0,"review":0,"notFound":0}'`),
  /** A note about how the file was read (rating scale, skipped rows). */
  notice: text("notice"),
  /** Match results for the review screen. Trimmed to titles and outcomes once done. */
  results: text("results", { mode: "json" }).$type<ImportItem[]>().notNull().default(sql`'[]'`),
  error: text("error"),
  createdAt: createdAt(),
  finishedAt: text("finished_at"),
});

/** Login sessions. Only a hash of the cookie's token is stored. */
export const authSessions = sqliteTable(
  "auth_sessions",
  {
    /** SHA-256 of the session token, hex. */
    id: text("id").primaryKey(),
    createdAt: createdAt(),
    expiresAt: text("expires_at").notNull(),
    /** The id in the device's DEVICE_COOKIE. Null for logins from before this was kept, until the device is next seen. */
    deviceId: text("device_id"),
    /** What the browser says it is, e.g. "Chrome on Pixel 10 Pro" or "Safari on iOS". Only this, never the full user agent. */
    device: text("device"),
    /** Last request, to within a few minutes. */
    lastSeenAt: text("last_seen_at"),
  },
  (t) => [index("auth_sessions_expires_idx").on(t.expiresAt)],
);

/** Discover's new-game picks from the last refresh. Rebuilt whole on each refresh. */
export const discoverPicks = sqliteTable(
  "discover_picks",
  {
    igdbId: integer("igdb_id").primaryKey(),
    row: text("row", { enum: discoverRowIds }).notNull(),
    /** Order within the row (0 = first). */
    position: integer("position").notNull(),
    title: text("title").notNull(),
    releaseYear: integer("release_year"),
    /** Unix seconds. Null = no date yet. */
    releaseDate: integer("release_date"),
    /** IGDB rating count: a game with ratings is out even without a date. */
    ratingCount: integer("rating_count").notNull().default(0),
    coverImageId: text("cover_image_id"),
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    summary: text("summary"),
    why: text("why").notNull(),
  },
  (t) => [index("discover_picks_row_idx").on(t.row, t.position)],
);

/**
 * Every new game the last refresh scored, rows' picks included: what
 * Discover's filters (release date, genre) search. Rebuilt whole on each
 * refresh. Filtering runs here, so no filter goes to IGDB.
 */
export const discoverPool = sqliteTable(
  "discover_pool",
  {
    igdbId: integer("igdb_id").primaryKey(),
    title: text("title").notNull(),
    releaseYear: integer("release_year"),
    /** Unix seconds. Null = no date yet. */
    releaseDate: integer("release_date"),
    ratingCount: integer("rating_count").notNull().default(0),
    coverImageId: text("cover_image_id"),
    heroImageId: text("hero_image_id"),
    genres: text("genres", { mode: "json" }).$type<string[]>().notNull().default(sql`'[]'`),
    summary: text("summary"),
    why: text("why").notNull(),
    /** How well it fits my taste; higher first. */
    score: real("score").notNull(),
  },
  (t) => [index("discover_pool_score_idx").on(t.score)],
);

/** Picks I hid. Kept until restored in Settings. */
export const discoverHidden = sqliteTable("discover_hidden", {
  /** `igdb:<id>` or `entry:<id>`. */
  key: text("key").$type<PickKey>().primaryKey(),
  title: text("title").notNull(),
  reason: text("reason", { enum: hideReasons }),
  /** For reason "genre": the genre to lower. */
  genre: text("genre"),
  hiddenAt: text("hidden_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});
