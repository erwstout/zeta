import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { EntryPatch, GameStatus, LibraryEntry } from "@zeta/shared";
import { formatMinutes, type GameSummary } from "@zeta/ui";
import { api, type ArtKind, keys, read, uploadArt } from "./api.ts";

/** The UI's game shape. Ratings: API stores half stars 1–10, the UI shows 0–5. */
export function toSummary(entry: LibraryEntry): GameSummary {
  return {
    id: String(entry.id),
    title: entry.game.title,
    status: entry.status,
    coverUrl: entry.game.coverUrl,
    heroUrl: entry.game.heroUrl,
    platform: entry.platforms.join(", ") || undefined,
    ownership: entry.storefront ?? undefined,
    minutesPlayed: entry.minutesPlayed,
    queuePosition: entry.upNextPosition ?? undefined,
    rating: entry.rating ? entry.rating / 2 : undefined,
    genres: entry.game.genres,
  };
}

/** Keeps the cache in step after an entry changes. */
function useEntryUpdated() {
  const qc = useQueryClient();
  return (entry: LibraryEntry) => {
    qc.setQueryData(keys.entry(entry.id), entry);
    qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.map((e) => (e.id === entry.id ? entry : e)));
  };
}

export function usePatchEntry(id: number) {
  const updated = useEntryUpdated();
  return useMutation({
    mutationFn: (patch: EntryPatch) => read<LibraryEntry>(api.library[":id"].$patch({ param: { id: String(id) }, json: patch })),
    onSuccess: updated,
  });
}

export function useBulkStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: number[]; status: GameStatus }) => read<{ updated: number }>(api.library.$patch({ json: body })),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.library }),
  });
}

export function useDeleteEntry(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => read<void>(api.library[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => {
      qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.filter((e) => e.id !== id));
      qc.removeQueries({ queryKey: keys.entry(id) });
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
    mutationFn: () => read<LibraryEntry>(api.library[":id"][kind].$delete({ param: { id: String(id) } })),
    onSuccess: updated,
  });
  return { upload, remove, progress };
}

/** Download an IGDB game's cover and hero again, dropping any uploads. */
export function useRestoreArt(id: number) {
  const updated = useEntryUpdated();
  return useMutation({
    mutationFn: () => read<LibraryEntry>(api.library[":id"].art.restore.$post({ param: { id: String(id) } })),
    onSuccess: updated,
  });
}

/** Today as YYYY-MM-DD in the browser's time zone. */
export const todayIso = () => new Date().toLocaleDateString("en-CA");

const dateFormat: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/**
 * "2026-12-19" → "Dec 19, 2026". A full timestamp (e.g. createdAt, in UTC)
 * is shown in the browser's time zone, so an evening add isn't dated tomorrow.
 */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  if (iso.length > 10) return new Date(iso).toLocaleDateString(undefined, dateFormat);
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString(undefined, dateFormat);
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

/** YYYY-MM-DD for n days before today, in the browser's time zone. */
export function daysAgoIso(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("en-CA");
}
