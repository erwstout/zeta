import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type LibraryEntry, upNextOrder } from "@zeta/shared";
import { useRef } from "react";
import { api, invalidateDiscover, invalidateLibrary, keys, libraryQuery, read, writeLibrary } from "./api.ts";
import { useEntryUpdated } from "./games.ts";

/** Up next in order, read from the library list (each entry knows its place). */
export function useUpNext() {
  return useQuery({
    ...libraryQuery(),
    select: upNextOrder,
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
    // Queued games leave Discover's backlog picks.
    void invalidateDiscover(qc);
  };
}

/** For the hooks below: like useLateError, it also runs once the component is gone. */
type OnError = (err: Error) => void;

export function useAddToUpNext(onError?: OnError) {
  const qc = useQueryClient();
  const apply = useApplyOrder();
  return useMutation({
    mutationFn: (body: { entryId: number; top?: boolean }) => read(api["up-next"].$post({ json: body })),
    onSuccess: ({ ids }) => writeLibrary(qc, () => apply(ids)),
    onError,
  });
}

export function useRemoveFromUpNext(onError?: OnError) {
  const qc = useQueryClient();
  const apply = useApplyOrder();
  return useMutation({
    mutationFn: (entryId: number) => read(api["up-next"][":entryId"].$delete({ param: { entryId: String(entryId) } })),
    onSuccess: ({ ids }) => writeLibrary(qc, () => apply(ids)),
    onError,
  });
}

/** Undo for a removal: queues the game again, in the place it had (`order` is Up next before it left). */
export function useUndoRemove() {
  const qc = useQueryClient();
  const apply = useApplyOrder();
  return useMutation({
    mutationFn: async ({ entryId, order }: { entryId: number; order: number[] }) => {
      const { ids } = await read(api["up-next"].$post({ json: { entryId } }));
      // Moved, added to or shortened since: leave the rest as it is, with this game last.
      const others = order.filter((id) => id !== entryId);
      if (ids.length !== order.length || !others.every((id, i) => ids[i] === id)) return { ids };
      return read(api["up-next"].$put({ json: { ids: order } }));
    },
    onSuccess: ({ ids }) => writeLibrary(qc, () => apply(ids)),
    // The first half may have gone through.
    onError: () => invalidateLibrary(qc),
  });
}

/**
 * Saves a new order. Shows it right away; on failure, reloads the real one.
 * A library fetch already in flight is cancelled so it can't snap the old
 * order back, and with quick taps only the answer to the last order sent is
 * applied, whatever order the answers arrive in.
 */
export function useReorderUpNext(onError?: OnError) {
  const qc = useQueryClient();
  const apply = useApplyOrder();
  const lastSent = useRef(0);
  return useMutation({
    mutationFn: (ids: number[]) => read(api["up-next"].$put({ json: { ids } })),
    onMutate: async (ids) => {
      const seq = ++lastSent.current;
      apply(ids);
      await qc.cancelQueries({ queryKey: keys.library });
      return { seq };
    },
    onSuccess: ({ ids }, _vars, context) => {
      if (context?.seq === lastSent.current) apply(ids);
    },
    onError: (err) => {
      onError?.(err);
      return invalidateLibrary(qc);
    },
  });
}

/** Moves one item, returning a new array. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const moved = next.splice(from, 1);
  next.splice(to, 0, ...moved);
  return next;
}

/** Start playing: status "playing", which also takes the game off Up next. */
export function useStartGame(onError?: (err: Error, id: number) => void) {
  const updated = useEntryUpdated();
  return useMutation({
    mutationFn: (id: number) => read(api.library[":id"].$patch({ param: { id: String(id) }, json: { status: "playing" } })),
    onSuccess: updated,
    onError,
  });
}
