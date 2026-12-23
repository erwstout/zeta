import { eq, inArray, max, min } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { AppError } from "./errors.ts";
import { libraryEntries, upNext } from "./db/schema.ts";
import { leavesUpNext } from "@zeta/shared";
import { upNextPositions } from "./library.ts";

/**
 * Up next: the short, ordered list of what to play next. Starting a game
 * (status "playing"), finishing it or dropping it takes it off the list; see
 * `leavesUpNext` in @zeta/shared.
 */

/** Entry ids in queue order. */
export async function upNextIds(db: Db): Promise<number[]> {
  return [...(await upNextPositions(db)).keys()];
}

/** Adds a game at the end, or at the top. A queued game asked for the top moves there. */
export async function addToUpNext(db: Db, entryId: number, top = false): Promise<number[]> {
  await db.transaction(async (tx) => {
    const entry = await tx.select({ status: libraryEntries.status }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
    if (!entry) throw new AppError("Game not found", 404);
    // Same rule that takes games off the queue: playing, completed and dropped games don't go on it.
    if (entry.status === "playing") throw new AppError("You're already playing this game", 400);
    if (leavesUpNext(entry.status)) throw new AppError("Finished and dropped games can't go in Up next. Change the status first.", 400);

    const queued = await tx.select().from(upNext).where(eq(upNext.entryId, entryId)).get();
    if (queued && !top) return;
    const ends = await tx
      .select({ first: min(upNext.position), last: max(upNext.position) })
      .from(upNext)
      .get();
    const position = top ? (ends?.first ?? 1) - 1 : (ends?.last ?? 0) + 1;
    if (queued) await tx.update(upNext).set({ position }).where(eq(upNext.entryId, entryId)).run();
    else await tx.insert(upNext).values({ entryId, position }).run();
  });
  return upNextIds(db);
}

/**
 * Saves a new order. `ids` must be exactly the queued games: if another tab
 * changed the queue meanwhile, the app gets a 409 and reloads it.
 */
export async function reorderUpNext(db: Db, ids: number[]): Promise<number[]> {
  await db.transaction(async (tx) => {
    const current = await tx.select({ entryId: upNext.entryId }).from(upNext).all();
    const wanted = new Set(ids);
    if (wanted.size !== ids.length || current.length !== ids.length || current.some((r) => !wanted.has(r.entryId))) {
      throw new AppError("Up next changed somewhere else. Reload and try again.", 409);
    }
    for (const [i, entryId] of ids.entries()) {
      await tx
        .update(upNext)
        .set({ position: i + 1 })
        .where(eq(upNext.entryId, entryId))
        .run();
    }
  });
  return upNextIds(db);
}

export async function removeFromUpNext(db: Db, entryIds: number[]): Promise<number[]> {
  if (entryIds.length) await db.delete(upNext).where(inArray(upNext.entryId, entryIds)).run();
  return upNextIds(db);
}
