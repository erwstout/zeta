import { DISCOVER_BROWSE_MAX, type DiscoverBrowse, type DiscoverPick } from "@zeta/shared";
import { Button, FeaturedPick, PickGrid, type PickSummary, PickTile, SectionHeader } from "@zeta/ui";
import type { ReactNode } from "react";
import { type DiscoverSearch, genreLabel, releasedPhrase } from "../lib/discoverFilter.ts";
import { plural } from "../lib/format.ts";
import { igdbArtSeed } from "../lib/games.ts";
import { addPickAction, pickSummary } from "../lib/picks.ts";
import { BeyondLibrary } from "./BeyondLibrary.tsx";
import { EmptyState } from "./EmptyState.tsx";

export interface DiscoverResultsProps {
  results: DiscoverBrowse | null;
  /** Why there are no new games, or no newer ones. False when there is nothing to say. */
  notices: ReactNode;
  filter: DiscoverSearch;
  loading: boolean;
  busy: ReadonlySet<string>;
  onAdd: (pick: DiscoverPick) => void;
  onQueue: (pick: DiscoverPick) => void;
  onOpen: (pick: DiscoverPick) => void;
  onHide: (pick: DiscoverPick) => void;
  onShowMore: () => void;
  onFilter: (next: DiscoverSearch) => void;
}

/** Filtered Discover: my matching backlog, then games I don't have: the best match big, the rest as a grid. */
export function DiscoverResults({ results, notices, filter, loading, busy, onAdd, onQueue, onOpen, onHide, onShowMore, onFilter }: DiscoverResultsProps) {
  if (!results)
    return (
      <p className="text-muted" role="status">
        Finding picks…
      </p>
    );
  const both = filter.released != null && filter.genre != null;
  const [best, ...rest] = results.picks;
  const count = results.total + results.backlogTotal;
  const phrase = [filter.released && releasedPhrase(filter.released), filter.genre && genreLabel(filter.genre)].filter(Boolean).join(" · ");
  const fromKey = (id: string) => [...results.picks, ...results.backlog].find((p) => p.key === id);
  const act = (fn: (p: DiscoverPick) => void) => (s: PickSummary) => {
    const p = fromKey(s.id);
    if (p) fn(p);
  };

  if (count === 0) {
    return (
      <>
        {notices}
        <EmptyState icon="discover" title="No picks match">
          <p>
            Nothing {phrase ? `for ${phrase.toLowerCase()}` : "here"} yet.
            {!results.lookups || results.rated < results.ratedNeeded
              ? " New picks need game lookups and a few ratings."
              : " Try a wider time or another genre."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {filter.genre && (
              <Button size="sm" onClick={() => onFilter({ released: filter.released })}>
                Any genre
              </Button>
            )}
            {filter.released && (
              <Button size="sm" onClick={() => onFilter({ genre: filter.genre })}>
                Any time
              </Button>
            )}
            {both && (
              <Button size="sm" onClick={() => onFilter({})}>
                Clear all
              </Button>
            )}
          </div>
        </EmptyState>
      </>
    );
  }

  return (
    <div className={loading ? "flex flex-col gap-8 opacity-70 transition-opacity" : "flex flex-col gap-8 transition-opacity"} aria-busy={loading}>
      <div className="flex items-center justify-between gap-4">
        <p className="text-small text-muted" role="status">
          <strong className="text-fg">{plural(count, "pick")}</strong>
          {phrase && ` · ${phrase}`} · best fit first
        </p>
        {both && (
          <button
            type="button"
            onClick={() => onFilter({})}
            className="-my-3 min-h-touch shrink-0 text-small font-semibold text-muted underline underline-offset-4 hover:text-fg"
          >
            Clear all
          </button>
        )}
      </div>
      {results.backlog.length > 0 && (
        <section aria-label="Already in your backlog" className="flex flex-col gap-3">
          <SectionHeader title="Already in your backlog" hint="You own these. Queue one up." />
          <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
            {results.backlog.map((p) => (
              <li key={p.key}>
                <PickTile
                  pick={pickSummary(p)}
                  busy={busy.has(p.key)}
                  actionLabel="Up next"
                  onAction={act(onQueue)}
                  onOpen={act(onOpen)}
                  onHide={act(onHide)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      {(best || notices) && (
        <BeyondLibrary>
          {notices}
          {best && (
            <FeaturedPick
              title={best.title}
              coverUrl={best.coverUrl}
              artSeed={igdbArtSeed(best.igdbId)}
              heroUrl={best.heroUrl}
              meta={[best.releaseYear ?? (best.comingSoon ? "Coming soon" : null), ...best.genres.slice(0, 3).map(genreLabel)].filter(Boolean).join(" · ")}
              why={best.why}
              summary={best.summary}
              actionLabel={addPickAction(best).label}
              actionIcon={addPickAction(best).icon}
              busy={busy.has(best.key)}
              onAction={() => onAdd(best)}
              onOpen={() => onOpen(best)}
              onHide={() => onHide(best)}
            />
          )}
          {rest.length > 0 && (
            <PickGrid
              title="More matches"
              picks={rest.map(pickSummary)}
              busyIds={busy}
              actionLabel="Add"
              actionIcon="plus"
              onAction={act(onAdd)}
              onOpen={act(onOpen)}
              onHide={act(onHide)}
              footer={
                results.total > results.picks.length && results.picks.length < DISCOVER_BROWSE_MAX ? (
                  <Button className="self-center" disabled={loading} onClick={onShowMore}>
                    {loading ? "Loading…" : `Show more · ${results.total - results.picks.length} left`}
                  </Button>
                ) : null
              }
            />
          )}
        </BeyondLibrary>
      )}
    </div>
  );
}
