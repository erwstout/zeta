import { eq } from "drizzle-orm";
import type { EarlierPlaytimeInput, LibraryEntry } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { libraryEntries } from "./db/schema.ts";
import { LibraryError, requireEntry } from "./library.ts";
import { checkDate } from "./sessions.ts";

/**
 * Earlier playtime: hours played before ZETA, kept as one total on the game
 * instead of a made-up session. It counts toward Played and time to beat, but
 * has no day of its own, so it stays out of the play log and stats by date.
 * Setting it never changes the game's status.
 */

export async function setEarlier(db: Db, id: number, { minutes, until, startedOn }: EarlierPlaytimeInput): Promise<LibraryEntry> {
  checkDate(until);
  if (startedOn) checkDate(startedOn);
  const current = await requireEntry(db, id);
  const started = startedOn !== undefined ? startedOn : current.startedOn;
  // "Counted up to" may be before Started: adding a game as Playing dates its start today.
  if (started && current.finishedOn && current.finishedOn < started) throw new LibraryError("Finish date is before the start date", 400);
  await db
    .update(libraryEntries)
    .set({ earlierMinutes: minutes, earlierUntil: until, ...(startedOn !== undefined && { startedOn }) })
    .where(eq(libraryEntries.id, id))
    .run();
  return requireEntry(db, id);
}

export async function clearEarlier(db: Db, id: number): Promise<LibraryEntry> {
  await requireEntry(db, id);
  await db.update(libraryEntries).set({ earlierMinutes: null, earlierUntil: null }).where(eq(libraryEntries.id, id)).run();
  return requireEntry(db, id);
}
