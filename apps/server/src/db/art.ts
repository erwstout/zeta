import { sql } from "drizzle-orm";
import { games } from "./schema.ts";
import type { ArtKind } from "@zeta/shared";

type ArtColumns = { coverPath: string | null; heroPath: string | null; customCoverPath: string | null; customHeroPath: string | null };

/** The art to show: the user's upload if there is one, else the game database's. */
export const shownArt = (game: ArtColumns, kind: ArtKind) =>
  kind === "cover" ? (game.customCoverPath ?? game.coverPath) : (game.customHeroPath ?? game.heroPath);

/** `shownArt(game, "cover")` in SQL, for queries that select only a few columns. */
export const shownCoverPath = sql<string | null>`coalesce(${games.customCoverPath}, ${games.coverPath})`;
