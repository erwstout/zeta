import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { NewSession, SessionPatch } from "@zeta/shared";
import { api, invalidateLibrary, keys, read } from "./api.ts";
import { useLateError } from "./useLateError.ts";

/** The play log changed, so play time and maybe statuses did too: refresh both. */
export function usePlayLogChanged() {
  const qc = useQueryClient();
  return () => Promise.all([invalidateLibrary(qc), qc.invalidateQueries({ queryKey: keys.allSessions })]);
}

export function useLogSession() {
  const refresh = usePlayLogChanged();
  const onError = useLateError("Couldn't log the session");
  return useMutation({
    mutationFn: ({ entryId, ...json }: NewSession & { entryId: number }) => read(api.library[":id"].sessions.$post({ param: { id: String(entryId) }, json })),
    onSuccess: refresh,
    onError,
  });
}

export function usePatchSession() {
  const refresh = usePlayLogChanged();
  const onError = useLateError("Couldn't save the session");
  return useMutation({
    mutationFn: ({ id, ...json }: SessionPatch & { id: number }) => read(api.sessions[":id"].$patch({ param: { id: String(id) }, json })),
    onSuccess: refresh,
    onError,
  });
}

export function useDeleteSession() {
  const refresh = usePlayLogChanged();
  const onError = useLateError("Couldn't delete the session");
  return useMutation({
    mutationFn: (id: number) => read(api.sessions[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: refresh,
    onError,
  });
}
