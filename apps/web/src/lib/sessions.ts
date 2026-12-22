import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { NewSession, PlaySession, SessionPatch } from "@zeta/shared";
import { api, invalidateLibrary, keys, read } from "./api.ts";

/** A session changes play time and maybe the game's status: refresh both. */
function useRefresh() {
  const qc = useQueryClient();
  return () => Promise.all([invalidateLibrary(qc), qc.invalidateQueries({ queryKey: keys.allSessions })]);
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

/**
 * Time played over these sessions. A game's own session and Steam's on the same
 * day are likely the same play, so the larger counts (as playDays on the server).
 */
export function sessionsMinutes(sessions: PlaySession[]): number {
  const days = new Map<string, { own: number; steam: number }>();
  for (const s of sessions) {
    const key = `${s.entryId} ${s.playedOn}`;
    const day = days.get(key) ?? { own: 0, steam: 0 };
    day[s.fromSteam ? "steam" : "own"] += s.minutes ?? 0;
    days.set(key, day);
  }
  return [...days.values()].reduce((sum, d) => sum + Math.max(d.own, d.steam), 0);
}
