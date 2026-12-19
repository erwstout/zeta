import { and, desc, eq, gte } from "drizzle-orm";
import type { NewSession, PlaySession, SessionPatch } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { imageUrl } from "./images.ts";
import { type Conn, LibraryError, today } from "./library.ts";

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
  coverPath: games.coverPath,
};

const toSession = ({ title, coverPath, ...s }: Omit<PlaySession, "game"> & { title: string; coverPath: string | null }): PlaySession => ({ ...s, game: { title, coverUrl: imageUrl(coverPath) } });

const joined = (db: Conn) =>
  db
    .select(fields)
    .from(playSessions)
    .innerJoin(libraryEntries, eq(libraryEntries.id, playSessions.entryId))
    .innerJoin(games, eq(games.id, libraryEntries.gameId));

/** A browser ahead of the server's clock may log "tomorrow", nothing later. */
function checkDate(playedOn: string) {
  const tomorrow = new Date(`${today()}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (playedOn > tomorrow.toISOString().slice(0, 10)) throw new LibraryError("That date is in the future", 400);
}

export async function listSessions(
  db: Db,
  { entryId, from, limit = 50, offset = 0 }: { entryId?: number; from?: string; limit?: number; offset?: number },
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

export async function patchSession(db: Db, id: number, patch: SessionPatch): Promise<PlaySession> {
  if (patch.playedOn) checkDate(patch.playedOn);
  await db.transaction(async (tx) => {
    const current = await tx.select().from(playSessions).where(eq(playSessions.id, id)).get();
    if (!current) throw new LibraryError("Session not found", 404);
    const set = { ...patch, ...(patch.note !== undefined && { note: patch.note || null }) };
    if (Object.keys(set).length) await tx.update(playSessions).set(set).where(eq(playSessions.id, id)).run();
    const playedOn = patch.playedOn ?? current.playedOn;
    await applyToEntry(tx, current.entryId, playedOn, { finished: patch.finished === true && !current.finished, start: false });
    // Moving the date of the "I finished it" session moves the finish date with it,
    // unless the finish date was set some other way since.
    if (current.finished && patch.finished !== false && playedOn !== current.playedOn) {
      await tx
        .update(libraryEntries)
        .set({ finishedOn: playedOn })
        .where(and(eq(libraryEntries.id, current.entryId), eq(libraryEntries.finishedOn, current.playedOn)))
        .run();
    }
  });
  return requireSession(db, id);
}

export async function deleteSession(db: Db, id: number): Promise<void> {
  const res = await db.delete(playSessions).where(eq(playSessions.id, id)).returning({ id: playSessions.id }).all();
  if (!res.length) throw new LibraryError("Session not found", 404);
}
