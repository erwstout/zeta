import { z } from "./zod.ts";
import { type GameSource, type GameStatus, gameStatusSchema, ratingSchema } from "./game.ts";
import { normalizePlatform, normalizePlatforms, MAX_NAME_LENGTH } from "./platform.ts";

/** A calendar date, YYYY-MM-DD. */
export const isoDateSchema = z.iso.date();

/** Longest text each field takes. Forms use these too, so typing stops where the server would refuse. */
export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTES_LENGTH = 10_000;
export const MAX_SESSION_NOTE_LENGTH = 2000;

/** Is this text a whole, real calendar date? Date fields can be left half filled in. */
export const isIsoDate = (text: string) => isoDateSchema.safeParse(text).success;

const title = z.string().trim().min(1, "Title is required").max(MAX_TITLE_LENGTH);
/** Stored under one canonical name ("PS5" → "PlayStation 5"). */
const platform = z.string().trim().min(1).max(MAX_NAME_LENGTH).transform(normalizePlatform);
/** A game's release year. */
export const releaseYearSchema = z.number().int().min(1950).max(2100);
const year = releaseYearSchema;

/** A year typed into a form: empty is fine (no year), anything else must be a real release year. */
export function parseYearInput(text: string): { year: number | undefined; valid: boolean } {
  if (text.trim() === "") return { year: undefined, valid: true };
  const parsed = releaseYearSchema.safeParse(Number(text));
  return parsed.success ? { year: parsed.data, valid: true } : { year: undefined, valid: false };
}
/** The longest play session, in minutes (10,000 hours). */
export const MAX_SESSION_MINUTES = 600_000;
const minutes = z.number().int().min(1).max(MAX_SESSION_MINUTES);
/** The most earlier playtime a game can have, in minutes (10,000 hours, like a session). */
export const MAX_EARLIER_MINUTES = MAX_SESSION_MINUTES;
const earlierMinutes = z.number().int().min(1).max(MAX_EARLIER_MINUTES);

/** Time to beat from the game database, in minutes. Any part may be missing. */
export interface TimeToBeat {
  rushed: number | null;
  normal: number | null;
  complete: number | null;
}

/** True when the game database gave at least one time to beat. */
export const hasTimeToBeat = (t: TimeToBeat | null | undefined) => !!t && (t.rushed != null || t.normal != null || t.complete != null);

/** An average score, 0 to 100, and how many scores it is made of (at least 1). */
export interface OutsideRating {
  score: number;
  count: number;
}

/** What others think of a game, from the game database. Not my own rating. */
export interface GameRatings {
  /** Reviews by critics. */
  critics: OutsideRating | null;
  /** Ratings by the game database's users. */
  players: OutsideRating | null;
}

/** A game in my library, as the API returns it. */
export interface LibraryEntry {
  id: number;
  status: GameStatus;
  platforms: string[];
  storefront: string | null;
  /** Half stars, 1 to 10. */
  rating: number | null;
  notes: string | null;
  startedOn: string | null;
  finishedOn: string | null;
  /** Whether the finish counts in the yearly "Finished in" total. */
  finishCounts: boolean;
  /** My own estimate, only allowed when the game database has none. */
  customTtbMinutes: number | null;
  /**
   * Total minutes played: earlier playtime plus the play log, or Steam's hours
   * when they count (see steam.counted) and are more. Never the two added up.
   */
  minutesPlayed: number;
  /** Minutes in the play log alone. On a day with both my own sessions and Steam's, the larger counts. */
  minutesLogged: number;
  /**
   * The last time I played or started it, or null when unknown. `at` is the moment (ISO), to
   * order games of the same day, or null when only the day is known.
   */
  lastPlayed: { on: string; at: string | null } | null;
  /** Hours played before ZETA, or null. Counts in minutesPlayed but is not a session. */
  earlier: EarlierPlaytime | null;
  /** Place in the Up next queue (1 = next), or null when not queued. */
  upNextPosition: number | null;
  /**
   * Linked Steam game. Playtime is Steam's, kept apart from the play log.
   * `counted`: playtime sync is on, so these hours count toward minutesPlayed.
   */
  steam: { appId: number; minutes: number | null; counted: boolean } | null;
  createdAt: string;
  updatedAt: string;
  game: {
    id: number;
    source: GameSource;
    sourceId: string | null;
    title: string;
    releaseYear: number | null;
    /** The release day (YYYY-MM-DD). Null when only a year, or nothing, is known. */
    releasedOn: string | null;
    /** Who developed it. */
    studios: string[];
    /** "Single player", "Co-operative"… */
    gameModes: string[];
    genres: string[];
    summary: string | null;
    /** Served URLs (under /api/images), or null. */
    coverUrl: string | null;
    heroUrl: string | null;
    /** The cover or hero shown is one the user uploaded (removing it brings back the game database's). */
    customCover: boolean;
    customHero: boolean;
    timeToBeat: TimeToBeat | null;
    ratings: GameRatings;
  };
}

/** A logged play session, with just enough of its game to show in a timeline. */
export interface PlaySession {
  id: number;
  entryId: number;
  playedOn: string;
  minutes: number | null;
  note: string | null;
  /** "I finished it": logging this marked the game completed. */
  finished: boolean;
  /** Added by the Steam playtime sync, which adds more play on the same day to it. */
  fromSteam: boolean;
  game: { title: string; coverUrl: string | null };
}

/** One session can't be longer than a day. */
export const MAX_DAY_MINUTES = 24 * 60;
const sessionMinutes = z.number().int().min(1).max(MAX_DAY_MINUTES);

/** Log a session. Leave out minutes when you don't know how long. */
export const newSessionSchema = z.object({
  playedOn: isoDateSchema,
  minutes: sessionMinutes.nullable().optional(),
  note: z.string().trim().max(MAX_SESSION_NOTE_LENGTH).nullable().optional(),
  finished: z.boolean().default(false),
});
export type NewSession = z.output<typeof newSessionSchema>;

export const sessionPatchSchema = z
  .object({
    playedOn: isoDateSchema,
    minutes: sessionMinutes.nullable(),
    note: z.string().trim().max(MAX_SESSION_NOTE_LENGTH).nullable(),
    finished: z.boolean(),
  })
  .partial();
export type SessionPatch = z.infer<typeof sessionPatchSchema>;

/** Timeline filters. Dates are inclusive. */
export const sessionQuerySchema = z.object({
  entryId: z.coerce.number().int().positive().optional(),
  from: isoDateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type SessionQuery = z.infer<typeof sessionQuerySchema>;

const entryIdSchema = z.number().int().positive();

/** Put a game in Up next: at the end, or at the top. */
export const upNextAddSchema = z.object({ entryId: entryIdSchema, top: z.boolean().optional() });

/** The whole queue in its new order. Must hold exactly the queued games. */
export const upNextOrderSchema = z.object({ ids: z.array(entryIdSchema).max(5000) });

/** Statuses that take a game out of Up next, and keep it out: it has started, or it's over. */
export const leavesUpNext = (status: GameStatus) => status === "playing" || status === "completed" || status === "dropped";

/** Past this many, the app nudges: a long queue stops being a plan. */
export const UP_NEXT_NUDGE = 7;

/** Playtime from before ZETA: one total, counted up to a day. Not a session. */
export interface EarlierPlaytime {
  minutes: number;
  /** The day it is counted up to. */
  until: string;
}

/**
 * Set earlier playtime. Without `until`, it is counted up to the day before
 * the game's first logged session, or today. `startedOn` also sets the
 * game's Started date (null clears it).
 */
export const earlierPlaytimeSchema = z.object({
  minutes: earlierMinutes,
  until: isoDateSchema.optional(),
  startedOn: isoDateSchema.nullable().optional(),
});
export type EarlierPlaytimeInput = z.infer<typeof earlierPlaytimeSchema>;

const entryFields = {
  status: gameStatusSchema.default("backlog"),
  platform: platform.optional(),
  /** Store or format (Steam, Physical…). */
  storefront: z.string().trim().min(1).max(MAX_NAME_LENGTH).optional(),
  /** Add even if a game with this title is already in the library. */
  force: z.boolean().optional(),
  /** Minutes already played before ZETA, saved as earlier playtime up to today. Not for the wishlist. */
  earlierMinutes: earlierMinutes.optional(),
  /** False leaves a game added as completed out of the yearly total. */
  finishCounts: z.boolean().optional(),
};

/** Add a game by hand. Works with lookups off. */
export const newManualGameSchema = z.object({
  source: z.literal("manual"),
  title,
  releaseYear: year.optional(),
  ...entryFields,
});

/** Add a game from IGDB by its id. */
export const newIgdbGameSchema = z.object({
  source: z.literal("igdb"),
  igdbId: z.number().int().positive(),
  ...entryFields,
});

export const newGameSchema = z.discriminatedUnion("source", [newManualGameSchema, newIgdbGameSchema]);
export type NewGame = z.output<typeof newGameSchema>;

/** A field cleared in a form comes in as "": stored as nothing. */
const orNull = (text: string | null) => text || null;

/** Edit my copy of a game. Game fields (title, year...) only change for manual games. */
export const entryPatchSchema = z
  .object({
    status: gameStatusSchema,
    platforms: z.array(platform).max(20).transform(normalizePlatforms),
    storefront: z.string().trim().max(MAX_NAME_LENGTH).nullable().transform(orNull),
    rating: ratingSchema.nullable(),
    notes: z.string().max(MAX_NOTES_LENGTH).nullable().transform(orNull),
    startedOn: isoDateSchema.nullable(),
    finishedOn: isoDateSchema.nullable(),
    finishCounts: z.boolean(),
    customTtbMinutes: minutes.nullable(),
    title,
    releaseYear: year.nullable(),
  })
  .partial();
export type EntryPatch = z.infer<typeof entryPatchSchema>;

export const bulkStatusSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(5000),
  status: gameStatusSchema,
});

const entryIds = z.array(entryIdSchema).max(5000);

/** Games to delete from the library together. */
export const bulkDeleteSchema = z.object({ ids: entryIds.min(1) });

/** Games whose finish should, or shouldn't, count in its year's total. Games in neither list stay as they are. */
export const finishCountsSchema = z.object({ include: entryIds, exclude: entryIds });
export type FinishCountsInput = z.infer<typeof finishCountsSchema>;

/** One IGDB search hit. `coverUrl` is proxied through the server. */
export interface GameSearchResult {
  igdbId: number;
  title: string;
  releaseYear: number | null;
  platforms: string[];
  coverUrl: string | null;
  /** Library entry id when this game is already in the library. */
  inLibrary: number | null;
}

/** An expansion or DLC of a game, listed on the base game's page (search leaves them out). */
export interface GameAddon {
  igdbId: number;
  title: string;
  kind: "expansion" | "dlc";
  releaseYear: number | null;
  coverUrl: string | null;
  inLibrary: number | null;
}

/** A game that isn't in my library, for its page: what the game database knows about it. */
export interface GameDetails {
  igdbId: number;
  title: string;
  releaseYear: number | null;
  /** YYYY-MM-DD, or null when only the year is known. */
  releasedOn: string | null;
  /** Not out yet. */
  comingSoon: boolean;
  studios: string[];
  gameModes: string[];
  genres: string[];
  platforms: string[];
  summary: string | null;
  coverUrl: string | null;
  heroUrl: string | null;
  timeToBeat: TimeToBeat | null;
  ratings: GameRatings;
}

/** A game related to another one, for the row on its page. The web app works out which ones I own. */
export interface RelatedGame {
  igdbId: number;
  title: string;
  /** In the same series, or listed by IGDB as similar. */
  relation: "series" | "similar";
  releaseYear: number | null;
  /** Not out yet. */
  comingSoon: boolean;
  genres: string[];
  summary: string | null;
  coverUrl: string | null;
}

/** One of a game's screenshots, through this server. */
export interface Screenshot {
  /** For the row on the game page. */
  url: string;
  /** The largest size, for the full-screen viewer. */
  fullUrl: string;
}

/** IGDB credentials (a Twitch app). The secret is write-only. */
export const igdbSettingsSchema = z.object({
  clientId: z.string().trim().min(1).max(100),
  clientSecret: z.string().trim().min(1).max(200),
});
/** IGDB (Twitch app) credentials. */
export type IgdbCredentials = z.infer<typeof igdbSettingsSchema>;

/** What the web app may know about lookups. Never includes the secret. */
export interface LookupStatus {
  /** IGDB credentials are saved. */
  configured: boolean;
  /** Lookups switched on (off = fully offline). */
  enabled: boolean;
  /** Configured and enabled: search can be used. */
  available: boolean;
}

/** Uploadable game art: the cover (box art) and the hero (wide banner). */
export type ArtKind = "cover" | "hero";

/** Image files the server accepts, by extension. */
export const imageTypes = {
  jpg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
} as const;

/** Largest image the server accepts, from an upload or the game database. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_TOO_LARGE = `Image is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB`;
