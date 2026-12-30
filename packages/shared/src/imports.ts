import { z } from "./zod.ts";
import { gameStatusSchema, type GameStatus, type ImportJobStatus, type ImportSource } from "./game.ts";

/** Steam Web API key (32 hex characters) and SteamID64 (17 digits). */
export const steamKeySchema = z.object({
  apiKey: z
    .string()
    .trim()
    .regex(/^[0-9A-Fa-f]{32}$/, "A Steam Web API key is 32 letters and numbers"),
  steamId: z
    .string()
    .trim()
    .regex(/^7656119\d{10}$/, "Use your 17-digit SteamID64 (it starts with 7656119)"),
});
export type SteamKey = z.infer<typeof steamKeySchema>;

/** Hours between checks of my Steam library, for playtime sync and auto-import. */
export const STEAM_SYNC_HOURS = 6;

/** The scheduled playtime sync. Off by default, apart from Steam import itself. */
export interface SteamSyncStatus {
  enabled: boolean;
  /** When the hours were last read from Steam, or null. */
  syncedAt: string | null;
  /** Why the last try failed, if it did. */
  error: string | null;
  /** The last games a sync moved to Playing. */
  moved: { at: string; titles: string[] } | null;
}

/** Adding games newly bought on Steam. Off by default, apart from Steam import itself. */
export interface SteamAutoImportStatus {
  enabled: boolean;
  /** When my Steam library was last checked for new games, or null. */
  checkedAt: string | null;
  /** Why the last try failed, if it did. */
  error: string | null;
  /** The last games it added. */
  added: { at: string; titles: string[] } | null;
  /** New games that need a look before they are added. `jobId`: their import, when they are all in one. */
  review: { games: number; jobId: number | null } | null;
}

/** Steam import settings. Off by default. The key itself is never sent back. */
export interface SteamStatus {
  /** Switched on (after the privacy warning). */
  enabled: boolean;
  /** A key and SteamID are saved. */
  configured: boolean;
  steamId: string | null;
  sync: SteamSyncStatus;
  autoImport: SteamAutoImportStatus;
}

/** One game read from an import, before matching. */
export interface ImportRow {
  title: string;
  releaseYear?: number;
  platform?: string;
  status?: GameStatus;
  /** Half stars, 1 to 10. */
  rating?: number;
  notes?: string;
  startedOn?: string;
  finishedOn?: string;
  /** Store or launcher it came from (Steam, Epic, GOG…). */
  storefront?: string;
  steamAppId?: number;
  /** Steam playtime, in minutes. */
  steamMinutes?: number;
  /** Playtime from another tracker (e.g. Playnite), in minutes. Not for Steam games. */
  minutesPlayed?: number;
  lastPlayedOn?: string;
}

/** What to do with an imported game. */
export const importTargetSchema = z.discriminatedUnion("type", [
  /** Merge into a game already in the library. */
  z.object({ type: z.literal("entry"), entryId: z.number().int().positive() }),
  /** Add this IGDB game. */
  z.object({ type: z.literal("igdb"), igdbId: z.number().int().positive() }),
  /** Add by hand, with the imported title. */
  z.object({ type: z.literal("manual") }),
  z.object({ type: z.literal("skip") }),
]);
export type ImportTarget = z.infer<typeof importTargetSchema>;

/** A possible match, offered on the review screen. */
export type ImportCandidate =
  | { type: "entry"; entryId: number; title: string; releaseYear: number | null; platforms: string[]; coverUrl: string | null }
  | { type: "igdb"; igdbId: number; title: string; releaseYear: number | null; platforms: string[]; coverUrl: string | null };

/**
 * How sure the match is. "auto": matched with confidence (same Steam or IGDB
 * game, or one exact title). "review": needs a look. "notFound": no match,
 * so it would be added by hand.
 */
export const matchStates = ["auto", "review", "notFound"] as const;
export type MatchState = (typeof matchStates)[number];

/** What became of an imported game. */
export type ImportResult =
  | {
      outcome: "added" | "merged";
      entryId: number;
      /** Something worth knowing that didn't stop it (e.g. a Steam link kept as it was). */
      note?: string;
    }
  | { outcome: "skipped" }
  | { outcome: "failed"; error: string };

export interface ImportItem {
  /** Position in the import, used to change its target. */
  index: number;
  row: ImportRow;
  state: MatchState;
  /** Why it needs a look, in a few words. */
  reason: string | null;
  target: ImportTarget;
  candidates: ImportCandidate[];
  /** Filled in once applied. */
  result?: ImportResult;
}

export interface ImportJobSummary {
  id: number;
  source: ImportSource;
  status: ImportJobStatus;
  /** File name for file imports. */
  label: string | null;
  error: string | null;
  /** How the file was read: rating scale, rows skipped. */
  notice: string | null;
  progress: { done: number; total: number };
  counts: Record<MatchState, number>;
  createdAt: string;
  finishedAt: string | null;
}

export interface ImportJob extends ImportJobSummary {
  items: ImportItem[];
}

/** Names the imports Steam auto-import makes. */
export const NEW_GAMES_LABEL = "New games";
/**
 * Whether an import holds auto-import's unsure games, waiting for me. It is their only trace, since auto-import
 * is done with them, so it stays until I import or discard it.
 */
export const isNewGamesReview = (job: Pick<ImportJobSummary, "source" | "label" | "status">) =>
  job.source === "steam" && job.label === NEW_GAMES_LABEL && job.status === "review";

/** Days a finished or abandoned import is kept before it is deleted. Not one isNewGamesReview is about. */
export const IMPORT_KEEP_DAYS = 30;

/** Change what happens to some items before applying. The answer holds only the changed items. */
export const importChoicesSchema = z.object({
  changes: z
    .array(
      z
        .object({
          index: z.number().int().min(0),
          /** What to do with it. */
          target: importTargetSchema.optional(),
          /** The status it gets when added. Games merged into the library keep their own. */
          status: gameStatusSchema.optional(),
        })
        .refine((c) => c.target || c.status, "Give a target or a status"),
    )
    .min(1)
    .max(5000),
});
export type ImportChange = z.output<typeof importChoicesSchema>["changes"][number];

/** File imports: a Backloggd-style CSV, a Playnite export (JSON or CSV), or any CSV with a title column. */
export const fileImportSources = ["backloggd", "playnite", "csv"] as const;
export const fileImportSourceSchema = z.enum(fileImportSources);
export type FileImportSource = (typeof fileImportSources)[number];

/** Biggest file an import accepts. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const IMPORT_TOO_LARGE = `The file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB`;
/** Most games in one import. */
export const MAX_IMPORT_ROWS = 5000;

/** Status words from Backloggd and common trackers → ZETA status. */
const statusWords: Record<string, GameStatus> = {
  wishlist: "wishlist",
  want: "wishlist",
  wanttoplay: "wishlist",
  backlog: "backlog",
  backlogged: "backlog",
  plantoplay: "backlog",
  notplayed: "backlog",
  unplayed: "backlog",
  notstarted: "backlog",
  owned: "backlog",
  playing: "playing",
  nowplaying: "playing",
  inprogress: "playing",
  started: "playing",
  shelved: "paused",
  paused: "paused",
  onhold: "paused",
  completed: "completed",
  complete: "completed",
  beaten: "completed",
  finished: "completed",
  mastered: "completed",
  retired: "completed",
  // Decided: Backloggd's "Played" (tried, not finished) counts as Dropped.
  played: "dropped",
  abandoned: "dropped",
  dropped: "dropped",
  quit: "dropped",
};

/**
 * "Completed", "on hold", "Want to play"… → a status, or undefined when
 * unknown. `source` "playnite": Playnite's "Played" only means started at
 * some point (it has its own "Abandoned"), so it imports as Backlog
 * (decided by the user); the review screen can bulk-change it.
 */
export function parseImportStatus(value: string, source?: ImportSource): GameStatus | undefined {
  const key = value.toLowerCase().replace(/[^a-z]/g, "");
  if (source === "playnite" && key === "played") return "backlog";
  // Own words only: "constructor" is something every object has.
  return gameStatusSchema.safeParse(key).data ?? (Object.hasOwn(statusWords, key) ? statusWords[key] : undefined);
}
