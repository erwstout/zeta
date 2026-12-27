import { and, desc, eq, gte, isNull, lte, max, or } from "drizzle-orm";
import { type GameStatus, MAX_DAY_MINUTES, type NewSession, type PlaySession, type SessionPatch, type SessionQuery } from "@zeta/shared";
import { checkDate } from "./dates.ts";
import type { Conn, Db } from "./db/client.ts";
import { AppError } from "./errors.ts";
import { games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { shownCoverPath } from "./db/art.ts";
import { imageUrl } from "./images.ts";
import { playedMoment } from "./playDays.ts";
import { withFinish } from "./library.ts";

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
  fromSteam: playSessions.fromSteam,
  title: games.title,
  coverPath: shownCoverPath,
};

const toSession = ({ title, coverPath, ...s }: Omit<PlaySession, "game"> & { title: string; coverPath: string | null }): PlaySession => ({
  ...s,
  game: { title, coverUrl: imageUrl(coverPath) },
});

const joined = (db: Conn) =>
  db
    .select(fields)
    .from(playSessions)
    .innerJoin(libraryEntries, eq(libraryEntries.id, playSessions.entryId))
    .innerJoin(games, eq(games.id, libraryEntries.gameId));

export async function listSessions(db: Conn, { entryId, from, limit = 50, offset = 0 }: Partial<SessionQuery>): Promise<PlaySession[]> {
  if (entryId !== undefined) {
    const entry = await db.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
    if (!entry) throw new AppError("Game not found", 404);
  }
  const rows = await joined(db)
    .where(and(entryId !== undefined ? eq(playSessions.entryId, entryId) : undefined, from ? gte(playSessions.playedOn, from) : undefined))
    .orderBy(desc(playSessions.playedOn), desc(playedMoment), desc(playSessions.id))
    .limit(limit)
    .offset(offset)
    .all();
  return rows.map(toSession);
}

async function requireSession(db: Conn, id: number): Promise<PlaySession> {
  const row = await joined(db).where(eq(playSessions.id, id)).get();
  if (!row) throw new AppError("Session not found", 404);
  return toSession(row);
}

/** Playing one of these games moves it to Playing. Completed and dropped games keep their status. */
export const startsWhenPlayed = (status: GameStatus) => status === "backlog" || status === "paused" || status === "wishlist";

/**
 * Moves the game along after a session: see the module comment. `newDay`: the
 * session is new, or moved to this day. Other edits leave a start date I set alone.
 */
export async function applyToEntry(
  tx: Conn,
  entryId: number,
  playedOn: string,
  { finished, start, newDay }: { finished: boolean; start: boolean; newDay: boolean },
) {
  const entry = await tx.select().from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
  if (!entry) return;
  const set: Partial<typeof libraryEntries.$inferInsert> = {};
  if (finished) {
    set.status = "completed";
    // A fresh finish, or a replay's, is dated by this session. An older session
    // ticked "finished" later on doesn't pull a completed game's date back.
    // Being left out of the yearly total is kept by date, so a finish on another day counts.
    if (entry.status !== "completed" || !entry.finishedOn || playedOn > entry.finishedOn) set.finishedOn = playedOn;
  } else if (start && startsWhenPlayed(entry.status)) {
    set.status = "playing";
  }
  // You played on this day, so you'd started by then. A replay of a game with
  // only a finish date says nothing about when it was started.
  const finishedOn = set.finishedOn ?? entry.finishedOn;
  // A finish date just set to this day can't be before the start.
  const startsHere = !entry.startedOn || (playedOn < entry.startedOn && (newDay || !!set.finishedOn));
  if (startsHere && (!finishedOn || playedOn <= finishedOn)) set.startedOn = playedOn;
  if (Object.keys(set).length) await tx.update(libraryEntries).set(set).where(eq(libraryEntries.id, entryId)).run();
  if (set.status) await tx.delete(upNext).where(eq(upNext.entryId, entryId)).run();
}

export async function createSession(db: Db, entryId: number, input: NewSession): Promise<PlaySession> {
  checkDate(input.playedOn);
  const id = await db.transaction(async (tx) => {
    const entry = await tx.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
    if (!entry) throw new AppError("Game not found", 404);
    const row = await tx
      .insert(playSessions)
      .values({ entryId, playedOn: input.playedOn, minutes: input.minutes ?? null, note: input.note || null, finished: input.finished })
      .returning({ id: playSessions.id })
      .get();
    await applyToEntry(tx, entryId, input.playedOn, { finished: input.finished, start: true, newDay: true });
    return row.id;
  });
  return requireSession(db, id);
}

/**
 * Adds play that Steam counted on a day: to that day's Steam session, or as a
 * new one. A day holds at most 24 hours, so after a long time without a sync
 * the rest is only in Steam's total. `playedAt` is when Steam says that play was. Doesn't touch the entry (see applyToEntry).
 */
export async function addSteamPlay(tx: Conn, entryId: number, playedOn: string, minutes: number, playedAt: Date): Promise<void> {
  const day = await tx
    .select({ id: playSessions.id, minutes: playSessions.minutes })
    .from(playSessions)
    .where(and(eq(playSessions.entryId, entryId), eq(playSessions.playedOn, playedOn), eq(playSessions.fromSteam, true)))
    .get();
  const total = Math.min((day?.minutes ?? 0) + minutes, MAX_DAY_MINUTES);
  if (day) await tx.update(playSessions).set({ minutes: total, playedAt: playedAt.toISOString() }).where(eq(playSessions.id, day.id)).run();
  else await tx.insert(playSessions).values({ entryId, playedOn, minutes: total, fromSteam: true, playedAt: playedAt.toISOString() }).run();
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

/**
 * The finish date follows the finished sessions: after moving, unticking or
 * deleting one, it is the latest finished session's date again. `before` is
 * the latest from before the change. A finish date set by hand (not that one)
 * is left alone, and so is one that would land before the start date. With no
 * finished session left the date stays, as the status never moves back.
 */
async function followLatestFinish(tx: Conn, entryId: number, before: string): Promise<void> {
  const after = await latestFinish(tx, entryId);
  if (!after || after === before) return;
  await tx
    .update(libraryEntries)
    .set({ finishedOn: after })
    .where(
      and(eq(libraryEntries.id, entryId), eq(libraryEntries.finishedOn, before), or(isNull(libraryEntries.startedOn), lte(libraryEntries.startedOn, after))),
    )
    .run();
}

/**
 * Being left out of the yearly total follows its finish: `from` is the date a
 * finished session had, `to` its new date, or null when it's no longer a finish.
 * Runs after the change. The old date stays while something else still uses it.
 */
async function moveChoice(tx: Conn, entryId: number, from: string, to: string | null): Promise<void> {
  const entry = await tx
    .select({ finishedOn: libraryEntries.finishedOn, uncounted: libraryEntries.uncountedFinishes })
    .from(libraryEntries)
    .where(eq(libraryEntries.id, entryId))
    .get();
  if (!entry?.uncounted.includes(from)) return;
  const sameDay = await tx
    .select({ id: playSessions.id })
    .from(playSessions)
    .where(and(eq(playSessions.entryId, entryId), eq(playSessions.finished, true), eq(playSessions.playedOn, from)))
    .get();
  if (sameDay) return;
  let uncountedFinishes = entry.uncounted;
  if (entry.finishedOn !== from) uncountedFinishes = withFinish(uncountedFinishes, from, true);
  if (to) uncountedFinishes = withFinish(uncountedFinishes, to, false);
  await tx.update(libraryEntries).set({ uncountedFinishes }).where(eq(libraryEntries.id, entryId)).run();
}

export async function patchSession(db: Db, id: number, patch: SessionPatch): Promise<PlaySession> {
  if (patch.playedOn) checkDate(patch.playedOn);
  await db.transaction(async (tx) => {
    const current = await tx.select().from(playSessions).where(eq(playSessions.id, id)).get();
    if (!current) throw new AppError("Session not found", 404);
    const finishBefore = current.finished ? await latestFinish(tx, current.entryId) : null;
    const set = { ...patch, ...(patch.note !== undefined && { note: patch.note || null }) };
    if (Object.keys(set).length) await tx.update(playSessions).set(set).where(eq(playSessions.id, id)).run();
    const playedOn = patch.playedOn ?? current.playedOn;
    const finished = patch.finished === true && !current.finished;
    const newDay = playedOn !== current.playedOn;
    if (finished || newDay) await applyToEntry(tx, current.entryId, playedOn, { finished, start: false, newDay });

    if (finishBefore) {
      await followLatestFinish(tx, current.entryId, finishBefore);
      const stillFinished = patch.finished !== false;
      if (!stillFinished || playedOn !== current.playedOn) await moveChoice(tx, current.entryId, current.playedOn, stillFinished ? playedOn : null);
    }
  });
  return requireSession(db, id);
}

export async function deleteSession(db: Db, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const session = await tx.select().from(playSessions).where(eq(playSessions.id, id)).get();
    if (!session) throw new AppError("Session not found", 404);
    const finishBefore = session.finished ? await latestFinish(tx, session.entryId) : null;
    await tx.delete(playSessions).where(eq(playSessions.id, id)).run();
    if (!finishBefore) return;
    await followLatestFinish(tx, session.entryId, finishBefore);
    await moveChoice(tx, session.entryId, session.playedOn, null);
  });
}
