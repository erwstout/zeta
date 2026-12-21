import { eq, min } from "drizzle-orm";
import { type EarlierPlaytimeInput, type LibraryEntry, localIsoDate } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { libraryEntries, playSessions } from "./db/schema.ts";
import { checkEarlierStatus, checkStartFinish, type Conn, LibraryError, requireEntry } from "./library.ts";
import { checkDate } from "./sessions.ts";

/**
 * Earlier playtime: hours played before ZETA, kept as one total on the game
 * instead of a made-up session. It counts toward Played and time to beat, but
 * has no day of its own, so it stays out of the play log and stats by date.
 * Setting it never changes the game's status.
 */

/** The day before a date, YYYY-MM-DD. */
function dayBefore(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Default "counted up to": the day before the first logged session, so the two don't overlap, or today. */
async function defaultUntil(tx: Conn, entryId: number): Promise<string> {
  const row = await tx.select({ first: min(playSessions.playedOn) }).from(playSessions).where(eq(playSessions.entryId, entryId)).get();
  return row?.first ? dayBefore(row.first) : localIsoDate();
}

export async function setEarlier(db: Db, id: number, { minutes, until, startedOn }: EarlierPlaytimeInput): Promise<LibraryEntry> {
  if (until) checkDate(until);
  if (startedOn) checkDate(startedOn);
  await db.transaction(async (tx) => {
    const current = await tx.select().from(libraryEntries).where(eq(libraryEntries.id, id)).get();
    if (!current) throw new LibraryError("Game not found", 404);
    // A game moved to the wishlist keeps the earlier playtime it had, and it can still be edited.
    if (current.earlierMinutes == null) checkEarlierStatus(current.status, minutes);
    // "Counted up to" may be before Started: adding a game as Playing dates its start today.
    checkStartFinish(startedOn !== undefined ? startedOn : current.startedOn, current.finishedOn);
    await tx
      .update(libraryEntries)
      .set({ earlierMinutes: minutes, earlierUntil: until ?? (await defaultUntil(tx, id)), ...(startedOn !== undefined && { startedOn }) })
      .where(eq(libraryEntries.id, id))
      .run();
  });
  return requireEntry(db, id);
}

/** Removes earlier playtime. The update's row count says whether the game exists; the answer is the full entry. */
export async function clearEarlier(db: Db, id: number): Promise<LibraryEntry> {
  const res = await db
    .update(libraryEntries)
    .set({ earlierMinutes: null, earlierUntil: null })
    .where(eq(libraryEntries.id, id))
    .returning({ id: libraryEntries.id })
    .all();
  if (!res.length) throw new LibraryError("Game not found", 404);
  return requireEntry(db, id);
}
