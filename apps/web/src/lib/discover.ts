import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { keepPreviousData } from "@tanstack/react-query";
import { type DiscoverBrowse, type DiscoverPick, type DiscoverState, errorMessage, type GameStatus, type HidePick, type LibraryEntry } from "@zeta/shared";
import { useNavigate } from "@tanstack/react-router";
import { useToast } from "@zeta/ui";
import { useState } from "react";
import type { DiscoverSearch } from "./discoverFilter.ts";
import { api, ApiError, invalidateLibrary, keys, read } from "./api.ts";

/** Discover's rows. Polls while picks are being worked out. */
export const discoverQuery = () =>
  queryOptions({
    queryKey: keys.discover,
    queryFn: () => read(api.discover.$get()),
    refetchInterval: (q) => (q.state.data?.refreshing ? 2000 : false),
  });

/** Discover filtered by release date and genre (worked out on my server). Keeps the last answer while a new filter loads. */
export const discoverBrowseQuery = (filter: DiscoverSearch, limit: number) =>
  queryOptions({
    queryKey: [...keys.discoverBrowse, filter.released ?? null, filter.genre ?? null, limit] as const,
    queryFn: () =>
      read(
        api.discover.browse.$get({
          query: {
            ...(filter.released ? { released: filter.released } : {}),
            ...(filter.genre ? { genre: filter.genre } : {}),
            limit: String(limit),
          },
        }),
      ),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.refreshing ? 2000 : false),
  });

export const hiddenPicksQuery = () =>
  queryOptions({ queryKey: keys.discoverHidden, queryFn: () => read(api.discover.hidden.$get()) });

/** Takes picks out of the cached rows and filtered results right away (dropping rows left empty). */
function useDropPicks() {
  const qc = useQueryClient();
  return (keysToDrop: string[]) => {
    const keep = (p: { key: string }) => !keysToDrop.includes(p.key);
    qc.setQueryData<DiscoverState>(keys.discover, (s) =>
      s && {
        ...s,
        rows: s.rows.map((r) => ({ ...r, picks: r.picks.filter(keep) })).filter((r) => r.picks.length),
      },
    );
    qc.setQueriesData<DiscoverBrowse>({ queryKey: keys.discoverBrowse }, (b) => {
      if (!b) return b;
      const picks = b.picks.filter(keep);
      return { ...b, picks, total: b.total - (b.picks.length - picks.length), backlog: b.backlog.filter(keep) };
    });
  };
}

export function useRefreshDiscover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => read(api.discover.refresh.$post()),
    onSuccess: (state) => qc.setQueryData(keys.discover, state),
  });
}

export function useHidePick() {
  const qc = useQueryClient();
  const drop = useDropPicks();
  return useMutation({
    mutationFn: (body: HidePick) => read(api.discover.hidden.$post({ json: body })),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: keys.discover, exact: true });
      await qc.cancelQueries({ queryKey: keys.discoverBrowse });
      drop([body.key]);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.discover }),
  });
}

export function useUnhidePick() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => read(api.discover.hidden[":key"].$delete({ param: { key } })),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.discover }),
  });
}

/** Adds a suggested game from IGDB, with its art. `force` adds it even when a game with its title is in the library. */
function useAddPick() {
  const qc = useQueryClient();
  const drop = useDropPicks();
  return useMutation({
    mutationFn: ({ igdbId, status = "backlog", force }: { igdbId: number; key: string; status?: GameStatus; force?: boolean }) =>
      read(api.library.$post({ json: { source: "igdb", igdbId, status, ...(force && { force }) } })),
    onSuccess: (entry, { key }) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      drop([key]);
      // Shows as owned right away, wherever the library says so.
      qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list && [entry, ...list]);
      // The new game may join the backlog row, so reload Discover too.
      void invalidateLibrary(qc);
    },
  });
}

/**
 * Adding picks from cards and sheets: says what happened, and knows which
 * picks are busy. `onOwned` gets the key of a pick that is now in the library (to close its sheet).
 */
export function useAddPicks(onOwned: (key: string) => void) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const addPick = useAddPick();
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const setPickBusy = (key: string, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const openEntry = (entryId: number) => void navigate({ to: "/library/$entryId", params: { entryId: String(entryId) } });

  // Games not out yet can't be played: they go on the wishlist.
  const add = async (pick: DiscoverPick, status: "backlog" | "wishlist" | "completed" = pick.comingSoon ? "wishlist" : "backlog", force = false) => {
    if (pick.igdbId == null) return;
    const { key } = pick;
    setPickBusy(key, true);
    try {
      // Not mutate() callbacks: those only run for the latest add, and several can run at once.
      const entry = await addPick.mutateAsync({ igdbId: pick.igdbId, key, status, force });
      onOwned(key);
      toast({
        text: `Added ${entry.game.title} ${status === "completed" ? "as completed" : `to your ${status}`}`,
        action: { label: "Open", onClick: () => openEntry(entry.id) },
      });
    } catch (err) {
      const dup = err instanceof ApiError && err.status === 409 ? err.body.duplicate : undefined;
      if (dup && err instanceof ApiError && err.body.exact) {
        // Added elsewhere (another tab or device): catch up.
        void invalidateLibrary(qc);
        onOwned(key);
        toast({ text: err.message, action: { label: "Open", onClick: () => openEntry(dup.id) } });
      } else {
        // Remakes often share a title with a game I own: let me add them anyway.
        toast({ text: errorMessage(err), ...(dup && { action: { label: "Add anyway", onClick: () => void add(pick, status, true) } }) });
      }
    } finally {
      setPickBusy(key, false);
    }
  };
  return { add, busy, setPickBusy };
}
