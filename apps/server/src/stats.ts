import { count, countDistinct, sql } from "drizzle-orm";
import type { PlaytimeStats } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { playSessions } from "./db/schema.ts";

const month = sql<string>`substr(${playSessions.playedOn}, 1, 7)`;
const year = sql<number>`cast(substr(${playSessions.playedOn}, 1, 4) as integer)`;

/**
 * The play log added up per game and month, plus days played per year. The web
 * app joins it with the library it already has, so changing period is instant.
 */
export async function playtimeStats(db: Db): Promise<PlaytimeStats> {
  const months = await db
    .select({
      entryId: playSessions.entryId,
      month,
      minutes: sql<number>`coalesce(sum(${playSessions.minutes}), 0)`,
      sessions: count(),
      untimed: sql<number>`count(*) - count(${playSessions.minutes})`,
    })
    .from(playSessions)
    .groupBy(playSessions.entryId, month)
    .orderBy(month, playSessions.entryId)
    .all();
  const days = await db.select({ year, days: countDistinct(playSessions.playedOn) }).from(playSessions).groupBy(year).orderBy(year).all();
  return { months, days };
}
