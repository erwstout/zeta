import { eq } from "drizzle-orm";
import type { ImportItem, ImportRow, ImportSource } from "@zeta/shared";
import type { Db } from "../db/client.ts";
import { libraryEntries } from "../db/schema.ts";
import type { ImageStore } from "../images.ts";
import { addFromProvider, addManual, DuplicateError, LibraryError, normalizeTitle } from "../library.ts";
import type { GameProvider } from "../providers/types.ts";

export interface ApplyOptions {
  source: ImportSource;
  /** Null when lookups are off: IGDB targets fail with a clear message. */
  provider: GameProvider | null;
  images: ImageStore;
  onProgress?: (done: number) => Promise<void> | void;
}

/**
 * Applies the chosen targets, one game at a time. A failed game is recorded
 * and the rest carry on. Returns the items with their results.
 *
 * Merging never changes a game's status, notes, ratings or play log that are
 * already set: it only fills empty fields and adds the Steam link and playtime.
 */
export async function applyItems(db: Db, items: ImportItem[], options: ApplyOptions): Promise<ImportItem[]> {
  const { source, provider, images, onProgress } = options;
  const out: ImportItem[] = [];
  // Games added by hand in this run, by title: a second row merges into the first.
  const manualAdded = new Map<string, number>();

  for (const [i, item] of items.entries()) {
    const { row, target } = item;
    let result: ImportItem["result"];
    try {
      if (target.type === "skip") {
        result = { outcome: "skipped" };
      } else if (target.type === "entry") {
        await mergeInto(db, target.entryId, row);
        result = { outcome: "merged", entryId: target.entryId };
      } else if (target.type === "manual") {
        const key = normalizeTitle(row.title);
        const existing = manualAdded.get(key);
        if (existing) {
          await mergeInto(db, existing, row);
          result = { outcome: "merged", entryId: existing };
        } else {
          const entry = await addManual(db, { ...addInput(row, source), title: row.title, releaseYear: row.releaseYear, force: true });
          await fillNew(db, entry.id, row);
          manualAdded.set(key, entry.id);
          result = { outcome: "added", entryId: entry.id };
        }
      } else {
        if (!provider) throw new LibraryError("Game lookups are off or no IGDB key is set", 409);
        try {
          const entry = await addFromProvider(db, provider, images, { ...addInput(row, source), igdbId: target.igdbId, force: true });
          await fillNew(db, entry.id, row);
          result = { outcome: "added", entryId: entry.id };
        } catch (err) {
          // Already in the library (an earlier row of this import, or added meanwhile): merge.
          if (!(err instanceof DuplicateError && err.exact)) throw err;
          await mergeInto(db, err.existing.id, row);
          result = { outcome: "merged", entryId: err.existing.id };
        }
      }
    } catch (err) {
      result = { outcome: "failed", error: (err as Error).message };
    }
    out.push({ ...item, result });
    await onProgress?.(i + 1);
  }
  return out;
}

const addInput = (row: ImportRow, source: ImportSource) => ({
  status: row.status ?? "backlog",
  platform: row.platform ?? (source === "steam" ? "PC" : undefined),
  storefront: source === "steam" ? "Steam" : undefined,
});

/**
 * A new game from an import takes the file's dates as they are: adding a
 * finished game must not date it today.
 */
async function fillNew(db: Db, entryId: number, row: ImportRow) {
  await db
    .update(libraryEntries)
    .set({
      startedOn: row.startedOn ?? null,
      finishedOn: row.finishedOn ?? null,
      rating: row.rating ?? null,
      notes: row.notes ?? null,
    })
    .where(eq(libraryEntries.id, entryId))
    .run();
  await linkSteam(db, entryId, row);
}

/** Fills only what the existing game lacks, and links Steam. Status is never changed. */
async function mergeInto(db: Db, entryId: number, row: ImportRow) {
  const current = await db.select().from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
  if (!current) throw new LibraryError("That game is no longer in your library", 404);
  const set: Partial<typeof libraryEntries.$inferInsert> = {};
  if (current.rating == null && row.rating) set.rating = row.rating;
  if (!current.notes && row.notes) set.notes = row.notes;
  const startedOn = current.startedOn ?? row.startedOn ?? null;
  if (!current.startedOn && row.startedOn && (!current.finishedOn || row.startedOn <= current.finishedOn)) set.startedOn = row.startedOn;
  if (!current.finishedOn && row.finishedOn && (!startedOn || row.finishedOn >= startedOn)) set.finishedOn = row.finishedOn;
  if (!current.platforms.length && row.platform) set.platforms = [row.platform];
  if (Object.keys(set).length) await db.update(libraryEntries).set(set).where(eq(libraryEntries.id, entryId)).run();
  await linkSteam(db, entryId, row);
}

/** Adds the Steam link and playtime, unless that app is already linked to another game. */
async function linkSteam(db: Db, entryId: number, row: ImportRow) {
  if (row.steamAppId == null) return;
  const other = await db.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.steamAppId, row.steamAppId)).get();
  if (other && other.id !== entryId) return;
  const current = await db.select({ storefront: libraryEntries.storefront }).from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
  await db
    .update(libraryEntries)
    .set({
      steamAppId: row.steamAppId,
      steamMinutes: row.steamMinutes ?? null,
      ...(current && !current.storefront ? { storefront: "Steam" } : {}),
    })
    .where(eq(libraryEntries.id, entryId))
    .run();
}
