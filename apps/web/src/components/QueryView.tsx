import type { UseQueryResult } from "@tanstack/react-query";
import { Banner, Button } from "@zeta/ui";
import type { ReactNode } from "react";
import { EmptyState } from "./EmptyState.tsx";

/** A page or section that is still loading. */
export const Loading = () => (
  <p role="status" className="text-muted">
    Loading…
  </p>
);

/** Something didn't load: what the server said, and a way to try again. */
export function LoadFailed({ title, error, onRetry }: { title: string; error: Error; onRetry: () => void }) {
  return (
    <EmptyState icon="warn" title={title}>
      <p>{error.message}</p>
      <Button size="sm" icon="refresh" className="mt-4" onClick={onRetry}>
        Try again
      </Button>
    </EmptyState>
  );
}

/** The same for one part of a page: a banner while its query failed with nothing older to show. */
export const PartFailed = ({ title, query }: { title: string; query: Pick<UseQueryResult, "error" | "isLoadingError"> & { refetch: () => unknown } }) =>
  query.isLoadingError && (
    <Banner tone="warn" title={title} action={{ label: "Try again", onClick: () => void query.refetch() }}>
      {query.error?.message}
    </Banner>
  );

export interface QueryViewProps<T> {
  /** A query, or a few put together. */
  query: Pick<UseQueryResult<T>, "data" | "error"> & { refetch: () => unknown };
  /** Title when nothing could be loaded, e.g. "Couldn't load your library". */
  failed: string;
  children: (data: T) => ReactNode;
}

/**
 * A query's loading, failed and loaded states. Data comes first: when a reload
 * fails (the phone woke up before its Wi-Fi), what is on screen stays, along
 * with anything being typed there. So don't branch on `isError` for this: it
 * is also true while older data is still good to show.
 */
export function QueryView<T>({ query, failed, children }: QueryViewProps<T>) {
  if (query.data !== undefined) return children(query.data);
  if (query.error) return <LoadFailed title={failed} error={query.error} onRetry={() => void query.refetch()} />;
  return <Loading />;
}
