import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ArtKind, EarlierPlaytimeInput, EntryPatch, FinishCountsInput, GameStatus, LibraryEntry } from "@zeta/shared";
import { formatMinutes, type GameSummary } from "@zeta/ui";
import { api, invalidateDiscover, invalidateLibrary, invalidateOwned, keys, read, uploadArt, writeLibrary } from "./api.ts";
import { useLateError } from "./useLateError.ts";

/** Seed for a game's placeholder scene: its IGDB id, so remakes that share a title still differ. */
export const igdbArtSeed = (igdbId: number | null | undefined) => (igdbId == null ? undefined : `igdb:${igdbId}`);

/** A library game's IGDB id, or null when it was added by hand. */
export const igdbIdOf = ({ game }: LibraryEntry): number | null => (game.source === "igdb" && game.sourceId ? Number(game.sourceId) : null);

/** The UI's game shape. Ratings: API stores half stars 1–10, the UI shows 0–5. */
export function toSummary(entry: LibraryEntry): GameSummary {
  return {
    id: String(entry.id),
    title: entry.game.title,
    status: entry.status,
    coverUrl: entry.game.coverUrl,
    artSeed: igdbArtSeed(igdbIdOf(entry)),
    heroUrl: entry.game.heroUrl,
    platform: entry.platforms.join(", ") || undefined,
    ownership: entry.storefront ?? undefined,
    minutesPlayed: entry.minutesPlayed,
    queuePosition: entry.upNextPosition ?? undefined,
    rating: entry.rating ? entry.rating / 2 : undefined,
    genres: entry.game.genres,
  };
}

/** Minutes I entered myself: earlier playtime plus the play log. */
const ownMinutes = (entry: LibraryEntry) => entry.minutesLogged + (entry.earlier?.minutes ?? 0);

/** Steam's hours, when they count as playtime (sync is on), or 0. */
export const countedSteamMinutes = ({ steam }: LibraryEntry) => (steam?.counted ? (steam.minutes ?? 0) : 0);

/** Played is Steam's number: it has more hours than I entered myself. */
export const playedOnSteam = (entry: LibraryEntry) => countedSteamMinutes(entry) > ownMinutes(entry);

/** Keeps the cache in step after an entry changes. */
export function useEntryUpdated() {
  const qc = useQueryClient();
  return async (entry: LibraryEntry) => {
    const before = qc.getQueryData<LibraryEntry>(keys.entry(entry.id)) ?? qc.getQueryData<LibraryEntry[]>(keys.library)?.find((e) => e.id === entry.id);
    await writeLibrary(qc, () => {
      qc.setQueryData(keys.entry(entry.id), entry);
      qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.map((e) => (e.id === entry.id ? entry : e)));
    });
    // It left Up next, so every game behind it moved up a place.
    if (before && before.upNextPosition !== entry.upNextPosition) void qc.invalidateQueries({ queryKey: keys.library });
    // The play log shows each game's title and cover.
    if (before && (before.game.title !== entry.game.title || before.game.coverUrl !== entry.game.coverUrl)) {
      void qc.invalidateQueries({ queryKey: keys.allSessions });
    }
    // A new rating or status changes Discover (e.g. "rate 3 more games").
    void invalidateDiscover(qc);
  };
}

/** Saves my details. Saves to one game go out one at a time, so the last one I made is the one that stays. */
export function usePatchEntry(id: number) {
  const updated = useEntryUpdated();
  const onError = useLateError("Couldn't save");
  return useMutation({
    scope: { id: `entry-${id}` },
    mutationFn: (patch: EntryPatch) => read(api.library[":id"].$patch({ param: { id: String(id) }, json: patch })),
    onSuccess: updated,
    onError,
  });
}

/** Set or remove earlier playtime: hours played before ZETA, not a session. */
export function useEarlierPlaytime(id: number) {
  const updated = useEntryUpdated();
  const onError = useLateError("Couldn't save your earlier playtime");
  const param = { id: String(id) };
  const save = useMutation({
    mutationFn: (body: EarlierPlaytimeInput) => read(api.library[":id"].earlier.$put({ param, json: body })),
    onSuccess: updated,
    onError,
  });
  const remove = useMutation({
    mutationFn: () => read(api.library[":id"].earlier.$delete({ param })),
    onSuccess: updated,
    onError,
  });
  return { save, remove };
}

/** A–Z, for lists to pick from. */
export const byTitle = (a: LibraryEntry, b: LibraryEntry) => a.game.title.localeCompare(b.game.title, undefined, { sensitivity: "base", numeric: true });

export function useBulkStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: number[]; status: GameStatus }) => read(api.library.$patch({ json: body })),
    onSettled: () => invalidateLibrary(qc),
  });
}

/** Completed, with a finish date in this year, whether or not it counts in the year's total. */
export const completedIn = (entry: LibraryEntry, year: number) => entry.status === "completed" && !!entry.finishedOn?.startsWith(String(year));

/** Does this game count in the year's "Finished in" total? */
export const countsAsFinished = (entry: LibraryEntry, year = new Date().getFullYear()) => entry.finishCounts && completedIn(entry, year);

/** Counts many finishes in their year, or leaves them out. */
export function useFinishCounts() {
  const qc = useQueryClient();
  const onError = useLateError("Couldn't save");
  return useMutation({
    mutationFn: (body: FinishCountsInput) => read(api.library.finishes.$patch({ json: body })),
    onError,
    onSettled: () => qc.invalidateQueries({ queryKey: keys.library }),
  });
}

/** Drops deleted games from the cache. */
function useEntriesDeleted() {
  const qc = useQueryClient();
  return (ids: number[]) => {
    const gone = new Set(ids);
    qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.filter((e) => !gone.has(e.id)));
    for (const id of ids) {
      qc.removeQueries({ queryKey: keys.entry(id) });
      qc.removeQueries({ queryKey: keys.noteDraft(id) });
    }
    void invalidateOwned(qc);
    // Their sessions and Discover hides went with them.
    void qc.invalidateQueries({ queryKey: keys.allSessions });
    void qc.invalidateQueries({ queryKey: keys.discoverHidden });
  };
}

export function useDeleteEntry(id: number) {
  const deleted = useEntriesDeleted();
  const onError = useLateError("Couldn't delete the game");
  return useMutation({
    mutationFn: () => read(api.library[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => deleted([id]),
    onError,
  });
}

export function useBulkDelete() {
  const qc = useQueryClient();
  const deleted = useEntriesDeleted();
  const onError = useLateError("Couldn't delete the games");
  return useMutation({
    mutationFn: (ids: number[]) => read(api.library.delete.$post({ json: { ids } })),
    onSuccess: (_, ids) => deleted(ids),
    onError: (err) => {
      onError(err);
      // The answer may have been lost after the games were deleted.
      void invalidateOwned(qc);
    },
  });
}

/**
 * Upload or remove a custom cover or hero. `progress` (0–1) follows the
 * running upload, which is cancelled if the component goes away.
 */
export function useCustomArt(id: number, kind: ArtKind) {
  const updated = useEntryUpdated();
  const [progress, setProgress] = useState(0);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const upload = useMutation({
    mutationFn: (file: File) => {
      setProgress(0);
      const controller = new AbortController();
      running.current = controller;
      return uploadArt(id, kind, file, { onProgress: setProgress, signal: controller.signal }).finally(() => {
        if (running.current === controller) running.current = null;
      });
    },
    onSuccess: updated,
  });
  const remove = useMutation({
    mutationFn: () => read(api.library[":id"][kind].$delete({ param: { id: String(id) } })),
    onSuccess: updated,
  });
  return { upload, remove, progress };
}

/** Download an IGDB game's cover and hero again, dropping any uploads. */
export function useRestoreArt(id: number) {
  const updated = useEntryUpdated();
  return useMutation({
    mutationFn: () => read(api.library[":id"].art.restore.$post({ param: { id: String(id) } })),
    onSuccess: updated,
  });
}

/**
 * The one time to beat to show on a card: IGDB's normal time, else rushed,
 * else 100%, else my own estimate. Null when there is none.
 */
export function timeToBeat(entry: LibraryEntry): { minutes: number; mine: boolean } | null {
  const t = entry.game.timeToBeat;
  const igdb = t?.normal ?? t?.rushed ?? t?.complete;
  if (igdb) return { minutes: igdb, mine: false };
  return entry.customTtbMinutes ? { minutes: entry.customTtbMinutes, mine: true } : null;
}

/** "~25h to beat", or null. */
export function timeToBeatLabel(entry: LibraryEntry): string | null {
  const ttb = timeToBeat(entry);
  return ttb ? `~${formatMinutes(ttb.minutes)} to beat${ttb.mine ? " (your est.)" : ""}` : null;
}

/** Percent of the time to beat played so far, 0–100, or undefined. */
export function progressPercent(entry: LibraryEntry): number | undefined {
  const ttb = timeToBeat(entry);
  if (!ttb || !entry.minutesPlayed) return undefined;
  return Math.min(100, Math.round((entry.minutesPlayed / ttb.minutes) * 100));
}
