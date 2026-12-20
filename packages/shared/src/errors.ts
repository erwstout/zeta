import type { LibraryEntry } from "./library.ts";

/** A caught value's message: thrown values aren't always Errors. */
export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The JSON body of an API error answer (the server's handleError). */
export interface ApiErrorBody {
  error?: string;
  /** 409 on add: the entry already in the library. */
  duplicate?: LibraryEntry;
  /** With `duplicate`: the same IGDB game, so "Add anyway" is not offered. */
  exact?: boolean;
}
