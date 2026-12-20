import { validator } from "hono/validator";
import type { z } from "@zeta/shared";

/** Validates a JSON body with a Zod schema. Bad input gets a 400 with the issues. */
export const jsonBody = <T extends z.ZodType>(schema: T) => validated("json", schema);

/** Validates the query string with a Zod schema (use z.coerce for numbers). */
export const queryParams = <T extends z.ZodType>(schema: T) => validated("query", schema);

const validated = <T extends z.ZodType, K extends "json" | "query">(target: K, schema: T) =>
  validator(target, (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return c.json({ error: "Invalid request", issues }, 400);
    }
    return result.data as z.output<T>;
  });
