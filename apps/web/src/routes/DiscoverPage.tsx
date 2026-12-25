import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  DISCOVER_BROWSE_MAX,
  DISCOVER_BROWSE_PAGE,
  type DiscoverBrowse,
  type DiscoverPick,
  type DiscoverRow,
  type DiscoverState,
  errorMessage,
  type HidePick,
} from "@zeta/shared";
import { Banner, IconButton, PickRow, ScreenHeader, useToast } from "@zeta/ui";
import { useState } from "react";
import { DiscoverFilters } from "../components/DiscoverFilters.tsx";
import { DiscoverResults } from "../components/DiscoverResults.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { HidePickSheet } from "../components/HidePickSheet.tsx";
import { LoadFailed, QueryView } from "../components/QueryView.tsx";
import { PickSheet } from "../components/PickSheet.tsx";
import { RandomPickSection } from "../components/RandomPickSection.tsx";
import { WeekendSection } from "../components/WeekendSection.tsx";
import { useAppActions } from "../lib/actions.tsx";
import { keys } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { useOpenGame } from "../lib/nav.ts";
import { pickSummary, usePickSheet } from "../lib/picks.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { discoverBrowseQuery, discoverQuery, useAddPicks, useHidePick, useRefreshDiscover, useUnhidePick } from "../lib/discover.ts";
import type { DiscoverSearch } from "../lib/discoverFilter.ts";
import { useAddToUpNext, useRemoveFromUpNext } from "../lib/upNext.ts";

const rowHints: Partial<Record<DiscoverRow["id"], string>> = {
  backlog: "Games you already own. A new mix every day.",
};

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function updatedLabel(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return "Updated just now";
  if (min < 60) return `Updated ${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `Updated ${h} h ago`;
  const d = Math.round(h / 24);
  return `Updated ${plural(d, "day")} ago`;
}

/** Discover: what to play from my library, then games I don't have, worked out on my server. Filters by release date and genre live in the URL. */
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
  // The tabs keep every genre in the same order whatever the filters, so they never move under a thumb.
  const everything = useQuery(discoverBrowseQuery({}, DISCOVER_BROWSE_PAGE));
  const refresh = useRefreshDiscover();
  const toast = useToast();
  usePageTitle("Discover");
  const setFilter = ({ released, genre }: DiscoverSearch) => void navigate({ to: "/discover", search: { released, genre } });
  const state = discover.data;
  // Only when there is nothing to show: a failed reload keeps the picks on screen.
  const noResults = filtered && browse.isLoadingError;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <ScreenHeader
          title="Discover"
          actions={
            state?.lookups && state.rated >= state.ratedNeeded ? (
              <IconButton
                icon="refresh"
                label={state.refreshing ? "Refreshing…" : "Refresh"}
                spinning={state.refreshing}
                disabled={state.refreshing || refresh.isPending}
                onClick={() => refresh.mutate(undefined, { onError: (err) => toast({ text: err.message }) })}
              />
            ) : undefined
          }
        />
        <p className="text-small text-muted">
          What to play next, worked out on your server.
          {state?.refreshing ? " Refreshing…" : state?.refreshedAt && ` ${updatedLabel(state.refreshedAt)}.`}
        </p>
      </div>
      <DiscoverFilters
        filter={filter}
        browse={browse.data ?? null}
        genres={(everything.data ?? browse.data)?.genres.map((g) => g.value) ?? []}
        onChange={setFilter}
      />
      {noResults ? (
        <LoadFailed
          title="Couldn't filter Discover"
          error={browse.error}
          onRetry={() => {
            void browse.refetch();
            if (!everything.data) void everything.refetch();
          }}
        />
      ) : (
        <QueryView query={discover} failed="Couldn't load Discover">
          {(data) => (
            <Discover
              state={data}
              results={filtered ? (browse.data ?? null) : null}
              filtered={filtered}
              // Not isFetching: that is also true for each poll while picks are worked out.
              loadingResults={browse.isPlaceholderData}
              onShowMore={() => setMore({ key: filterKey, limit: Math.min(DISCOVER_BROWSE_MAX, limit + DISCOVER_BROWSE_PAGE) })}
              onFilter={setFilter}
              filter={filter}
            />
          )}
        </QueryView>
      )}
      {/* These two work without Discover's picks, so a failed load doesn't take them away. */}
      {!filtered && !state && discover.isFetched && (
        <>
          <RandomPickSection />
          <WeekendSection />
        </>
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
  const openGame = useOpenGame();
  const actions = useAppActions();
  const toast = useToast();
  const qc = useQueryClient();
  const hide = useHidePick();
  const unhide = useUnhidePick();
  const queue = useAddToUpNext();
  const unqueue = useRemoveFromUpNext();
  const hiding = usePickSheet();
  const viewing = usePickSheet();
  const { add, busy, setPickBusy } = useAddPicks(viewing.closeFor);
  // An Undo that fails says so too.
  const onError = (err: Error) => toast({ text: err.message });

  const byKey = new Map<string, DiscoverPick>(
    [...state.rows.flatMap((r) => r.picks), ...(results ? [...results.picks, ...results.backlog] : [])].map((p) => [p.key, p]),
  );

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
          onClick: () => unqueue.mutate(entryId, { onSuccess: () => void qc.invalidateQueries({ queryKey: keys.discover }), onError }),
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
        toast({ text: `Hid ${pick.title}`, action: { label: "Undo", onClick: () => unhide.mutate(pick.key, { onError }) } });
      }
    } catch (err) {
      toast({ text: errorMessage(err) });
    }
  };

  const open = (pick: DiscoverPick) => {
    if (pick.entryId != null) openGame(pick.entryId);
    else viewing.show(pick);
  };

  const needsRatings = state.lookups && state.rated < state.ratedNeeded;
  const hasNotices = !state.lookups || needsRatings || state.error != null;
  const hasNewPicks = state.rows.some((r) => r.id !== "backlog");

  /** Why there are no new picks, or no newer ones. Sits where those picks start. */
  const notices = (
    <>
      {!state.lookups && (
        <Banner title="New picks need game lookups" action={{ label: "Settings", onClick: () => void navigate({ to: "/settings" }) }}>
          Turn on game lookups with your IGDB key to get picks of new games. Your backlog picks work without it.
        </Banner>
      )}
      {needsRatings && (
        <Banner
          title={`Rate ${plural(state.ratedNeeded - state.rated, "more game")} to unlock new picks`}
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
    </>
  );

  /** These rows, in this order, leaving out the ones with no picks. */
  const rowsOf = (...ids: DiscoverRow["id"][]) =>
    ids
      .flatMap((id) => state.rows.filter((r) => r.id === id))
      .map((row) => (
        <PickRow
          key={row.id}
          title={row.title}
          hint={rowHints[row.id]}
          picks={row.picks.map(pickSummary)}
          busyIds={busy}
          actionLabel={row.id === "backlog" ? "Up next" : "Add"}
          actionIcon={row.id === "backlog" ? "queue" : "plus"}
          onAction={(p) => {
            const pick = byKey.get(p.id);
            if (!pick) return;
            if (row.id === "backlog") void queueUp(pick);
            else void add(pick);
          }}
          onOpen={(p) => {
            const pick = byKey.get(p.id);
            if (pick) open(pick);
          }}
          onHide={(p) => {
            const pick = byKey.get(p.id);
            if (pick) hiding.show(pick);
          }}
        />
      ));

  return (
    <div className="flex flex-col gap-8">
      {filtered && notices}

      {filtered && (
        <DiscoverResults
          results={results}
          filter={filter}
          loading={loadingResults}
          busy={busy}
          onAdd={(p) => void add(p)}
          onQueue={(p) => void queueUp(p)}
          onOpen={open}
          onHide={hiding.show}
          onShowMore={onShowMore}
          onFilter={onFilter}
        />
      )}

      {!filtered && (
        <>
          {rowsOf("backlog")}
          <RandomPickSection />
          <WeekendSection />
          {/* Everything above is in my library; nothing below is. */}
          {(hasNewPicks || hasNotices || state.refreshing) && (
            <section aria-labelledby="new-games" className="flex flex-col gap-8 border-t border-line pt-8">
              <div className="flex flex-col gap-1">
                <h2 id="new-games" className="font-display text-heading font-extrabold">
                  Beyond your library
                </h2>
                <p className="text-small text-muted">Games you don't have yet, but might like.</p>
              </div>
              {notices}
              {state.refreshing && !hasNewPicks && (
                <p role="status" className="rounded-xl bg-surface p-4 text-muted">
                  Finding picks for you…
                </p>
              )}
              {rowsOf("forYou", "loved", "series")}
            </section>
          )}
        </>
      )}
      {!filtered && state.rows.length === 0 && !state.refreshing && (
        <EmptyState icon="discover" title="Nothing to discover yet">
          <p>Picks show here once your backlog has games, or once you've rated a few games.</p>
        </EmptyState>
      )}

      <HidePickSheet
        pick={hiding.pick}
        open={hiding.open}
        onOpenChange={hiding.onOpenChange}
        onHide={(choice) => {
          if (hiding.pick) void doHide(hiding.pick, choice);
        }}
      />
      <PickSheet
        pick={viewing.pick}
        open={viewing.open}
        onOpenChange={viewing.onOpenChange}
        adding={viewing.pick ? busy.has(viewing.pick.key) : false}
        onAdd={(p) => void add(p)}
        onHide={hiding.show}
      />
    </div>
  );
}
