import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { keepPreviousData } from "@tanstack/react-query";
import type { DiscoverBrowse, DiscoverState, GameStatus, HidePick, RelatedGame } from "@zeta/shared";
import type { DiscoverSearch } from "./discoverFilter.ts";
import { api, invalidateLibrary, keys, read } from "./api.ts";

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
export function useAddPick() {
  const qc = useQueryClient();
  const drop = useDropPicks();
  return useMutation({
    mutationFn: ({ igdbId, status = "backlog", force }: { igdbId: number; key: string; status?: GameStatus; force?: boolean }) =>
      read(api.library.$post({ json: { source: "igdb", igdbId, status, ...(force && { force }) } })),
    onSuccess: (entry, { key, igdbId }) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      drop([key]);
      // Related games show it as added right away.
      qc.setQueriesData<RelatedGame[]>({ queryKey: keys.allRelated }, (list) =>
        list?.map((g) => (g.igdbId === igdbId ? { ...g, inLibrary: entry.id } : g)),
      );
      // The new game may join the backlog row, so reload Discover too.
      void invalidateLibrary(qc);
    },
  });
}
