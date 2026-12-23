import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ImportJobStatus } from "@zeta/shared";
import { useEffect, useRef } from "react";
import { importsQuery, invalidateOwned } from "../lib/api.ts";

/** Reloads the library when an import finishes, whatever page I'm on by then. Shows nothing. */
export function ImportWatcher() {
  const qc = useQueryClient();
  // Polls only while an import is busy.
  const jobs = useQuery(importsQuery()).data;
  const seen = useRef<ReadonlyMap<number, ImportJobStatus> | null>(null);
  useEffect(() => {
    if (!jobs) return;
    const before = seen.current;
    seen.current = new Map(jobs.map((j) => [j.id, j.status]));
    // The first list is from before the library loaded, or as old: nothing to catch up on.
    if (before && jobs.some((j) => j.status === "done" && before.get(j.id) !== "done")) void invalidateOwned(qc);
  }, [jobs, qc]);
  return null;
}
