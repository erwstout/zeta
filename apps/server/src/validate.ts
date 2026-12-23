import { validator } from "hono/validator";
import type { ApiErrorBody, z } from "@zeta/shared";

/** Validates a JSON body with a Zod schema. Bad input gets a 400 with the issues, led by one written for people. */
export const jsonBody = <T extends z.ZodType>(schema: T) => validated("json", schema);

/** Validates the query string with a Zod schema (use z.coerce for numbers). */
export const queryParams = <T extends z.ZodType>(schema: T) => validated("query", schema);

const validated = <T extends z.ZodType, K extends "json" | "query">(target: K, schema: T) =>
  validator(target, (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return c.json({ error: writtenMessage(schema, value) ?? "Invalid request", issues } satisfies ApiErrorBody, 400);
    }
    return result.data as z.output<T>;
  });

/**
 * The first message a schema has for this value ("Use your 17-digit SteamID64"),
 * or undefined when Zod only has its own ("Invalid input: expected string").
 * A schema's messages win over the blank one given here.
 */
const writtenMessage = (schema: z.ZodType, value: unknown): string | undefined =>
  schema.safeParse(value, { error: () => "" }).error?.issues.find((i) => i.message)?.message;
