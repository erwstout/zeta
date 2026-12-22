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
export type PickKey = `${"igdb" | "entry"}:${number}`;
const pickKey = /^(igdb|entry):([1-9][0-9]{0,15})$/;
export const pickKeySchema = z.custom<PickKey>((v) => typeof v === "string" && pickKey.test(v), "Unknown pick");

/** The key of an IGDB game to add. */
export const igdbKey = (igdbId: number): PickKey => `igdb:${igdbId}`;
/** The key of a game already in the library. */
export const entryKey = (entryId: number): PickKey => `entry:${entryId}`;

/** A pick key's parts. */
export function parsePickKey(key: PickKey): { kind: "igdb" | "entry"; id: number } {
  return { kind: key.startsWith("igdb:") ? "igdb" : "entry", id: Number(key.slice(key.indexOf(":") + 1)) };
}

/** One suggestion. */
export interface DiscoverPick {
  key: PickKey;
  /** Set for games to add. */
  igdbId: number | null;
  /** Set for games already in the library. */
  entryId: number | null;
  title: string;
  releaseYear: number | null;
  coverUrl: string | null;
  /** Wide art (IGDB artwork), for the "Best match" hero. Null when there is none. */
  heroUrl: string | null;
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
  key: PickKey;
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

/** Release-date choices. A year ("2012") is also allowed. */
export const releasedRanges = ["past-year", "past-2-years", "past-5-years", "coming-soon"] as const;
export type ReleasedRange = (typeof releasedRanges)[number];
/** A year a filter can ask for: 1950 to 2999. */
export const releasedYear = /^(19[5-9][0-9]|2[0-9]{3})$/;

/** A range, or one year ("2012"). */
export const releasedSchema = z.union([
  z.enum(releasedRanges),
  z.custom<`${number}`>((v) => typeof v === "string" && releasedYear.test(v), "Unknown year"),
]);
export type Released = z.infer<typeof releasedSchema>;

/** A range, not a year. */
export const isReleasedRange = (r: Released): r is ReleasedRange => (releasedRanges as readonly string[]).includes(r);

/** Most picks one browse returns (Show more asks for more, up to this). */
export const DISCOVER_BROWSE_MAX = 360;
/** Picks per page of results. */
export const DISCOVER_BROWSE_PAGE = 36;

export const discoverBrowseSchema = z.object({
  released: releasedSchema.optional(),
  genre: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(DISCOVER_BROWSE_MAX).default(DISCOVER_BROWSE_PAGE),
});
export type DiscoverBrowseQuery = z.input<typeof discoverBrowseSchema>;

export interface DiscoverFacet<V extends string> {
  value: V;
  /** Picks (new and backlog) that match this choice and the other filter. */
  count: number;
}

export interface DiscoverGenreFacet extends DiscoverFacet<string> {
  /** Up to three covers of the genre's best picks, for its tile. */
  covers: { title: string; url: string | null }[];
}

/** Discover filtered by release date and genre. Worked out on the server: no filter goes to IGDB. */
export interface DiscoverBrowse {
  released: Released | null;
  genre: string | null;
  /** New games that match, best fit first (up to the asked limit). */
  picks: DiscoverPick[];
  /** All new games that match. */
  total: number;
  /** Backlog games that match (not queued, not hidden), best fit first. At most 24. */
  backlog: DiscoverPick[];
  /** All backlog games that match. */
  backlogTotal: number;
  /** Picks (new and backlog) under the chosen genre at any time: the "Any time" count. */
  anyTime: number;
  /** Counts per range and per year, under the chosen genre. Years newest first, only those with picks. */
  ranges: DiscoverFacet<ReleasedRange>[];
  years: DiscoverFacet<`${number}`>[];
  /** Counts per genre, under the chosen release filter. Most first. */
  genres: DiscoverGenreFacet[];
  /** Same as on the main screen, for empty states. */
  refreshedAt: string | null;
  refreshing: boolean;
  lookups: boolean;
  rated: number;
  ratedNeeded: number;
}
