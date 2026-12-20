import { z } from "@zeta/shared";

/**
 * Helpers for URL search params (TanStack Router's validateSearch). A param
 * that doesn't fit is dropped, never an error: links get shared and edited.
 */

/** An optional param: anything that doesn't parse becomes undefined. */
export const optionalParam = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

/** Free text with something in it, cut to `max` characters. `trim` also trims it. */
export const textParam = (max: number, trim = false) =>
  optionalParam((trim ? z.string().trim() : z.string()).regex(/\S/).transform((v) => v.slice(0, max)));

/** One of a fixed list of strings. */
export const enumParam = <const T extends readonly [string, ...string[]]>(values: T) => optionalParam(z.enum(values));

/** A positive whole-number id (TanStack hands numbers over as numbers, but accept "12" too). */
export const idParam = optionalParam(z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER));
