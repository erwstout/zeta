import { z } from "./zod.ts";

export const healthSchema = z.object({
  status: z.enum(["ok", "error"]),
  version: z.string(),
  db: z.enum(["ok", "error"]),
});

export type Health = z.infer<typeof healthSchema>;
