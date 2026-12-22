import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { DISCOVER_BROWSE_MAX, DISCOVER_BROWSE_PAGE, type DiscoverBrowse, type DiscoverPick, type DiscoverRow, type DiscoverState, errorMessage, type HidePick } from "@zeta/shared";
import { Banner, Button, FeaturedPick, PickGrid, PickRow, type PickSummary, PickTile, ScreenHeader, SectionHeader, useToast } from "@zeta/ui";
import { useEffect, useState } from "react";
import { DiscoverFilters } from "../components/DiscoverFilters.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { HidePickSheet } from "../components/HidePickSheet.tsx";
import { PickSheet } from "../components/PickSheet.tsx";
import { RandomPickSection } from "../components/RandomPickSection.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { keys } from "../lib/api.ts";
import { igdbArtSeed } from "../lib/games.ts";
import { discoverBrowseQuery, discoverQuery, useAddPicks, useHidePick, useRefreshDiscover, useUnhidePick } from "../lib/discover.ts";
import { type DiscoverSearch, genreLabel, releasedPhrase } from "../lib/discoverFilter.ts";
import { useAddToUpNext, useRemoveFromUpNext } from "../lib/upNext.ts";

const rowHints: Partial<Record<DiscoverRow["id"], string>> = {
  backlog: "Games you already own: short ones, and ones that have waited longest.",
};

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function updatedLabel(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "Updated just now";
  if (min < 60) return `Updated ${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `Updated ${h} h ago`;
  const d = Math.round(h / 24);
  return `Updated ${d} day${d === 1 ? "" : "s"} ago`;
}

/** Discover: picks from my own library, worked out on my server. Filters by release date and genre live in the URL. */
export function DiscoverPage() {
  const filter: DiscoverSearch = useSearch({ from: "/discover" });
  const navigate = useNavigate();
  const filtered = filter.released != null || filter.genre != null;
  // "Show more" grows the page; a new filter starts over.
  const filterKey = `${filter.released ?? ""}|${filter.genre ?? ""}`;
  const [more, setMore] = useState({ key: filterKey, limit: DISCOVER_BROWSE_PAGE });
  const limit = more.key === filterKey ? more.limit : DISCOVER_BROWSE_PAGE;
  const discover = useQuery(discoverQuery());
  const browse = useQuery(discoverBrowseQuery(filter, limit));
  const refresh = useRefreshDiscover();
  const toast = useToast();
  useEffect(() => {
    document.title = "Discover · ZETA";
  }, []);
  const state = discover.data;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <ScreenHeader
          title="Discover"
          actions={
            state?.lookups && state.rated >= state.ratedNeeded ? (
              <Button size="sm" icon="refresh" disabled={state.refreshing || refresh.isPending} onClick={() => refresh.mutate(undefined, { onError: (err) => toast({ text: err.message }) })}>
                {state.refreshing ? "Refreshing…" : "Refresh"}
              </Button>
            ) : undefined
          }
        />
        <p className="text-small text-muted">
          Picks from your own library, worked out on your server.
          {state?.refreshedAt && !state.refreshing && ` ${updatedLabel(state.refreshedAt)}.`}
        </p>
      </div>
      <DiscoverFilters
        filter={filter}
        browse={browse.data ?? null}
        onChange={(next) => void navigate({ to: "/discover", search: { released: next.released, genre: next.genre } })}
      />
      {!filtered && <RandomPickSection />}
      {discover.isPending ? (
        <p className="text-muted">Loading…</p>
      ) : discover.isError ? (
        <EmptyState icon="warn" title="Couldn't load Discover">{discover.error.message}</EmptyState>
      ) : filtered && browse.isError ? (
        <EmptyState icon="warn" title="Couldn't filter Discover">{browse.error.message}</EmptyState>
      ) : (
        <Discover
          state={discover.data}
          results={filtered ? (browse.data ?? null) : null}
          filtered={filtered}
          loadingResults={browse.isFetching}
          onShowMore={() => setMore({ key: filterKey, limit: Math.min(DISCOVER_BROWSE_MAX, limit + DISCOVER_BROWSE_PAGE) })}
          onFilter={(next) => void navigate({ to: "/discover", search: { released: next.released, genre: next.genre } })}
          filter={filter}
        />
      )}
    </div>
  );
}

interface DiscoverProps {
  state: DiscoverState;
  filter: DiscoverSearch;
  filtered: boolean;
  /** Filtered results. Null while the first answer loads. */
  results: DiscoverBrowse | null;
  loadingResults: boolean;
  onShowMore: () => void;
  onFilter: (next: DiscoverSearch) => void;
}

function Discover({ state, filter, filtered, results, loadingResults, onShowMore, onFilter }: DiscoverProps) {
  const navigate = useNavigate();
  const actions = useAppActions();
  const toast = useToast();
  const qc = useQueryClient();
  const hide = useHidePick();
  const unhide = useUnhidePick();
  const queue = useAddToUpNext();
  const unqueue = useRemoveFromUpNext();
  const [hiding, setHiding] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });
  const [viewing, setViewing] = useState<{ pick: DiscoverPick | null; open: boolean }>({ pick: null, open: false });

  const { add, busy, setPickBusy } = useAddPicks((key) => setViewing((v) => (v.pick?.key === key ? { ...v, open: false } : v)));

  const byKey = new Map<string, DiscoverPick>(
    [...state.rows.flatMap((r) => r.picks), ...(results ? [...results.picks, ...results.backlog] : [])].map((p) => [p.key, p]),
  );
  const openEntry = (entryId: number) => navigate({ to: "/library/$entryId", params: { entryId: String(entryId) } });

  // Not mutate() callbacks here: those only run for the latest call, and several can run at once.
  const queueUp = async (pick: DiscoverPick) => {
    const entryId = pick.entryId;
    if (entryId == null) return;
    setPickBusy(pick.key, true);
    try {
      await queue.mutateAsync({ entryId });
      void qc.invalidateQueries({ queryKey: keys.discover });
      toast({
        text: `Added ${pick.title} to Up next`,
        action: {
          label: "Undo",
          onClick: () => unqueue.mutate(entryId, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discover }) }),
        },
      });
    } catch (err) {
      toast({ text: errorMessage(err) });
    } finally {
      setPickBusy(pick.key, false);
    }
  };

  const doHide = async (pick: DiscoverPick, choice: Omit<HidePick, "key">) => {
    try {
      await hide.mutateAsync({ key: pick.key, ...choice });
      if (choice.reason === "played" && pick.entryId != null) {
        const entryId = pick.entryId;
        // Logging it (marked finished) sets it completed with a date.
        toast({ text: `Hid ${pick.title}`, action: { label: "Log it", onClick: () => actions.logSession({ entryId }) } });
      } else if (choice.reason === "played") {
        toast({ text: `Hid ${pick.title}`, action: { label: "Add as completed", onClick: () => void add(pick, "completed") } });
      } else {
        toast({ text: `Hid ${pick.title}`, action: { label: "Undo", onClick: () => unhide.mutate(pick.key) } });
      }
    } catch (err) {
      toast({ text: errorMessage(err) });
    }
  };

  const open = (pick: DiscoverPick) => {
    if (pick.entryId != null) void openEntry(pick.entryId);
    else setViewing({ pick, open: true });
  };

  const suggestRows = state.rows.filter((r) => r.id !== "backlog");
  const needsRatings = state.lookups && state.rated < state.ratedNeeded;

  return (
    <div className="flex flex-col gap-8">
      {!state.lookups && (
        <Banner title="New picks need game lookups" action={{ label: "Settings", onClick: () => void navigate({ to: "/settings" }) }}>
          Turn on game lookups with your IGDB key to get picks of new games. Your backlog picks work without it.
        </Banner>
      )}
      {needsRatings && (
        <Banner
          title={`Rate ${state.ratedNeeded - state.rated} more game${state.ratedNeeded - state.rated === 1 ? "" : "s"} to unlock new picks`}
          action={{ label: "Library", onClick: () => void navigate({ to: "/library" }) }}
        >
          Discover learns your taste from your ratings ({state.rated} of {state.ratedNeeded} rated).
        </Banner>
      )}
      {state.error && (
        <Banner tone="warn" title="Couldn't refresh picks">
          {state.error}
        </Banner>
      )}

      {filtered && (
        <Results
          results={results}
          filter={filter}
          loading={loadingResults}
          busy={busy}
          onAdd={(p) => void add(p)}
          onQueue={(p) => void queueUp(p)}
          onOpen={open}
          onHide={(pick) => setHiding({ pick, open: true })}
          onShowMore={onShowMore}
          onFilter={onFilter}
        />
      )}

      {!filtered && state.rows.map((row) => (
        <PickRow
          key={row.id}
          title={row.title}
          hint={rowHints[row.id]}
          picks={row.picks.map(toSummary)}
          busyIds={busy}
          actionLabel={row.id === "backlog" ? "Up next" : "Add"}
          actionIcon={row.id === "backlog" ? "queue" : "plus"}
          onAction={(p) => {
            const pick = byKey.get(p.id);
            if (pick) row.id === "backlog" ? void queueUp(pick) : void add(pick);
          }}
          onOpen={(p) => {
            const pick = byKey.get(p.id);
            if (pick) open(pick);
          }}
          onHide={(p) => setHiding({ pick: byKey.get(p.id) ?? null, open: true })}
        />
      ))}

      {!filtered && state.refreshing && suggestRows.length === 0 && (
        <p role="status" className="rounded-xl bg-surface p-4 text-muted">Finding picks for you…</p>
      )}
      {!filtered && state.rows.length === 0 && !state.refreshing && (
        <EmptyState icon="discover" title="Nothing to discover yet">
          <p>Picks show here once your backlog has games, or once you've rated a few games.</p>
        </EmptyState>
      )}

      <HidePickSheet
        pick={hiding.pick}
        open={hiding.open}
        onOpenChange={(open) => setHiding((h) => ({ ...h, open }))}
        onHide={(choice) => {
          if (hiding.pick) void doHide(hiding.pick, choice);
        }}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={(open) => setViewing((v) => ({ ...v, open }))}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => void add(p)}
        onHide={(p) => setHiding({ pick: p, open: true })}
      />
    </div>
  );
}

/** A pick as a card shows it. Games not out yet go on the wishlist. */
function toSummary(p: DiscoverPick): PickSummary {
  return {
    id: p.key,
    title: p.title,
    coverUrl: p.coverUrl,
    artSeed: igdbArtSeed(p.igdbId),
    why: p.why,
    releaseYear: p.releaseYear,
    comingSoon: p.comingSoon,
    ...(p.comingSoon && p.entryId == null ? { actionLabel: "Wishlist", actionIcon: "star" as const } : {}),
  };
}

interface ResultsProps {
  results: DiscoverBrowse | null;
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

/** Filtered Discover: the best match big, my matching backlog, then every other match as a grid. */
function Results({ results, filter, loading, busy, onAdd, onQueue, onOpen, onHide, onShowMore, onFilter }: ResultsProps) {
  if (!results) return <p className="text-muted" role="status">Finding picks…</p>;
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
      <EmptyState icon="discover" title="No picks match">
        <p>
          Nothing {phrase ? `for ${phrase.toLowerCase()}` : "here"} yet.
          {!results.lookups || results.rated < results.ratedNeeded ? " New picks need game lookups and a few ratings." : " Try a wider time or another genre."}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {filter.genre && <Button size="sm" onClick={() => onFilter({ released: filter.released })}>Any genre</Button>}
          {filter.released && <Button size="sm" onClick={() => onFilter({ genre: filter.genre })}>Any time</Button>}
        </div>
      </EmptyState>
    );
  }

  return (
    <div className={loading ? "flex flex-col gap-8 opacity-70 transition-opacity" : "flex flex-col gap-8 transition-opacity"} aria-busy={loading}>
      <p className="text-small text-muted" role="status">
        <strong className="text-fg">
          {count} pick{count === 1 ? "" : "s"}
        </strong>
        {phrase && ` · ${phrase}`} · best fit first
      </p>
      {best && (
        <FeaturedPick
          title={best.title}
          coverUrl={best.coverUrl}
          artSeed={igdbArtSeed(best.igdbId)}
          heroUrl={best.heroUrl}
          meta={[best.releaseYear ?? (best.comingSoon ? "Coming soon" : null), ...best.genres.slice(0, 3).map(genreLabel)].filter(Boolean).join(" · ")}
          why={best.why}
          summary={best.summary}
          actionLabel={best.comingSoon ? "Add to wishlist" : "Add to backlog"}
          actionIcon={best.comingSoon ? "star" : "plus"}
          busy={busy.has(best.key)}
          onAction={() => onAdd(best)}
          onOpen={() => onOpen(best)}
          onHide={() => onHide(best)}
        />
      )}
      {results.backlog.length > 0 && (
        <section aria-label="Already in your backlog" className="flex flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <SectionHeader title="Already in your backlog" />
            <p className="text-small text-muted">You own these. Queue one up.</p>
          </div>
          <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
            {results.backlog.map((p) => (
              <li key={p.key}>
                <PickTile
                  pick={toSummary(p)}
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
      {rest.length > 0 && (
        <PickGrid
          title={best ? "More matches" : "Matches"}
          picks={rest.map(toSummary)}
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
    </div>
  );
}
