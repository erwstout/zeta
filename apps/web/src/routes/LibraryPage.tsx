import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { gameStatuses, type LibraryEntry, libraryViews, z } from "@zeta/shared";
import {
  Banner, BulkBar, Button, LibraryGrid, LibraryToolbar, type StatusFilter, useToast,
} from "@zeta/ui";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { libraryQuery, settingsQuery } from "../lib/api.ts";
import { toSummary, useBulkPatch, useCachedEntries, useCompletedToast } from "../lib/games.ts";
import { enumParam, textParam } from "../lib/search.ts";

const sortKeys = ["added", "updated", "title", "year", "rating", "played"] as const;
export type LibrarySort = (typeof sortKeys)[number];

export const sorts: Record<LibrarySort, string> = {
  added: "Recently added",
  updated: "Recently updated",
  title: "Title",
  year: "Release year",
  rating: "Rating",
  played: "Most played",
};

/** Library filters live in the URL, so Back from a game keeps them. */
const librarySearchSchema = z.object({
  status: enumParam(gameStatuses),
  q: textParam(100),
  sort: enumParam(sortKeys),
  platform: textParam(100),
  view: enumParam(libraryViews),
});
export type LibrarySearch = z.infer<typeof librarySearchSchema>;

export const validateLibrarySearch = (search: Record<string, unknown>): LibrarySearch => librarySearchSchema.parse(search);

const ALL_PLATFORMS = "__all";

const compare: Record<LibrarySort, (a: LibraryEntry, b: LibraryEntry) => number> = {
  added: (a, b) => b.id - a.id,
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  title: (a, b) => a.game.title.localeCompare(b.game.title, undefined, { sensitivity: "base", numeric: true }),
  year: (a, b) => (b.game.releaseYear ?? -1) - (a.game.releaseYear ?? -1),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  played: (a, b) => b.minutesPlayed - a.minutesPlayed,
};

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** Filters and sorts the whole library in the browser: a single user's library is small. */
export function filterLibrary(entries: LibraryEntry[], { status, q, sort = "added", platform }: LibrarySearch) {
  const needle = q ? fold(q.trim()) : "";
  return entries
    .filter((e) => (!status || e.status === status) && (!platform || e.platforms.includes(platform)) && (!needle || fold(e.game.title).includes(needle)))
    .sort((a, b) => compare[sort](a, b) || b.id - a.id);
}

export function LibraryPage({ search }: { search: LibrarySearch }) {
  const library = useQuery(libraryQuery());
  // The default view comes from Settings; the URL only records a change from it.
  const defaultView = useQuery(settingsQuery()).data?.libraryView ?? "grid";
  const view = search.view ?? defaultView;
  const navigate = useNavigate({ from: "/library" });
  const toast = useToast();
  const bulk = useBulkPatch();
  const completedToast = useCompletedToast();
  const cachedEntries = useCachedEntries();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [statusOpen, setStatusOpen] = useState(false);
  // Typing updates the box right away; the URL follows without piling up history.
  const [query, setQuery] = useState(search.q ?? "");
  useEffect(() => setQuery(search.q ?? ""), [search.q]);

  useEffect(() => {
    document.title = "Library · ZETA";
  }, []);

  const set = (patch: Partial<LibrarySearch>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  const entries = library.data ?? [];
  const shown = useMemo(() => filterLibrary(entries, { ...search, q: query }), [entries, search, query]);
  const counts = useMemo(() => {
    const out: Partial<Record<StatusFilter, number>> = { all: entries.length };
    for (const e of entries) out[e.status] = (out[e.status] ?? 0) + 1;
    return out;
  }, [entries]);
  // Selection follows the filters: a game that's filtered out is never changed.
  const visible = useMemo(() => new Set(shown.map((e) => String(e.id))), [shown]);
  const chosen = useMemo(() => [...selected].filter((id) => visible.has(id)), [selected, visible]);
  const platforms = useMemo(() => [...new Set(entries.flatMap((e) => e.platforms))].sort(), [entries]);

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  if (library.isError) {
    return (
      <Banner tone="warn" title="Couldn't load your library" action={{ label: "Retry", onClick: () => void library.refetch() }}>
        {library.error.message}
      </Banner>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <LibraryToolbar
        query={query}
        onQueryChange={(q) => {
          setQuery(q);
          set({ q: q || undefined });
        }}
        status={search.status ?? "all"}
        onStatusChange={(s) => set({ status: s === "all" ? undefined : s })}
        counts={counts}
        sort={search.sort ?? "added"}
        sortOptions={sortKeys.map((value) => ({ value, label: sorts[value] }))}
        onSortChange={(s) => set({ sort: s === "added" ? undefined : s })}
        platform={search.platform ?? ALL_PLATFORMS}
        platformOptions={platforms.length > 1 ? [{ value: ALL_PLATFORMS, label: "All platforms" }, ...platforms.map((p) => ({ value: p, label: p }))] : undefined}
        onPlatformChange={(p) => set({ platform: p === ALL_PLATFORMS ? undefined : p })}
        view={view}
        onViewChange={(v) => set({ view: v === defaultView ? undefined : v })}
        onSelectMode={entries.length ? () => (selecting ? stopSelecting() : setSelecting(true)) : undefined}
      />

      {library.isPending ? (
        <p className="text-muted">Loading…</p>
      ) : entries.length === 0 ? (
        <EmptyState icon="library" title="Your library is empty">
          Every game you add lands here. Use the Add button to search for one or add it by hand.
        </EmptyState>
      ) : (
        <LibraryGrid
          games={shown.map(toSummary)}
          view={view}
          selecting={selecting}
          selectedIds={selected}
          onToggleSelect={(g) =>
            setSelected((prev) => {
              const next = new Set(prev);
              if (!next.delete(g.id)) next.add(g.id);
              return next;
            })
          }
          onOpen={(g) => void navigate({ to: "/library/$entryId", params: { entryId: g.id } })}
          emptyText="No games match these filters."
          className={selecting ? "pb-24" : undefined}
        />
      )}

      {entries.length > 0 && (search.status || search.platform || query) && (
        <Button
          size="sm"
          className="self-center"
          onClick={() => {
            setQuery("");
            set({ status: undefined, platform: undefined, q: undefined });
          }}
        >
          Clear filters
        </Button>
      )}

      {selecting && (
        <BulkBar count={chosen.length} onChangeStatus={() => setStatusOpen(true)} onCancel={stopSelecting} />
      )}
      <StatusSheet
        open={statusOpen}
        onOpenChange={setStatusOpen}
        title={`Status for ${chosen.length} ${chosen.length === 1 ? "game" : "games"}`}
        onPick={(status) => {
          const ids = chosen.map(Number);
          const changing = entries.filter((e) => ids.includes(e.id) && e.status !== status).map((e) => e.id);
          bulk.mutate(
            { ids, status },
            {
              onSuccess: ({ updated }) => {
                const games = `${updated} ${updated === 1 ? "game" : "games"}`;
                if (!updated) toast({ text: "No changes" });
                else if (status === "completed") completedToast(`Marked ${games} completed`, cachedEntries(changing));
                else toast({ text: `Updated ${games}` });
                stopSelecting();
              },
              onError: (err) => toast({ text: `Couldn't update: ${err.message}` }),
            },
          );
        }}
      />
    </div>
  );
}
