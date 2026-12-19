import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import type { DiscoverState, GameStatus, HiddenPick, HidePick, LibraryEntry } from "@zeta/shared";
import { api, keys, read } from "./api.ts";

/** Discover's rows. Polls while picks are being worked out. */
export const discoverQuery = () =>
  queryOptions({
    queryKey: keys.discover,
    queryFn: () => read<DiscoverState>(api.discover.$get()),
    refetchInterval: (q) => (q.state.data?.refreshing ? 2000 : false),
  });

export const hiddenPicksQuery = () =>
  queryOptions({ queryKey: keys.discoverHidden, queryFn: () => read<HiddenPick[]>(api.discover.hidden.$get()) });

/** Takes picks out of the cached rows right away (dropping rows left empty). */
function useDropPicks() {
  const qc = useQueryClient();
  return (keysToDrop: string[]) =>
    qc.setQueryData<DiscoverState>(keys.discover, (s) =>
      s && {
        ...s,
        rows: s.rows.map((r) => ({ ...r, picks: r.picks.filter((p) => !keysToDrop.includes(p.key)) })).filter((r) => r.picks.length),
      },
    );
}

export function useRefreshDiscover() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => read<DiscoverState>(api.discover.refresh.$post()),
    onSuccess: (state) => qc.setQueryData(keys.discover, state),
  });
}

export function useHidePick() {
  const qc = useQueryClient();
  const drop = useDropPicks();
  return useMutation({
    mutationFn: (body: HidePick) => read<HiddenPick>(api.discover.hidden.$post({ json: body })),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: keys.discover, exact: true });
      drop([body.key]);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: keys.discover }),
  });
}

export function useUnhidePick() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => read<void>(api.discover.hidden[":key"].$delete({ param: { key } })),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.discover }),
  });
}

/** Adds a suggested game from IGDB, with its art. */
export function useAddPick() {
  const qc = useQueryClient();
  const drop = useDropPicks();
  return useMutation({
    mutationFn: ({ igdbId, status = "backlog" }: { igdbId: number; key: string; status?: GameStatus }) =>
      read<LibraryEntry>(api.library.$post({ json: { source: "igdb", igdbId, status } })),
    onSuccess: (entry, { key }) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      drop([key]);
      void qc.invalidateQueries({ queryKey: keys.library });
    },
  });
}
