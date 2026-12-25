import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { gameStatuses, type LibraryEntry, libraryViews, z } from "@zeta/shared";
import { BulkBar, Button, LibraryGrid, LibraryToolbar, type StatusFilter, useToast } from "@zeta/ui";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ConfirmSheet } from "../components/ConfirmSheet.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { Loading, LoadFailed } from "../components/QueryView.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { libraryQuery, settingsQuery } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { useOpenGame } from "../lib/nav.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { byTitle, toSummary, useBulkDelete, useBulkStatus } from "../lib/games.ts";
import { enumParam, textParam } from "../lib/search.ts";
import { fold } from "../lib/text.ts";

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

const NONE: LibraryEntry[] = [];
const ALL_PLATFORMS = "__all";

const compare: Record<LibrarySort, (a: LibraryEntry, b: LibraryEntry) => number> = {
  added: (a, b) => b.id - a.id,
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  title: byTitle,
  year: (a, b) => (b.game.releaseYear ?? -1) - (a.game.releaseYear ?? -1),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  played: (a, b) => b.minutesPlayed - a.minutesPlayed,
};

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
  const settings = useQuery(settingsQuery());
  const defaultView = settings.data?.libraryView ?? "grid";
  const view = search.view ?? defaultView;
  const navigate = useNavigate({ from: "/library" });
  const open = useOpenGame();
  const toast = useToast();
  const bulk = useBulkStatus();
  const del = useBulkDelete();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [statusOpen, setStatusOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Fixed when the question opens, so it still names them while it closes after they're gone.
  const [toDelete, setToDelete] = useState<LibraryEntry[]>(NONE);
  // Typing updates the box right away; the URL follows without piling up history.
  const [query, setQuery] = useState(search.q ?? "");
  useEffect(() => setQuery(search.q ?? ""), [search.q]);

  usePageTitle("Library");

  const set = (patch: Partial<LibrarySearch>) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  const entries = library.data ?? NONE;
  // With many games the covers follow a moment behind, so typing stays quick.
  const q = useDeferredValue(query);
  const shown = useMemo(() => filterLibrary(entries, { ...search, q }), [entries, search, q]);
  // One object per game while the library stays the same: a cover that didn't change isn't drawn again.
  const summaries = useMemo(() => new Map(entries.map((e) => [e.id, toSummary(e)])), [entries]);
  const games = useMemo(() => shown.flatMap((e) => summaries.get(e.id) ?? []), [shown, summaries]);
  const counts = useMemo(() => {
    const out: Partial<Record<StatusFilter, number>> = { all: entries.length };
    for (const e of entries) out[e.status] = (out[e.status] ?? 0) + 1;
    return out;
  }, [entries]);
  // Selection follows the filters: a game that's filtered out is never changed.
  const visible = useMemo(() => new Set(shown.map((e) => String(e.id))), [shown]);
  const chosen = useMemo(() => [...selected].filter((id) => visible.has(id)), [selected, visible]);
  // The one in the URL too: a filter that is on always shows.
  const platforms = useMemo(
    () => [...new Set([...entries.flatMap((e) => e.platforms), ...(search.platform ? [search.platform] : [])])].sort(),
    [entries, search.platform],
  );

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };

  const askDelete = () => {
    // An error from an earlier try isn't about this one.
    if (del.isError) del.reset();
    setToDelete(shown.filter((e) => selected.has(String(e.id))));
    setDeleteOpen(true);
  };
  const oneToDelete = toDelete.length === 1 ? toDelete[0] : undefined;

  const onOpen = useCallback((g: { id: string }) => open(g.id), [open]);
  const onToggleSelect = useCallback(
    (g: { id: string }) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (!next.delete(g.id)) next.add(g.id);
        return next;
      }),
    [],
  );

  // Only when there is nothing to show: a failed reload keeps the games on screen.
  if (library.isLoadingError) {
    return <LoadFailed title="Couldn't load your library" error={library.error} onRetry={() => void library.refetch()} />;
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
        platformOptions={
          platforms.length > 1 || search.platform
            ? [{ value: ALL_PLATFORMS, label: "All platforms" }, ...platforms.map((p) => ({ value: p, label: p }))]
            : undefined
        }
        onPlatformChange={(p) => set({ platform: p === ALL_PLATFORMS ? undefined : p })}
        view={view}
        onViewChange={(v) => set({ view: v === defaultView ? undefined : v })}
        selecting={selecting}
        onSelectMode={entries.length ? () => (selecting ? stopSelecting() : setSelecting(true)) : undefined}
      />

      {/* Not before the settings: the default view is there, and the wrong one would flash by. */}
      {library.isPending || (!search.view && settings.isPending) ? (
        <Loading />
      ) : entries.length === 0 ? (
        <EmptyState icon="library" title="Your library is empty">
          Every game you add lands here. Use the Add button to search for one or add it by hand.
        </EmptyState>
      ) : (
        <LibraryGrid
          games={games}
          view={view}
          selecting={selecting}
          selectedIds={selected}
          onToggleSelect={onToggleSelect}
          onOpen={onOpen}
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

      {selecting && <BulkBar count={chosen.length} onChangeStatus={() => setStatusOpen(true)} onDelete={askDelete} onCancel={stopSelecting} />}
      <StatusSheet
        open={statusOpen}
        onOpenChange={setStatusOpen}
        title={`Status for ${plural(chosen.length, "game")}`}
        onPick={(status) =>
          bulk.mutate(
            { ids: chosen.map(Number), status },
            {
              onSuccess: ({ updated }) => {
                toast({ text: updated ? `Updated ${plural(updated, "game")}` : "No changes" });
                stopSelecting();
              },
              onError: (err) => toast({ text: `Couldn't update: ${err.message}` }),
            },
          )
        }
      />
      <ConfirmSheet
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${oneToDelete ? oneToDelete.game.title : plural(toDelete.length, "game")}?`}
        description={
          oneToDelete
            ? "Removes it from your library with its notes and play log. This can't be undone."
            : "Removes them from your library with their notes and play logs. This can't be undone."
        }
        action="Delete"
        cancel={oneToDelete ? undefined : "Keep them"}
        onConfirm={() =>
          del.mutate(
            toDelete.map((e) => e.id),
            {
              onSuccess: () => {
                toast({ text: `Deleted ${oneToDelete ? oneToDelete.game.title : plural(toDelete.length, "game")}` });
                setDeleteOpen(false);
                stopSelecting();
              },
            },
          )
        }
        pending={del.isPending}
        error={del.error}
      />
    </div>
  );
}
