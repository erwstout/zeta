import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { NewSession, SessionPatch } from "@zeta/shared";
import { api, keys, read } from "./api.ts";

/** A session changes play time and maybe the game's status: refresh both. */
function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: keys.library }), qc.invalidateQueries({ queryKey: keys.allSessions })]);
}

export function useLogSession() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ entryId, ...json }: NewSession & { entryId: number }) =>
      read(api.library[":id"].sessions.$post({ param: { id: String(entryId) }, json })),
    onSuccess: refresh,
  });
}

export function usePatchSession() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, ...json }: SessionPatch & { id: number }) =>
      read(api.sessions[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: refresh,
  });
}

export function useDeleteSession() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (id: number) => read(api.sessions[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: refresh,
  });
}
