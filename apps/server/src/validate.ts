import { validator } from "hono/validator";
import type { z } from "zod";

/** Validates a JSON body with a Zod schema. Bad input gets a 400 with the issues. */
export const jsonBody = <T extends z.ZodType>(schema: T) =>
  validator("json", (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      return c.json({ error: "Invalid request", issues }, 400);
    }
    return result.data as z.output<T>;
  });
