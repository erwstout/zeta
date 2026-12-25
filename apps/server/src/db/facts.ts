import type { GameRatings, OutsideRating } from "@zeta/shared";
import type { GameFacts } from "../providers/types.ts";
import type { games } from "./schema.ts";

/** A game's facts from the game database, as its row stores them. */
export const factColumns = ({ releasedOn, studios, gameModes, ratings: { critics, players } }: GameFacts) => ({
  releasedOn,
  studios,
  gameModes,
  criticsScore: critics?.score ?? null,
  criticsCount: critics?.count ?? null,
  playersScore: players?.score ?? null,
  playersCount: players?.count ?? null,
});

const rating = (score: number | null, count: number | null): OutsideRating | null => (score != null && count != null ? { score, count } : null);

/** The ratings stored in a game's row. */
export const ratingsOf = (g: typeof games.$inferSelect): GameRatings => ({
  critics: rating(g.criticsScore, g.criticsCount),
  players: rating(g.playersScore, g.playersCount),
});
