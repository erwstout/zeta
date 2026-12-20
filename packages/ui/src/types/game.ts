import type { GameStatus } from "../theme/tokens";

/** The minimal game shape the UI needs. Apps map their own records to this. */
export interface GameSummary {
  id: string;
  title: string;
  status: GameStatus;
  /** Cover art URL (3:4). */
  coverUrl?: string | null;
  /** Picks the placeholder scene when there is no art: `igdb:<id>` when known, else the title is used. */
  artSeed?: string;
  /** Wide hero art URL. Falls back to the cover. */
  heroUrl?: string | null;
  platform?: string;
  /** e.g. "Physical", "Digital", "Steam". */
  ownership?: string;
  /** Position in Up next, 1-based. */
  queuePosition?: number;
  /** Total minutes played. */
  minutesPlayed?: number;
  /** 0–5 in half steps. */
  rating?: number;
  genres?: string[];
}
