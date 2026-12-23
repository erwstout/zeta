import type { LibraryEntry } from "./library.ts";
import { z } from "./zod.ts";

/** A caught value's message: thrown values aren't always Errors. */
export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * The JSON body of an API error answer (the server's handleError). Checked in
 * the browser, since a proxy in front of ZETA can answer an error with any JSON.
 * Fields that don't fit are left out.
 */
export const apiErrorBodySchema = z
  .object({
    error: z.string().optional().catch(undefined),
    /**
     * 409 on add: the entry already in the library. Only its shape is checked
     * (an object with id and game), so this guards against a proxy's JSON, not
     * a wrong server: the full type comes from ZETA's own server.
     */
    duplicate: z
      .custom<LibraryEntry>((v) => typeof v === "object" && v !== null && "id" in v && "game" in v)
      .optional()
      .catch(undefined),
    /** With `duplicate`: the same IGDB game, so "Add anyway" is not offered. */
    exact: z.boolean().optional().catch(undefined),
    /** 400 on a request that doesn't fit: every field that is wrong. `error` already has the first message meant for people. */
    issues: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional()
      .catch(undefined),
  })
  .catch({});
export type ApiErrorBody = z.infer<typeof apiErrorBodySchema>;
