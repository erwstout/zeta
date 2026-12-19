import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LibraryEntry } from "@zeta/shared";
import { api, keys, libraryQuery, read } from "./api.ts";

type Ids = { ids: number[] };

/** Up next in order, read from the library list (each entry knows its place). */
export function useUpNext() {
  return useQuery({
    ...libraryQuery(),
    select: (list) => list.filter((e) => e.upNextPosition != null).sort((a, b) => a.upNextPosition! - b.upNextPosition!),
  });
}

/** Writes a queue order into the cached library and game pages. */
function useApplyOrder() {
  const qc = useQueryClient();
  return (ids: number[]) => {
    const place = new Map(ids.map((id, i) => [id, i + 1]));
    const withPlace = (e: LibraryEntry) => {
      const upNextPosition = place.get(e.id) ?? null;
      return e.upNextPosition === upNextPosition ? e : { ...e, upNextPosition };
    };
    qc.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.map(withPlace));
    for (const [key, entry] of qc.getQueriesData<LibraryEntry>({ queryKey: keys.library })) {
      // Only single game pages: ["library", id].
      if (key.length === 2 && entry && !Array.isArray(entry)) qc.setQueryData(key, withPlace(entry));
    }
  };
}

export function useAddToUpNext() {
  const apply = useApplyOrder();
  return useMutation({
    mutationFn: (body: { entryId: number; top?: boolean }) => read<Ids>(api["up-next"].$post({ json: body })),
    onSuccess: ({ ids }) => apply(ids),
  });
}

export function useRemoveFromUpNext() {
  const apply = useApplyOrder();
  return useMutation({
    mutationFn: (entryId: number) => read<Ids>(api["up-next"][":entryId"].$delete({ param: { entryId: String(entryId) } })),
    onSuccess: ({ ids }) => apply(ids),
  });
}

const reorderKey = ["up-next", "reorder"] as const;

/**
 * Saves a new order. Shows it right away; on failure, reloads the real one.
 * A library fetch already in flight is cancelled so it can't snap the old
 * order back, and with quick taps only the last answer is applied.
 */
export function useReorderUpNext() {
  const qc = useQueryClient();
  const apply = useApplyOrder();
  return useMutation({
    mutationKey: reorderKey,
    mutationFn: (ids: number[]) => read<Ids>(api["up-next"].$put({ json: { ids } })),
    onMutate: async (ids) => {
      apply(ids);
      await qc.cancelQueries({ queryKey: keys.library });
    },
    onSuccess: ({ ids }) => {
      // This one still counts as running here: more than one means a newer order is on its way.
      if (qc.isMutating({ mutationKey: reorderKey }) <= 1) apply(ids);
    },
    onError: () => qc.invalidateQueries({ queryKey: keys.library }),
  });
}

/** Moves one item, returning a new array. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

/** Start playing: status "playing", which also takes the game off Up next. */
export function useStartGame() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => read<LibraryEntry>(api.library[":id"].$patch({ param: { id: String(id) }, json: { status: "playing" } })),
    onSuccess: (entry) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      return qc.invalidateQueries({ queryKey: keys.library, exact: true });
    },
  });
}
