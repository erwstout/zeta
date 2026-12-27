import { useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { authQuery, keys, writeAnswer } from "./api.ts";

/**
 * After logging in or out: nothing loaded before may be shown to (or refused
 * for) the new session. Unsaved notes outlive a login that ran out, not a log out.
 */
export function useSessionChanged() {
  const qc = useQueryClient();
  return async (status: AuthStatus) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] && !(status.authenticated && q.queryKey[0] === keys.noteDrafts[0]) });
    await writeAnswer(qc, authQuery(), status);
  };
}
