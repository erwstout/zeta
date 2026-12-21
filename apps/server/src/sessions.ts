import { and, desc, eq, gte, max } from "drizzle-orm";
import { localIsoDate, type NewSession, type PlaySession, type SessionPatch, type SessionQuery } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { shownCoverPath } from "./db/art.ts";
import { imageUrl } from "./images.ts";
import { type Conn, LibraryError, withFinish } from "./library.ts";

/**
 * The play log. Logging a session also moves the game along: a backlog or
 * paused game becomes "playing", and "I finished it" marks it completed.
 * Undoing a session (edit or delete) never moves the status back: change
 * the status on the game page for that.
 */

const fields = {
  id: playSessions.id,
  entryId: playSessions.entryId,
  playedOn: playSessions.playedOn,
  minutes: playSessions.minutes,
  note: playSessions.note,
  finished: playSessions.finished,
  title: games.title,
  coverPath: shownCoverPath,
};

const toSession = ({ title, coverPath, ...s }: Omit<PlaySession, "game"> & { title: string; coverPath: string | null }): PlaySession => ({ ...s, game: { title, coverUrl: imageUrl(coverPath) } });

const joined = (db: Conn) =>
  db
    .select(fields)
    .from(playSessions)
    .innerJoin(libraryEntries, eq(libraryEntries.id, playSessions.entryId))
    .innerJoin(games, eq(games.id, libraryEntries.gameId));

/** A browser ahead of the server's clock may log "tomorrow", nothing later. */
export function checkDate(playedOn: string) {
  const tomorrow = new Date(`${localIsoDate()}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (playedOn > tomorrow.toISOString().slice(0, 10)) throw new LibraryError("That date is in the future", 400);
}

export async function listSessions(
  db: Db,
  { entryId, from, limit = 50, offset = 0 }: Partial<SessionQuery>,
): Promise<PlaySession[]> {
  if (entryId !== undefined) {
    const entry = await db.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
    if (!entry) throw new LibraryError("Game not found", 404);
  }
  const rows = await joined(db)
    .where(and(entryId !== undefined ? eq(playSessions.entryId, entryId) : undefined, from ? gte(playSessions.playedOn, from) : undefined))
    .orderBy(desc(playSessions.playedOn), desc(playSessions.id))
    .limit(limit)
    .offset(offset)
    .all();
  return rows.map(toSession);
}

async function requireSession(db: Conn, id: number): Promise<PlaySession> {
  const row = await joined(db).where(eq(playSessions.id, id)).get();
  if (!row) throw new LibraryError("Session not found", 404);
  return toSession(row);
}

/** Moves the game along after a session: see the module comment. */
async function applyToEntry(tx: Conn, entryId: number, playedOn: string, { finished, start }: { finished: boolean; start: boolean }) {
  const entry = await tx.select().from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
  if (!entry) return;
  const set: Partial<typeof libraryEntries.$inferInsert> = {};
  // You played on this day, so you'd started by then.
  if (!entry.startedOn || playedOn < entry.startedOn) set.startedOn = playedOn;
  if (finished) {
    set.status = "completed";
    // A fresh finish, or a replay's, is dated by this session. An older session
    // ticked "finished" later on doesn't pull a completed game's date back.
    // Being left out of the yearly total is kept by date, so a finish on another day counts.
    if (entry.status !== "completed" || !entry.finishedOn || playedOn > entry.finishedOn) set.finishedOn = playedOn;
  } else if (start && (entry.status === "backlog" || entry.status === "paused" || entry.status === "wishlist")) {
    set.status = "playing";
  }
  if (Object.keys(set).length) await tx.update(libraryEntries).set(set).where(eq(libraryEntries.id, entryId)).run();
  if (set.status) await tx.delete(upNext).where(eq(upNext.entryId, entryId)).run();
}

export async function createSession(db: Db, entryId: number, input: NewSession): Promise<PlaySession> {
  checkDate(input.playedOn);
  const id = await db.transaction(async (tx) => {
    const entry = await tx.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
    if (!entry) throw new LibraryError("Game not found", 404);
    const row = await tx
      .insert(playSessions)
      .values({ entryId, playedOn: input.playedOn, minutes: input.minutes ?? null, note: input.note || null, finished: input.finished })
      .returning({ id: playSessions.id })
      .get();
    await applyToEntry(tx, entryId, input.playedOn, { finished: input.finished, start: true });
    return row.id;
  });
  return requireSession(db, id);
}

/** The date of the game's latest "I finished it" session, or null. */
async function latestFinish(tx: Conn, entryId: number): Promise<string | null> {
  const row = await tx
    .select({ playedOn: max(playSessions.playedOn) })
    .from(playSessions)
    .where(and(eq(playSessions.entryId, entryId), eq(playSessions.finished, true)))
    .get();
  return row?.playedOn ?? null;
}

export async function patchSession(db: Db, id: number, patch: SessionPatch): Promise<PlaySession> {
  if (patch.playedOn) checkDate(patch.playedOn);
  await db.transaction(async (tx) => {
    const current = await tx.select().from(playSessions).where(eq(playSessions.id, id)).get();
    if (!current) throw new LibraryError("Session not found", 404);
    const finishBefore = current.finished ? await latestFinish(tx, current.entryId) : null;
    const set = { ...patch, ...(patch.note !== undefined && { note: patch.note || null }) };
    if (Object.keys(set).length) await tx.update(playSessions).set(set).where(eq(playSessions.id, id)).run();
    const playedOn = patch.playedOn ?? current.playedOn;
    await applyToEntry(tx, current.entryId, playedOn, { finished: patch.finished === true && !current.finished, start: false });

    // The finish date follows the finished sessions: after moving or unticking one,
    // it is the latest finished session's date again. A finish date set by hand
    // (not the sessions' latest) is left alone, and with no finished session left
    // the date stays, as the status never moves back.
    if (finishBefore) {
      const finishAfter = await latestFinish(tx, current.entryId);
      if (finishAfter && finishAfter !== finishBefore) {
        const ours = and(eq(libraryEntries.id, current.entryId), eq(libraryEntries.finishedOn, finishBefore));
        const entry = await tx.select({ uncounted: libraryEntries.uncountedFinishes }).from(libraryEntries).where(ours).get();
        if (entry) {
          // Moving the finish itself takes along its choice not to count. Falling back
          // to another finish uses the choice made for that one.
          const movedOut = current.playedOn === finishBefore && playedOn === finishAfter && patch.finished !== false && entry.uncounted.includes(finishBefore);
          const uncountedFinishes = movedOut ? withFinish(withFinish(entry.uncounted, finishBefore, true), finishAfter, false) : entry.uncounted;
          await tx.update(libraryEntries).set({ finishedOn: finishAfter, uncountedFinishes }).where(ours).run();
        }
      }
    }
  });
  return requireSession(db, id);
}

export async function deleteSession(db: Db, id: number): Promise<void> {
  const res = await db.delete(playSessions).where(eq(playSessions.id, id)).returning({ id: playSessions.id }).all();
  if (!res.length) throw new LibraryError("Session not found", 404);
}
