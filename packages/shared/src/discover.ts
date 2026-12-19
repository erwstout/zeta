import { z } from "./zod.ts";

/** Discover's rows, in the order they show. */
export const discoverRowIds = ["backlog", "loved", "forYou", "series"] as const;
export type DiscoverRowId = (typeof discoverRowIds)[number];

/** Why a pick was hidden. "genre" lowers that genre in the taste profile. */
export const hideReasons = ["notInterested", "played", "genre"] as const;
export type HideReason = (typeof hideReasons)[number];

/** Rated games Discover needs before it suggests new games. */
export const DISCOVER_MIN_RATED = 5;

/**
 * A pick's key: `igdb:<id>` for a game to add, `entry:<id>` for a game
 * already in the library (backlog row).
 */
export const pickKeySchema = z.string().regex(/^(igdb|entry):[1-9][0-9]{0,15}$/, "Unknown pick");

/** One suggestion. */
export interface DiscoverPick {
  key: string;
  /** Set for games to add. */
  igdbId: number | null;
  /** Set for games already in the library. */
  entryId: number | null;
  title: string;
  releaseYear: number | null;
  coverUrl: string | null;
  genres: string[];
  summary: string | null;
  /** One line: why this pick. */
  why: string;
  /** Not out yet (series row only). */
  comingSoon: boolean;
}

export interface DiscoverRow {
  id: DiscoverRowId;
  title: string;
  picks: DiscoverPick[];
}

/** The Discover screen. */
export interface DiscoverState {
  /** Rows with picks, in order. Empty rows are left out. */
  rows: DiscoverRow[];
  /** When new-game picks were last worked out (ISO). Null = never. */
  refreshedAt: string | null;
  refreshing: boolean;
  /** Last refresh's error, if it failed. Old picks stay. */
  error: string | null;
  /** Game lookups are on with a key: new-game rows are possible. */
  lookups: boolean;
  /** Rated games so far, and how many are needed for new-game picks. */
  rated: number;
  ratedNeeded: number;
}

/** A hidden pick, as Settings lists it. */
export interface HiddenPick {
  key: string;
  title: string;
  reason: HideReason | null;
  /** For reason "genre". */
  genre: string | null;
  hiddenAt: string;
}

export const hidePickSchema = z
  .object({
    key: pickKeySchema,
    reason: z.enum(hideReasons).optional(),
    genre: z.string().trim().min(1).max(80).optional(),
  })
  .refine((v) => (v.reason === "genre") === !!v.genre, { message: "Pick the genre to lower", path: ["genre"] });
export type HidePick = z.output<typeof hidePickSchema>;
