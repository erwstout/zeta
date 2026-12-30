import { and, desc, eq, inArray, max, or, sql, sum } from "drizzle-orm";
import {
  type ApiErrorBody,
  type ArtKind,
  comparePlayed,
  entryKey,
  type EntryPatch,
  type FinishCountsInput,
  type GameSource,
  type GameStatus,
  hasTimeToBeat,
  leavesUpNext,
  type LibraryEntry,
  localIsoDate,
  type NewGame,
  normalizePlatforms,
} from "@zeta/shared";
import { checkDate, checkStartFinish } from "./dates.ts";
import { chunks } from "./chunks.ts";
import type { Conn, Db } from "./db/client.ts";
import { AppError } from "./errors.ts";
import { discoverHidden, games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { shownArt } from "./db/art.ts";
import { factColumns, ratingsOf } from "./db/facts.ts";
import { type ImageStore, imageUrl, type ImageDimensions, jpegSize } from "./images.ts";
import { type GameProvider, type ImageSize, LookupsOffError } from "./providers/types.ts";
import { playDays, playedMoment } from "./playDays.ts";
import { isOn } from "./settings.ts";
import { log } from "./log.ts";

/** Title for duplicate checks: case, accents, spaces and punctuation ignored. */
export const normalizeTitle = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** Up next, in order: entry id → place (1 = next). */
export async function upNextPositions(db: Conn): Promise<Map<number, number>> {
  const rows = await db.select({ entryId: upNext.entryId }).from(upNext).orderBy(upNext.position).all();
  return new Map(rows.map((r, i) => [r.entryId, i + 1]));
}

/** Does the current finish count in the yearly total? */
const finishCounts = (e: { finishedOn: string | null; uncountedFinishes: string[] }) => !e.finishedOn || !e.uncountedFinishes.includes(e.finishedOn);

/** The left-out finish dates after one finish is set to count or not. */
export const withFinish = (uncounted: string[], date: string, counts: boolean) => {
  const others = uncounted.filter((d) => d !== date);
  return counts ? others : [...others, date];
};

const columns = { entry: libraryEntries, game: games };
type Row = { entry: typeof libraryEntries.$inferSelect; game: typeof games.$inferSelect };

/**
 * Minutes played. Steam's counter may already hold hours logged or entered as
 * earlier playtime in ZETA, so take the larger of the two rather than adding
 * them. This undercounts hours split across platforms (100h on PlayStation as
 * earlier playtime plus 20h on Steam gives 100h).
 */
export function playedMinutes({ logged, earlier, steam }: { logged: number; earlier: number | null; steam: number | null }): number {
  return Math.max(logged + (earlier ?? 0), steam ?? 0);
}

type LastPlayed = LibraryEntry["lastPlayed"];

/** The latest session of each entry. Entries with no sessions are left out. */
async function lastSessions(db: Conn, ids?: number[]): Promise<Map<number, LastPlayed>> {
  const moment = sql<string>`${playSessions.playedOn} || ' ' || ${playedMoment}`;
  const rows = await db
    .select({ entryId: playSessions.entryId, last: max(moment) })
    .from(playSessions)
    .where(ids ? inArray(playSessions.entryId, ids) : undefined)
    .groupBy(playSessions.entryId)
    .all();
  return new Map(
    rows.map(({ entryId, last }) => {
      const [on = "", at = null] = last?.split(" ") ?? [];
      return [entryId, { on, at }];
    }),
  );
}

/** A moment (ISO) with its day. */
const playedAt = (at: string) => ({ on: localIsoDate(new Date(at)), at });

/**
 * The last time I played a game: its latest session, or when I started it if
 * that is later, so a game just started is "now playing" before its first
 * session. Going back to Playing (from paused, say) is a start too. Adding a
 * game as Playing only counts by its start date: an import may add games
 * started long ago.
 */
function lastPlayedOf(entry: Row["entry"], session: LastPlayed): LastPlayed {
  const times: LastPlayed[] = [session];
  if (entry.startedOn) {
    const added = playedAt(entry.createdAt);
    times.push(added.on === entry.startedOn ? added : { on: entry.startedOn, at: null });
  }
  if (entry.status === "playing" && entry.playingSetAt) times.push(playedAt(entry.playingSetAt));
  return times.reduce((last, time) => (comparePlayed(time, last) > 0 ? time : last));
}

/** What an entry needs besides its own rows. `logged` is the play log's total. */
interface EntryContext {
  logged: number;
  lastSession: LastPlayed;
  upNextPosition: number | null;
  /** Decided: Steam's hours count as playtime while playtime sync is on, which keeps them current. */
  steamCounts: boolean;
}

function toEntry({ entry, game }: Row, { logged, lastSession, upNextPosition, steamCounts: counted }: EntryContext): LibraryEntry {
  const ttb = { rushed: game.ttbRushed, normal: game.ttbNormal, complete: game.ttbComplete };
  return {
    id: entry.id,
    status: entry.status,
    platforms: entry.platforms,
    storefront: entry.storefront,
    rating: entry.rating,
    notes: entry.notes,
    startedOn: entry.startedOn,
    finishedOn: entry.finishedOn,
    finishCounts: finishCounts(entry),
    customTtbMinutes: entry.customTtbMinutes,
    minutesPlayed: playedMinutes({ logged, earlier: entry.earlierMinutes, steam: counted && entry.steamAppId != null ? entry.steamMinutes : null }),
    minutesLogged: logged,
    lastPlayed: lastPlayedOf(entry, lastSession),
    earlier: entry.earlierMinutes != null && entry.earlierUntil != null ? { minutes: entry.earlierMinutes, until: entry.earlierUntil } : null,
    upNextPosition,
    steam: entry.steamAppId != null ? { appId: entry.steamAppId, minutes: entry.steamMinutes, counted } : null,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    game: {
      id: game.id,
      source: game.source,
      sourceId: game.sourceId,
      title: game.title,
      releaseYear: game.releaseYear,
      releasedOn: game.releasedOn,
      studios: game.studios,
      gameModes: game.gameModes,
      genres: game.genres,
      summary: game.summary,
      coverUrl: imageUrl(shownArt(game, "cover")),
      heroUrl: imageUrl(shownArt(game, "hero")),
      customCover: game.customCoverPath != null,
      customHero: game.customHeroPath != null,
      timeToBeat: hasTimeToBeat(ttb) ? ttb : null,
      ratings: ratingsOf(game),
    },
  };
}

/** Minutes in the play log, per entry (see playDays). Entries with no sessions are left out. */
export async function minutesByEntry(db: Conn, ids?: number[]): Promise<Map<number, number>> {
  const days = playDays(db, ids);
  const rows = await db
    .select({ entryId: days.entryId, total: sum(days.minutes) })
    .from(days)
    .groupBy(days.entryId)
    .all();
  return new Map(rows.map((r) => [r.entryId, Number(r.total)]));
}

/** Reads what these entries (default: all) need besides their own rows. */
async function entryContexts(db: Conn, ids?: number[]): Promise<(id: number) => EntryContext> {
  const [minutes, sessions, queue, steamCounts] = await Promise.all([
    minutesByEntry(db, ids),
    lastSessions(db, ids),
    upNextPositions(db),
    isOn(db, "steamSync"),
  ]);
  return (id) => ({ logged: minutes.get(id) ?? 0, lastSession: sessions.get(id) ?? null, upNextPosition: queue.get(id) ?? null, steamCounts });
}

const joined = (db: Conn) => db.select(columns).from(libraryEntries).innerJoin(games, eq(games.id, libraryEntries.gameId));

/** Every library entry, newest first. A single user's library is small enough to send whole. */
export async function listEntries(db: Conn): Promise<LibraryEntry[]> {
  const [rows, contextOf] = await Promise.all([joined(db).orderBy(desc(libraryEntries.id)).all(), entryContexts(db)]);
  return rows.map((r) => toEntry(r, contextOf(r.entry.id)));
}

async function getEntry(db: Conn, id: number): Promise<LibraryEntry | null> {
  const row = await joined(db).where(eq(libraryEntries.id, id)).get();
  return row ? toEntry(row, (await entryContexts(db, [id]))(id)) : null;
}

export async function requireEntry(db: Conn, id: number): Promise<LibraryEntry> {
  const entry = await getEntry(db, id);
  if (!entry) throw new AppError("Game not found", 404);
  return entry;
}

/** A game row's IGDB id, or null for a game added by hand. */
export const igdbIdOf = (game: { source: GameSource; sourceId: string | null }) => (game.source === "igdb" && game.sourceId ? Number(game.sourceId) : null);

/** The entry for an IGDB game, if it is already in the library. */
export async function entryIdForIgdb(db: Conn, igdbIds: number[]): Promise<Map<number, number>> {
  if (!igdbIds.length) return new Map();
  const rows = await db
    .select({ sourceId: games.sourceId, entryId: libraryEntries.id })
    .from(games)
    .innerJoin(libraryEntries, eq(libraryEntries.gameId, games.id))
    .where(and(eq(games.source, "igdb"), inArray(games.sourceId, igdbIds.map(String))))
    .all();
  return new Map(rows.map((r) => [Number(r.sourceId), r.entryId]));
}

/** An entry whose title matches, ignoring case, accents and punctuation. */
async function findByTitle(db: Conn, title: string): Promise<LibraryEntry | null> {
  const wanted = normalizeTitle(title);
  if (!wanted) return null;
  const rows = await db.select({ id: libraryEntries.id, title: games.title }).from(libraryEntries).innerJoin(games, eq(games.id, libraryEntries.gameId)).all();
  const hit = rows.find((r) => normalizeTitle(r.title) === wanted);
  return hit ? getEntry(db, hit.id) : null;
}

/** The library row for a game just added, with its start/finish dates set by status. */
const newEntry = (gameId: number, { status, storefront, earlierMinutes, finishCounts: counts }: EntryInput, platform: string | undefined) => {
  const dates = datesFor(status, { startedOn: null, finishedOn: null });
  return {
    gameId,
    status,
    statusSetAt: new Date().toISOString(),
    platforms: platform ? [platform] : [],
    storefront: storefront ?? null,
    ...dates,
    ...(dates.finishedOn && counts === false && { uncountedFinishes: [dates.finishedOn] }),
    // Hours already played when adding: earlier playtime, counted up to today.
    ...(earlierMinutes && { earlierMinutes, earlierUntil: localIsoDate() }),
  };
};

/** Thrown with the existing entry so the app can offer "View" or "Add anyway". */
export class DuplicateError extends AppError {
  readonly existing: LibraryEntry;
  /** Exact: the same IGDB game. Can't be forced. */
  readonly exact: boolean;

  constructor(existing: LibraryEntry, exact: boolean) {
    super(`“${existing.game.title}” is already in your library`, 409);
    this.existing = existing;
    this.exact = exact;
  }

  override body(): ApiErrorBody {
    return { error: this.message, duplicate: this.existing, exact: this.exact };
  }
}

/** What adding a game takes, by hand or from IGDB. */
type EntryInput = Pick<NewGame, "status" | "platform" | "storefront" | "force" | "earlierMinutes" | "finishCounts">;

/**
 * Dates that follow a status: starting a game sets its start date, finishing it
 * sets its finish date. Replaying a game with only a finish date sets neither:
 * it can't have started after it was finished. Nor can it finish before it
 * started, which may be "tomorrow" here (see checkDate).
 */
function datesFor(status: GameStatus, current: { startedOn: string | null; finishedOn: string | null }) {
  const out: { startedOn?: string; finishedOn?: string } = {};
  const today = localIsoDate();
  if (status === "playing" && !current.startedOn && (!current.finishedOn || today <= current.finishedOn)) out.startedOn = today;
  if (status === "completed" && !current.finishedOn) out.finishedOn = current.startedOn && current.startedOn > today ? current.startedOn : today;
  return out;
}

export async function addManual(db: Db, input: EntryInput & { title: string; releaseYear?: number }): Promise<LibraryEntry> {
  checkEarlierStatus(input.status, input.earlierMinutes);
  const id = await db.transaction(async (tx) => {
    // In the transaction: two quick adds of one game can't both find nothing.
    if (!input.force) {
      const existing = await findByTitle(tx, input.title);
      if (existing) throw new DuplicateError(existing, false);
    }
    const game = await tx
      .insert(games)
      .values({ source: "manual", title: input.title, releaseYear: input.releaseYear ?? null })
      .returning({ id: games.id })
      .get();
    const entry = await tx
      .insert(libraryEntries)
      .values(newEntry(game.id, input, input.platform))
      .returning({ id: libraryEntries.id })
      .get();
    return entry.id;
  });
  return requireEntry(db, id);
}

/**
 * Adds a game from IGDB: details, time to beat and art are kept locally, so
 * the game page shows them without calling out. Only its expansions and DLC
 * list asks IGDB, and only while lookups are on. Time to beat and some details
 * are later brought up to date in the background (updateLibraryMeta).
 */
export async function addFromProvider(db: Db, provider: GameProvider, images: ImageStore, input: EntryInput & { igdbId: number }): Promise<LibraryEntry> {
  checkEarlierStatus(input.status, input.earlierMinutes);
  const already = (await entryIdForIgdb(db, [input.igdbId])).get(input.igdbId);
  if (already) throw new DuplicateError(await requireEntry(db, already), true);

  const details = await provider.game(input.igdbId);
  if (!details) throw new AppError("IGDB has no game with that id", 404);
  if (!input.force) {
    const existing = await findByTitle(db, details.title);
    if (existing) throw new DuplicateError(existing, false);
  }

  // Art is nice to have: a failed download still adds the game.
  const orNone = (kind: ArtKind, download: Promise<string | null>) =>
    download.catch((err: unknown) => {
      log.warn({ igdbId: input.igdbId, kind, err }, "Skipping game art");
      return null;
    });
  const [coverPath, heroPath] = await Promise.all([
    orNone("cover", downloadCover(provider, images, details.coverImageId)),
    orNone("hero", downloadArt(provider, images, details.heroImageId, "hero")),
  ]);
  const art = (id: string | null, path: string | null) => (path ? "saved" : id ? "failed" : "none in IGDB");
  log.debug(
    { igdbId: details.id, cover: art(details.coverImageId, coverPath), hero: art(details.heroImageId, heroPath) },
    `Added "${details.title}" from IGDB`,
  );

  const ttb = details.timeToBeat;
  const add = async (tx: Conn): Promise<{ id: number; replaced: (string | null)[] }> => {
    // Check again inside the transaction: another add of the same game may
    // have finished while we were downloading. Its game row and art stay as they are.
    const taken = (await entryIdForIgdb(tx, [details.id])).get(details.id);
    if (taken) throw new DuplicateError(await requireEntry(tx, taken), true);
    if (!input.force) {
      const sameTitle = await findByTitle(tx, details.title);
      if (sameTitle) throw new DuplicateError(sameTitle, false);
    }

    // A games row without an entry can be reused with fresh data, and none
    // of its old art (uploads included): those files are released below.
    const old = await tx
      .select({ a: games.coverPath, b: games.heroPath, c: games.customCoverPath, d: games.customHeroPath })
      .from(games)
      .where(and(eq(games.source, "igdb"), eq(games.sourceId, String(details.id))))
      .get();
    const values = {
      source: "igdb" as const,
      sourceId: String(details.id),
      title: details.title,
      releaseYear: details.releaseYear,
      ...factColumns(details),
      genres: details.genres,
      summary: details.summary,
      coverPath,
      heroPath,
      customCoverPath: null,
      customHeroPath: null,
      ttbRushed: ttb?.rushed ?? null,
      ttbNormal: ttb?.normal ?? null,
      ttbComplete: ttb?.complete ?? null,
    };
    const game = await tx
      .insert(games)
      .values(values)
      .onConflictDoUpdate({ target: [games.source, games.sourceId], set: values })
      .returning({ id: games.id })
      .get();
    const platform = input.platform ?? (details.platforms.length === 1 ? details.platforms[0] : undefined);
    const entry = await tx
      .insert(libraryEntries)
      .values(newEntry(game.id, input, platform))
      .returning({ id: libraryEntries.id })
      .get();
    return { id: entry.id, replaced: old ? [old.a, old.b, old.c, old.d] : [] };
  };
  const { id, replaced } = await db.transaction(add).catch(async (err: unknown) => {
    // Not added: the art just downloaded for it isn't anyone's.
    await removeUnusedImages(db, images, [coverPath, heroPath]);
    throw err;
  });
  await removeUnusedImages(db, images, replaced);
  return requireEntry(db, id);
}

/** An image from the game database, saved. Null when it has none. */
const downloadArt = async (provider: GameProvider, images: ImageStore, imageId: string | null, size: ImageSize) =>
  imageId ? images.save(await provider.image(imageId, size)) : null;

/** The large cover, or the small one when that fails. */
const downloadCover = (provider: GameProvider, images: ImageStore, imageId: string | null) =>
  downloadArt(provider, images, imageId, "cover-large").catch((err: unknown) => {
    if (err instanceof LookupsOffError) throw err;
    return downloadArt(provider, images, imageId, "cover");
  });

/** Decided: a wishlist game isn't played yet, so it has no earlier playtime. */
export function checkEarlierStatus(status: GameStatus, earlierMinutes: number | null | undefined) {
  if (earlierMinutes && status === "wishlist") throw new AppError("A wishlist game has no earlier playtime", 400);
}

/** Notes when I changed a game's status myself. */
function pickedNow(status: GameStatus) {
  const now = new Date().toISOString();
  return { statusSetAt: now, ...(status === "playing" && { playingSetAt: now }) };
}

export async function patchEntry(db: Db, id: number, patch: EntryPatch): Promise<LibraryEntry> {
  const { title, releaseYear, finishCounts: counts, ...entryPatch } = patch;
  // The checks read what the update changes: one transaction, so two quick edits can't pass them apart.
  return db.transaction(async (tx) => {
    const current = await requireEntry(tx, id);
    if ((title !== undefined || releaseYear !== undefined) && current.game.source !== "manual") {
      throw new AppError("Title and year come from IGDB and can't be edited", 400);
    }
    // Decided: a custom estimate only when IGDB has none, never an override.
    if (entryPatch.customTtbMinutes != null && current.game.timeToBeat) {
      throw new AppError("This game already has a time to beat from IGDB", 400);
    }
    const startedOn = entryPatch.startedOn !== undefined ? entryPatch.startedOn : current.startedOn;
    const finishedOn = entryPatch.finishedOn !== undefined ? entryPatch.finishedOn : current.finishedOn;
    // Only what this edit changes: a date saved before these checks must not block every other edit.
    const changed = [startedOn !== current.startedOn && startedOn, finishedOn !== current.finishedOn && finishedOn].filter((d) => typeof d === "string");
    for (const date of changed) checkDate(date);
    if (changed.length) checkStartFinish(startedOn, finishedOn);

    const statusDates = entryPatch.status && entryPatch.status !== current.status ? datesFor(entryPatch.status, { startedOn, finishedOn }) : {};
    if (title !== undefined || releaseYear !== undefined) {
      await tx.update(games).set({ title, releaseYear }).where(eq(games.id, current.game.id)).run();
    }
    const set: Partial<typeof libraryEntries.$inferInsert> = { ...entryPatch, ...statusDates };
    if (entryPatch.status && entryPatch.status !== current.status) Object.assign(set, pickedNow(entryPatch.status));
    const finish = set.finishedOn !== undefined ? set.finishedOn : current.finishedOn;
    const moved = finish !== current.finishedOn;
    if (moved || counts !== undefined) {
      const row = await tx.select({ uncounted: libraryEntries.uncountedFinishes }).from(libraryEntries).where(eq(libraryEntries.id, id)).get();
      let uncounted = row?.uncounted ?? [];
      // Correcting a finish's date keeps its choice. Clearing it, or completing the game anew, starts over.
      if (moved && current.finishedOn) uncounted = withFinish(uncounted, current.finishedOn, true);
      const completing = set.status === "completed" && current.status !== "completed";
      if (finish) uncounted = withFinish(uncounted, finish, counts ?? (completing || current.finishCounts));
      set.uncountedFinishes = uncounted;
    }
    if (Object.keys(set).length) await tx.update(libraryEntries).set(set).where(eq(libraryEntries.id, id)).run();
    if (entryPatch.status && leavesUpNext(entryPatch.status)) await tx.delete(upNext).where(eq(upNext.entryId, id)).run();
    return requireEntry(tx, id);
  });
}

/** Sets one status on many games. Returns how many changed. */
export async function bulkStatus(db: Db, ids: number[], status: GameStatus): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.select().from(libraryEntries).where(inArray(libraryEntries.id, ids)).all();
    let changed = 0;
    for (const row of rows) {
      if (row.status === status) continue;
      changed++;
      await tx
        .update(libraryEntries)
        .set({ status, ...pickedNow(status), ...datesFor(status, row) })
        .where(eq(libraryEntries.id, row.id))
        .run();
    }
    if (leavesUpNext(status)) await tx.delete(upNext).where(inArray(upNext.entryId, ids)).run();
    return changed;
  });
}

/** Sets whether many games' current finish counts in its year. Returns how many changed; games with no finish date can't. */
export async function bulkFinishCounts(db: Db, { include, exclude }: FinishCountsInput): Promise<number> {
  return db.transaction(async (tx) => {
    let changed = 0;
    for (const [ids, counts] of [
      [include, true],
      [exclude, false],
    ] as const) {
      const rows = await tx.select().from(libraryEntries).where(inArray(libraryEntries.id, ids)).all();
      for (const row of rows) {
        if (!row.finishedOn || finishCounts(row) === counts) continue;
        changed++;
        await tx
          .update(libraryEntries)
          .set({ uncountedFinishes: withFinish(row.uncountedFinishes, row.finishedOn, counts) })
          .where(eq(libraryEntries.id, row.id))
          .run();
      }
    }
    return changed;
  });
}

/** Deletes the entry, its game, and any art no other game uses. */
export async function deleteEntry(db: Db, images: ImageStore, id: number): Promise<void> {
  if (!(await deleteEntries(db, images, [id]))) throw new AppError("Game not found", 404);
}

/** Deletes many games like deleteEntry, all or none. Returns how many; ones that are already gone are skipped. */
export async function deleteEntries(db: Db, images: ImageStore, ids: number[]): Promise<number> {
  const gone = await db.transaction(async (tx) => {
    const gameIds = tx.select({ id: libraryEntries.gameId }).from(libraryEntries).where(inArray(libraryEntries.id, ids));
    // The entries, their sessions and places in Up next go with the games.
    const deleted = await tx.delete(games).where(inArray(games.id, gameIds)).returning().all();
    // A Discover hide of these games would be left pointing at nothing.
    await tx
      .delete(discoverHidden)
      .where(inArray(discoverHidden.key, ids.map(entryKey)))
      .run();
    return deleted;
  });
  await removeUnusedImages(
    db,
    images,
    gone.flatMap((g) => [g.coverPath, g.heroPath, g.customCoverPath, g.customHeroPath]),
  );
  return gone.length;
}

const customColumn = { cover: "customCoverPath", hero: "customHeroPath" } as const;

/** Shows an uploaded image as the game's cover or hero, in place of any earlier upload. */
export async function setCustomArt(db: Db, images: ImageStore, id: number, kind: ArtKind, bytes: Uint8Array): Promise<LibraryEntry> {
  const entry = await requireEntry(db, id);
  const name = await images.save(bytes);
  await replaceCustomArt(db, images, entry.game.id, kind, name);
  return requireEntry(db, id);
}

/** Drops an uploaded cover or hero: the game database's art (if any) shows again. */
export async function removeCustomArt(db: Db, images: ImageStore, id: number, kind: ArtKind): Promise<LibraryEntry> {
  const entry = await requireEntry(db, id);
  await replaceCustomArt(db, images, entry.game.id, kind, null);
  return requireEntry(db, id);
}

async function replaceCustomArt(db: Db, images: ImageStore, gameId: number, kind: ArtKind, name: string | null) {
  const column = customColumn[kind];
  const old = await db.transaction(async (tx) => {
    const row = await tx.select({ path: games[column] }).from(games).where(eq(games.id, gameId)).get();
    await tx
      .update(games)
      .set({ [column]: name })
      .where(eq(games.id, gameId))
      .run();
    return row;
  });
  // No row: the game was deleted during the upload, so nothing shows the new file. The caller answers 404.
  await removeUnusedImages(db, images, [old ? old.path : name]);
}

/**
 * Downloads the game's cover and hero from IGDB again. Brings back art an
 * upload replaced before uploads were kept apart, and repairs art that failed
 * to download when the game was added. Uploads stay (they have their own
 * Remove), and art IGDB no longer has is kept.
 */
export async function restoreProviderArt(db: Db, provider: GameProvider, images: ImageStore, id: number): Promise<LibraryEntry> {
  const entry = await requireEntry(db, id);
  const igdbId = igdbIdOf(entry.game);
  if (igdbId === null) throw new AppError("Only games from IGDB have art to restore", 400);
  const details = await provider.game(igdbId);
  if (!details) throw new AppError("IGDB no longer has this game", 404);
  const got = await Promise.allSettled([downloadCover(provider, images, details.coverImageId), downloadArt(provider, images, details.heroImageId, "hero")]);
  const failed = got.find((r) => r.status === "rejected");
  if (failed) {
    // All or nothing: don't leave half the art changed, or a saved file unused.
    await removeUnusedImages(
      db,
      images,
      got.map((r) => (r.status === "fulfilled" ? r.value : null)),
    );
    throw failed.reason;
  }
  const [coverPath, heroPath] = got.map((r) => (r.status === "fulfilled" ? r.value : null));
  const old = await db.transaction(async (tx) => {
    const row = await tx.select({ a: games.coverPath, b: games.heroPath }).from(games).where(eq(games.id, entry.game.id)).get();
    const fresh = { ...(coverPath && { coverPath }), ...(heroPath && { heroPath }) };
    if (Object.keys(fresh).length) await tx.update(games).set(fresh).where(eq(games.id, entry.game.id)).run();
    return row;
  });
  // No row: the game was deleted during the download, so the new files are the unused ones.
  await removeUnusedImages(db, images, old ? [old.a, old.b] : [coverPath, heroPath]);
  return requireEntry(db, id);
}

/**
 * Replaces the game's IGDB cover, `current`, with IGDB's large one. False, with
 * nothing changed, when IGDB has none that is larger.
 */
export async function sharpenCover(db: Db, provider: GameProvider, images: ImageStore, game: LibraryEntry["game"], current: ImageDimensions): Promise<boolean> {
  const igdbId = igdbIdOf(game);
  const imageId = igdbId === null ? null : (await provider.game(igdbId))?.coverImageId;
  if (!imageId) return false;
  const bytes = await provider.image(imageId, "cover-large");
  const size = jpegSize(bytes);
  if (!size || size.width <= current.width || size.height <= current.height) return false;
  const coverPath = await images.save(bytes);
  const old = await db.transaction(async (tx) => {
    const row = await tx.select({ path: games.coverPath }).from(games).where(eq(games.id, game.id)).get();
    await tx.update(games).set({ coverPath }).where(eq(games.id, game.id)).run();
    return row;
  });
  // No row: the game was deleted during the download, so the new file is the unused one.
  await removeUnusedImages(db, images, [old ? old.path : coverPath]);
  return true;
}

const IMAGES_PER_CHECK = 100;
const artColumns = { cover: games.coverPath, hero: games.heroPath, customCover: games.customCoverPath, customHero: games.customHeroPath };

/** Removes the files of these images that no game shows. */
async function removeUnusedImages(db: Db, images: ImageStore, names: (string | null | undefined)[]) {
  const all = [...new Set(names.filter((n): n is string => !!n))];
  // Many at once, so deleting hundreds of games is quick. In parts, so a game added meanwhile with the same art keeps it.
  for (const part of chunks(all, IMAGES_PER_CHECK)) {
    const rows = await db
      .select(artColumns)
      .from(games)
      .where(or(...Object.values(artColumns).map((column) => inArray(column, part))))
      .all();
    const used = new Set(rows.flatMap((r) => Object.values(r)));
    await Promise.all(
      part
        .filter((name) => !used.has(name))
        // What was asked is already saved: a file that stays behind doesn't make it fail.
        .map((name) => images.remove(name).catch((err: unknown) => log.warn({ name, err }, "Couldn't remove unused art"))),
    );
  }
}

/**
 * Rewrites saved platform names to their canonical form ("PS5" →
 * "PlayStation 5"). Runs at startup; only rows that change are written, so
 * it is cheap once everything is normalized, and picks up new aliases later.
 */
export async function normalizeSavedPlatforms(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.select({ id: libraryEntries.id, platforms: libraryEntries.platforms }).from(libraryEntries).all();
    let changed = 0;
    for (const row of rows) {
      const next = normalizePlatforms(row.platforms);
      if (next.length === row.platforms.length && next.every((p, i) => p === row.platforms[i])) continue;
      // Keep updated_at: this is housekeeping, not an edit.
      await tx
        .update(libraryEntries)
        .set({ platforms: next, updatedAt: sql`${libraryEntries.updatedAt}` })
        .where(eq(libraryEntries.id, row.id))
        .run();
      changed++;
    }
    return changed;
  });
}
