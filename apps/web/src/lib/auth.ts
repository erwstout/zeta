import { useQueryClient } from "@tanstack/react-query";
import type { AuthStatus } from "@zeta/shared";
import { keys } from "./api.ts";

/** After logging in or out: nothing loaded before may be shown to (or refused for) the new session. */
export function useSessionChanged() {
  const qc = useQueryClient();
  return (status: AuthStatus) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.auth[0] });
    qc.setQueryData(keys.auth, status);
  };
}
