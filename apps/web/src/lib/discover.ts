import { keepPreviousData, queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type ApiErrorBody,
  type DiscoverBrowse,
  type DiscoverPick,
  type DiscoverState,
  errorMessage,
  type GameStatus,
  type HidePick,
  type LibraryEntry,
} from "@zeta/shared";
import { useRouter } from "@tanstack/react-router";
import { useToast } from "@zeta/ui";
import { useAppActions } from "./actions.tsx";
import type { DiscoverSearch } from "./discoverFilter.ts";
import { api, ApiError, invalidateOwned, keys, read, writeAnswer } from "./api.ts";
import { withoutBase } from "./base.ts";
import { useOpenGame } from "./nav.ts";
import { addPickAction } from "./picks.ts";
import { useBusySet } from "./useBusySet.ts";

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

export const hiddenPicksQuery = () => queryOptions({ queryKey: keys.discoverHidden, queryFn: () => read(api.discover.hidden.$get()) });

/** Takes picks out of the cached rows and filtered results right away (dropping rows left empty). */
function useDropPicks() {
  const qc = useQueryClient();
  return (keysToDrop: string[]) => {
    const keep = (p: { key: string }) => !keysToDrop.includes(p.key);
    qc.setQueryData<DiscoverState>(
      keys.discover,
      (s) =>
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

/** `onError` also runs once the page is gone. */
export function useRefreshDiscover(onError: (err: Error) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => read(api.discover.refresh.$post()),
    onSuccess: (state) => writeAnswer(qc, discoverQuery(), state),
    onError,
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

export function useUnhidePick(onError?: (err: Error) => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => read(api.discover.hidden[":key"].$delete({ param: { key } })),
    onError,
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
      void invalidateOwned(qc);
    },
  });
}

/**
 * Adding picks from cards and their own pages: says what happened, and knows which
 * picks are busy. The game's own page turns into its library page by itself (see UnownedGamePage).
 */
export function useAddPicks() {
  const router = useRouter();
  const qc = useQueryClient();
  const openEntry = useOpenGame();
  const toast = useToast();
  const addPick = useAddPick();
  const [busy, setPickBusy] = useBusySet<string>();

  const add = async (pick: DiscoverPick, status: "backlog" | "wishlist" | "completed" = addPickAction(pick).status, force = false) => {
    if (pick.igdbId == null) return;
    const { key } = pick;
    // On the game's own page, no link: its library page opens by itself, maybe before the answer is read. Unless I left meanwhile.
    const path = () => withoutBase(router.history.location.pathname);
    const itsPage = `/games/${pick.igdbId}`;
    const wasThere = path() === itsPage;
    const link = (entryId: number) =>
      wasThere && [itsPage, `/library/${entryId}`].includes(path()) ? {} : { action: { label: "Open", onClick: () => openEntry(entryId) } };
    setPickBusy(key, true);
    try {
      // Not mutate() callbacks: those only run for the latest add, and several can run at once.
      const entry = await addPick.mutateAsync({ igdbId: pick.igdbId, key, status, force });
      toast({
        text: `Added ${entry.game.title} ${status === "completed" ? "as completed" : `to your ${status}`}`,
        ...link(entry.id),
      });
    } catch (err) {
      const { duplicate: dup, exact }: ApiErrorBody = err instanceof ApiError && err.status === 409 ? err.body : {};
      if (dup && exact) {
        // Added elsewhere (another tab or device): catch up.
        void invalidateOwned(qc);
        toast({ text: errorMessage(err), ...link(dup.id) });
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

/** Hides a pick, says so, and offers what fits the reason. True when it is hidden. */
export function useHidePicks(add: ReturnType<typeof useAddPicks>["add"]) {
  const toast = useToast();
  const actions = useAppActions();
  const hide = useHidePick();
  const unhide = useUnhidePick();
  return async (pick: DiscoverPick, choice: Omit<HidePick, "key">): Promise<boolean> => {
    // Not mutate() callbacks: the page may be gone before the answer, or before Undo is tapped.
    const undo = () => unhide.mutateAsync(pick.key).catch((err: unknown) => toast({ text: errorMessage(err) }));
    const next = () => {
      const { entryId } = pick;
      if (choice.reason !== "played") return { label: "Undo", onClick: () => void undo() };
      // Logging it (marked finished) sets it completed with a date.
      if (entryId != null) return { label: "Log it", onClick: () => actions.logSession({ entryId }) };
      return { label: "Add as completed", onClick: () => void add(pick, "completed") };
    };
    try {
      await hide.mutateAsync({ key: pick.key, ...choice });
      toast({ text: `Hid ${pick.title}`, action: next() });
      return true;
    } catch (err) {
      toast({ text: errorMessage(err) });
      return false;
    }
  };
}
