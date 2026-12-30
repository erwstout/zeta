import { and, eq } from "drizzle-orm";
import { type ImportItem, type ImportResult, type ImportRow, type ImportSource, localIsoDate, MAX_EARLIER_MINUTES } from "@zeta/shared";
import type { Conn, Db } from "../db/client.ts";
import { AppError, errorMessage } from "../errors.ts";
import { libraryEntries, playSessions } from "../db/schema.ts";
import type { ImageStore } from "../images.ts";
import { addFromProvider, addManual, DuplicateError, normalizeTitle } from "../library.ts";
import { type GameProvider, LookupsOffError } from "../providers/types.ts";
import { yearFits } from "./match.ts";

export interface ApplyOptions {
  source: ImportSource;
  /** Null when lookups are off: IGDB targets are then added by hand. */
  provider: GameProvider | null;
  images: ImageStore;
  onProgress?: (done: number) => Promise<void> | void;
  /** Throw what stops a game, instead of recording it as failed. Lookups going off then doesn't add it by hand either. */
  rethrow?: boolean;
}

const LOOKUPS_WENT_OFF = "Game lookups were turned off, so it was added by hand with its imported details";

/**
 * Applies the chosen targets, one game at a time. A failed game is recorded
 * (with nothing of it half-saved) and the rest carry on. An IGDB game is
 * saved before its imported details, so if only those fail it counts as
 * added, with a note. Returns the items with their results.
 *
 * Merging never changes a game's status, notes, ratings or play log that are
 * already set: it only fills empty fields and adds the Steam link and playtime.
 */
export async function applyItems(db: Db, items: ImportItem[], options: ApplyOptions): Promise<ImportItem[]> {
  const { source, provider, images, onProgress, rethrow } = options;
  const out: ImportItem[] = [];
  // Games added by hand in this run. A second row for one (another platform) merges into it: see `sameByHand`.
  const byHand: ByHand[] = [];
  // One transaction per game: a merge that fails halfway leaves the game as it was.
  const fillAdded = (entryId: number, row: ImportRow) =>
    db
      .transaction((tx) => fillNew(tx, entryId, row, source))
      .catch((err: unknown) => ({ note: `Added, but its details from the import weren't saved: ${errorMessage(err)}` }));
  const merge = (entryId: number, row: ImportRow) => db.transaction((tx) => mergeInto(tx, entryId, row, source));

  /** `igdbId`: the IGDB game it was matched to, when lookups went off before it could be added from there. */
  const addByHand = async (row: ImportRow, igdbId?: number): Promise<Extract<ImportResult, { entryId: number }>> => {
    // Already linked to this Steam app, such as by this import before a restart cut it off: that is the same game.
    const linked =
      row.steamAppId == null
        ? undefined
        : await db.select({ entryId: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.steamAppId, row.steamAppId)).get();
    if (linked) return { outcome: "merged", entryId: linked.entryId, ...(await merge(linked.entryId, row)) };
    const existing = sameByHand(byHand, row, igdbId);
    if (existing) {
      const merged = await merge(existing.entryId, row);
      existing.releaseYear ??= row.releaseYear;
      existing.igdbId ??= igdbId;
      return { outcome: "merged", entryId: existing.entryId, ...merged };
    }
    const added = await db.transaction(async (tx) => {
      const entry = await addManual(db, { ...addInput(row, source), title: row.title, releaseYear: row.releaseYear, force: true });
      return { entryId: entry.id, ...(await fillNew(tx, entry.id, row, source)) };
    });
    byHand.push({ entryId: added.entryId, key: normalizeTitle(row.title), releaseYear: row.releaseYear, igdbId });
    return { outcome: "added", ...added };
  };

  for (const [i, item] of items.entries()) {
    const { row, target } = item;
    let result: ImportResult;
    try {
      if (target.type === "skip") {
        result = { outcome: "skipped" };
      } else if (target.type === "entry") {
        result = { outcome: "merged", entryId: target.entryId, ...(await merge(target.entryId, row)) };
      } else if (target.type === "manual") {
        result = await addByHand(row);
      } else {
        try {
          if (!provider) throw new LookupsOffError();
          const entry = await addFromProvider(db, provider, images, { ...addInput(row, source), igdbId: target.igdbId, force: true });
          result = { outcome: "added", entryId: entry.id, ...(await fillAdded(entry.id, row)) };
        } catch (err) {
          if (err instanceof LookupsOffError && !rethrow) {
            // Turned off since the import started: keep what was imported about it.
            const added = await addByHand(row, target.igdbId);
            result = added.outcome === "added" ? { ...added, note: [LOOKUPS_WENT_OFF, added.note].filter(Boolean).join(". ") } : added;
          } else {
            // Already in the library (an earlier row of this import, or added meanwhile): merge.
            if (!(err instanceof DuplicateError && err.exact)) throw err;
            result = { outcome: "merged", entryId: err.existing.id, ...(await merge(err.existing.id, row)) };
          }
        }
      }
    } catch (err) {
      if (rethrow) throw err;
      result = { outcome: "failed", error: errorMessage(err) };
    }
    out.push({ ...item, result });
    await onProgress?.(i + 1);
  }
  return out;
}

/** A game added by hand in this run. */
interface ByHand {
  entryId: number;
  /** Its normalized title. Empty when that has no letters or numbers: then it matches nothing. */
  key: string;
  releaseYear?: number;
  igdbId?: number;
}

/**
 * The game added by hand that a row is another copy of. The same IGDB game is, whatever its title, and two
 * different ones never are. When either isn't known, the title decides, unless the years say it's another game (a remake).
 */
function sameByHand(added: ByHand[], row: ImportRow, igdbId?: number): ByHand | undefined {
  const byId = igdbId != null ? added.find((g) => g.igdbId === igdbId) : undefined;
  if (byId) return byId;
  const key = normalizeTitle(row.title);
  return key ? added.find((g) => g.key === key && yearFits(row, g) && (igdbId == null || g.igdbId == null)) : undefined;
}

const addInput = (row: ImportRow, source: ImportSource) => ({
  status: row.status ?? "backlog",
  platform: row.platform ?? (source === "steam" ? "PC" : undefined),
  storefront: row.storefront ?? (source === "steam" ? "Steam" : undefined),
});

/** What became of a file's playtime. */
type Playtime = "none" | "added" | "capped";

const maxHours = `${(MAX_EARLIER_MINUTES / 60).toLocaleString("en-US")}h`;
const CAPPED_NOTE = `Its playtime was over ${maxHours}, so ${maxHours} was kept`;

/**
 * Playtime from another tracker (Playnite) becomes earlier playtime, counted
 * up to the last time played: hours from before ZETA, not a made-up session.
 * Only for a played game (not the wishlist) with no earlier playtime and no
 * sessions of my own yet: my own hours are never doubled, and importing again
 * doesn't add it twice. Steam's sessions don't count: these hours are from elsewhere.
 */
async function addPlaytime(db: Conn, entryId: number, row: ImportRow, minutes = row.minutesPlayed): Promise<Playtime> {
  if (!minutes) return "none";
  const entry = await db
    .select({ status: libraryEntries.status, earlier: libraryEntries.earlierMinutes })
    .from(libraryEntries)
    .where(eq(libraryEntries.id, entryId))
    .get();
  if (!entry || entry.earlier != null || entry.status === "wishlist") return "none";
  const logged = await db
    .select({ id: playSessions.id })
    .from(playSessions)
    .where(and(eq(playSessions.entryId, entryId), eq(playSessions.fromSteam, false)))
    .get();
  if (logged) return "none";
  const until = row.lastPlayedOn && row.lastPlayedOn <= localIsoDate() ? row.lastPlayedOn : localIsoDate();
  await db
    .update(libraryEntries)
    .set({ earlierMinutes: Math.min(minutes, MAX_EARLIER_MINUTES), earlierUntil: until })
    .where(eq(libraryEntries.id, entryId))
    .run();
  return minutes > MAX_EARLIER_MINUTES ? "capped" : "added";
}

const joinNotes = (...notes: (string | undefined)[]) => notes.filter(Boolean).join(". ") || undefined;

/**
 * Links Steam, then adds the file's playtime. When the Steam link is refused,
 * a file's Steam playtime becomes earlier playtime instead of being lost
 * (a Steam import keeps its playtime apart from the play log, so it only
 * says so).
 */
async function linkAndPlaytime(db: Conn, entryId: number, row: ImportRow, source: ImportSource): Promise<{ note?: string }> {
  const { note, refused } = await linkSteam(db, entryId, row);
  const own = await addPlaytime(db, entryId, row);
  const capped = own === "capped" ? CAPPED_NOTE : undefined;
  if (!refused || !row.steamMinutes) return { note: joinNotes(note, capped) };
  const steam = source !== "steam" ? await addPlaytime(db, entryId, row, row.steamMinutes) : "none";
  if (steam === "none") return { note: joinNotes(note, "Its Steam playtime wasn't added", capped) };
  return { note: joinNotes(note, "Its playtime was added as earlier playtime instead", steam === "capped" ? CAPPED_NOTE : capped) };
}

/**
 * A new game from an import takes the file's dates as they are: adding a
 * finished game must not date it today. Dates that don't fit the status
 * (it may have been changed on review) are left out.
 */
async function fillNew(db: Conn, entryId: number, row: ImportRow, source: ImportSource): Promise<{ note?: string }> {
  const status = row.status ?? "backlog";
  const ended = status === "completed" || status === "dropped";
  await db
    .update(libraryEntries)
    .set({
      startedOn: status === "wishlist" ? null : (row.startedOn ?? null),
      finishedOn: ended ? (row.finishedOn ?? null) : null,
      rating: row.rating ?? null,
      notes: row.notes ?? null,
    })
    .where(eq(libraryEntries.id, entryId))
    .run();
  return linkAndPlaytime(db, entryId, row, source);
}

/** Fills only what the existing game lacks, and links Steam. Status is never changed. */
async function mergeInto(db: Conn, entryId: number, row: ImportRow, source: ImportSource): Promise<{ note?: string }> {
  const current = await db.select().from(libraryEntries).where(eq(libraryEntries.id, entryId)).get();
  if (!current) throw new AppError("That game is no longer in your library", 404);
  const set: Partial<typeof libraryEntries.$inferInsert> = {};
  if (current.rating == null && row.rating) set.rating = row.rating;
  if (!current.notes && row.notes) set.notes = row.notes;
  const startedOn = current.startedOn ?? row.startedOn ?? null;
  if (!current.startedOn && row.startedOn && (!current.finishedOn || row.startedOn <= current.finishedOn)) set.startedOn = row.startedOn;
  if (!current.finishedOn && row.finishedOn && (!startedOn || row.finishedOn >= startedOn)) set.finishedOn = row.finishedOn;
  if (!current.platforms.length && row.platform) set.platforms = [row.platform];
  if (!current.storefront && row.storefront) set.storefront = row.storefront;
  if (Object.keys(set).length) await db.update(libraryEntries).set(set).where(eq(libraryEntries.id, entryId)).run();
  return linkAndPlaytime(db, entryId, row, source);
}

/**
 * Adds the Steam link and playtime. An existing link is never replaced: if
 * the game is already linked to another Steam app (an original and a
 * re-release), or this app is linked to another game, nothing changes and
 * the note says why. Playtime only grows: a row without it, or an older
 * export with less, never lowers what is saved.
 */
async function linkSteam(db: Conn, entryId: number, row: ImportRow): Promise<{ note?: string; refused: boolean }> {
  if (row.steamAppId == null) return { refused: false };
  const other = await db.select({ id: libraryEntries.id }).from(libraryEntries).where(eq(libraryEntries.steamAppId, row.steamAppId)).get();
  if (other && other.id !== entryId) return { refused: true, note: "This Steam app is already linked to another game, so it wasn't linked here" };
  const current = await db
    .select({ storefront: libraryEntries.storefront, steamAppId: libraryEntries.steamAppId, steamMinutes: libraryEntries.steamMinutes })
    .from(libraryEntries)
    .where(eq(libraryEntries.id, entryId))
    .get();
  if (current?.steamAppId != null && current.steamAppId !== row.steamAppId) {
    return { refused: true, note: "Already linked to another Steam app, so the link wasn't changed" };
  }
  const saved = current?.steamMinutes ?? null;
  const steamMinutes = row.steamMinutes == null ? saved : Math.max(row.steamMinutes, saved ?? 0);
  await db
    .update(libraryEntries)
    .set({
      steamAppId: row.steamAppId,
      steamMinutes,
      ...(current && !current.storefront ? { storefront: "Steam" } : {}),
    })
    .where(eq(libraryEntries.id, entryId))
    .run();
  return { refused: false };
}
