import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ArtKind, BulkPatch, EarlierPlaytimeInput, EntryPatch, LibraryEntry } from "@zeta/shared";
import { formatMinutes, type GameSummary, useToast } from "@zeta/ui";
import { api, invalidateDiscover, invalidateLibrary, keys, read, uploadArt } from "./api.ts";

/** Seed for a game's placeholder scene: its IGDB id, so remakes that share a title still differ. */
export const igdbArtSeed = (igdbId: number | null | undefined) => (igdbId == null ? undefined : `igdb:${igdbId}`);

/** The UI's game shape. Ratings: API stores half stars 1–10, the UI shows 0–5. */
export function toSummary(entry: LibraryEntry): GameSummary {
  return {
    id: String(entry.id),
    title: entry.game.title,
    status: entry.status,
    coverUrl: entry.game.coverUrl,
    artSeed: entry.game.source === "igdb" && entry.game.sourceId ? `igdb:${entry.game.sourceId}` : undefined,
    heroUrl: entry.game.heroUrl,
    platform: entry.platforms.join(", ") || undefined,
    ownership: entry.storefront ?? undefined,
    minutesPlayed: entry.minutesPlayed,
    queuePosition: entry.upNextPosition ?? undefined,
    rating: entry.rating ? entry.rating / 2 : undefined,
    genres: entry.game.genres,
  };
}

/** Minutes from the play log alone: Played less earlier playtime. */
export const loggedMinutes = (entry: LibraryEntry) => entry.minutesPlayed - (entry.earlier?.minutes ?? 0);

/** Keeps the cache in step after an entry changes. */
function useEntryUpdated() {
  const qc = useQueryClient();
  return (entry: LibraryEntry) => {
    qc.setQueryData(keys.entry(entry.id), entry);
    qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.map((e) => (e.id === entry.id ? entry : e)));
    // A new rating or status changes Discover (e.g. "rate 3 more games").
    void invalidateDiscover(qc);
  };
}

export function usePatchEntry(id: number) {
  const updated = useEntryUpdated();
  return useMutation({
    mutationFn: (patch: EntryPatch) => read(api.library[":id"].$patch({ param: { id: String(id) }, json: patch })),
    onSuccess: updated,
  });
}

/** Set or remove earlier playtime: hours played before ZETA, not a session. */
export function useEarlierPlaytime(id: number) {
  const updated = useEntryUpdated();
  const param = { id: String(id) };
  const save = useMutation({
    mutationFn: (body: EarlierPlaytimeInput) => read(api.library[":id"].earlier.$put({ param, json: body })),
    onSuccess: updated,
  });
  const remove = useMutation({
    mutationFn: () => read(api.library[":id"].earlier.$delete({ param })),
    onSuccess: updated,
  });
  return { save, remove };
}

export function useBulkPatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: BulkPatch) => read(api.library.$patch({ json: body })),
    onSettled: () => invalidateLibrary(qc),
  });
}

/** Does this game count in the year's "Finished in" total? */
export const countsAsFinished = (entry: LibraryEntry, year = new Date().getFullYear()) =>
  entry.status === "completed" && entry.finishCounts && !!entry.finishedOn?.startsWith(String(year));

/** Longer than a normal toast: it asks something. */
const FINISH_TOAST_MS = 8000;

/**
 * Toast for games just marked completed. If any count in this year's total,
 * it offers "Don't count". The toast outlives the sheet or page that raised it.
 */
export function useCompletedToast() {
  const qc = useQueryClient();
  const toast = useToast();
  const { mutate: exclude } = useMutation({
    mutationFn: (ids: number[]) => read(api.library.$patch({ json: { ids, finishCounts: false } })),
    onSuccess: (_, ids) =>
      toast({ text: `${ids.length === 1 ? "Not" : `${ids.length} games not`} counted in “Finished in ${new Date().getFullYear()}”` }),
    onError: (err) => toast({ text: `Couldn't update: ${err.message}` }),
    onSettled: () => invalidateLibrary(qc),
  });
  return (text: string, completed: LibraryEntry[]) => {
    const ids = completed.filter((e) => countsAsFinished(e)).map((e) => e.id);
    toast(ids.length ? { text, action: { label: "Don't count", onClick: () => exclude(ids) }, duration: FINISH_TOAST_MS } : { text });
  };
}

/** Games in the cached library, by id. For after a change has reloaded it. */
export function useCachedEntries() {
  const qc = useQueryClient();
  return (ids: number[]) => qc.getQueryData<LibraryEntry[]>(keys.library)?.filter((e) => ids.includes(e.id)) ?? [];
}

export function useDeleteEntry(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => read(api.library[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => {
      qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.filter((e) => e.id !== id));
      qc.removeQueries({ queryKey: keys.entry(id) });
      // Its sessions went with it.
      void qc.invalidateQueries({ queryKey: keys.allSessions });
      void invalidateDiscover(qc);
      // Search results mark games "In library": refresh them.
      void qc.invalidateQueries({ queryKey: ["lookups", "search"] });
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

const dateFormat: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/**
 * "2026-12-19" → "Dec 19, 2026". A full timestamp (e.g. createdAt, in UTC)
 * is shown in the browser's time zone, so an evening add isn't dated tomorrow.
 */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  if (iso.length > 10) return new Date(iso).toLocaleDateString(undefined, dateFormat);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!ymd) return iso;
  return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])).toLocaleDateString(undefined, dateFormat);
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
