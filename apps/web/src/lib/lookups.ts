import { type Query, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LookupStatus } from "@zeta/shared";
import { discoverPicksOnly, invalidateDiscover, keys, lookupsQuery, writeAnswer } from "./api.ts";

/** Whether IGDB can be used: lookups are on and a key is saved. False until known: nothing from IGDB is asked for or shown before that. */
export const useLookupsAvailable = () => useQuery(lookupsQuery()).data?.available ?? false;

/** Whether lookups are known to be off (or have no key), for texts that say so: false while that is still loading. */
export const useLookupsOff = () => useQuery(lookupsQuery()).data?.available === false;

/** Keeps the cache in step after the IGDB key or the lookups switch changes. */
export function useLookupsUpdated() {
  const qc = useQueryClient();
  return async (status: LookupStatus) => {
    await writeAnswer(qc, lookupsQuery(), status);
    // Searches, add-ons and related games all depend on it; the status itself is fresh.
    const answers = { queryKey: keys.lookups, predicate: (q: Query) => q.queryKey.length > keys.lookups.length };
    if (!status.available) {
      // Forget what came from IGDB: a page would show it once more while it reloads.
      qc.removeQueries(answers);
      qc.removeQueries(discoverPicksOnly);
      return;
    }
    void qc.invalidateQueries(answers);
    void invalidateDiscover(qc);
  };
}
