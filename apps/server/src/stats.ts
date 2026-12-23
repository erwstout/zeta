import { countDistinct, sql, sum } from "drizzle-orm";
import type { PlaytimeStats } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { playSessions } from "./db/schema.ts";
import { playDays } from "./playDays.ts";

const year = sql<number>`cast(substr(${playSessions.playedOn}, 1, 4) as integer)`;

/**
 * The play log added up per game and month, plus days played per year. The web
 * app joins it with the library it already has, so changing period is instant.
 */
export async function playtimeStats(db: Db): Promise<PlaytimeStats> {
  const play = playDays(db);
  const month = sql<string>`substr(${play.playedOn}, 1, 7)`;
  const months = await db
    .select({
      entryId: play.entryId,
      month,
      minutes: sum(play.minutes).mapWith(Number),
      sessions: sum(play.sessions).mapWith(Number),
      untimed: sum(play.untimed).mapWith(Number),
    })
    .from(play)
    .groupBy(play.entryId, month)
    .orderBy(month, play.entryId)
    .all();
  const days = await db
    .select({ year, days: countDistinct(playSessions.playedOn) })
    .from(playSessions)
    .groupBy(year)
    .orderBy(year)
    .all();
  return { months, days };
}
