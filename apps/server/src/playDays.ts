import { inArray, sql } from "drizzle-orm";
import type { Conn } from "./db/client.ts";
import { playSessions } from "./db/schema.ts";

const total = (fromSteam: 0 | 1) => sql`coalesce(sum(case when ${playSessions.fromSteam} = ${sql.raw(String(fromSteam))} then ${playSessions.minutes} end), 0)`;

/** When a session was played, to order those of one day: as Steam says, or when I logged it. */
export const playedMoment = sql<string>`coalesce(${playSessions.playedAt}, ${playSessions.createdAt})`;

/**
 * The play log per game and day, as a subquery to add up. A day can hold both a
 * session I logged and Steam's own (see src/steam.ts), likely the same play: the
 * larger counts, not the two added up. `sessionsMinutes` on the web does the same.
 */
export const playDays = (db: Conn, ids?: number[]) =>
  db
    .select({
      entryId: playSessions.entryId,
      playedOn: playSessions.playedOn,
      minutes: sql<number>`max(${total(0)}, ${total(1)})`.as("day_minutes"),
      // Likewise, my session and Steam's are one.
      sessions: sql<number>`max(sum(${playSessions.fromSteam} = 0), sum(${playSessions.fromSteam} = 1))`.as("day_sessions"),
      // Steam knows how long that day was, so nothing is missing.
      untimed: sql<number>`case when ${total(1)} > 0 then 0 else count(*) - count(${playSessions.minutes}) end`.as("day_untimed"),
    })
    .from(playSessions)
    .where(ids ? inArray(playSessions.entryId, ids) : undefined)
    .groupBy(playSessions.entryId, playSessions.playedOn)
    .as("play_days");
