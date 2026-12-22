import { useQueryClient } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { keys } from "./api.ts";

/** Keeps the cache in step after the IGDB key or the lookups switch changes. */
export function useLookupsUpdated() {
  const qc = useQueryClient();
  return (status: LookupStatus) => {
    qc.setQueryData(keys.lookups, status);
    // Searches, add-ons and related games all depend on it; the status itself is fresh.
    void qc.invalidateQueries({ queryKey: keys.lookups, predicate: (q) => q.queryKey.length > keys.lookups.length });
    void qc.invalidateQueries({ queryKey: keys.discover, exact: true });
  };
}
