import { sql } from "drizzle-orm";
import { games } from "./schema.ts";

/** The cover to show: the uploaded one if there is one, else the game database's. */
export const shownCoverPath = sql<string | null>`coalesce(${games.customCoverPath}, ${games.coverPath})`;
