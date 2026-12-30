import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  type GameStatus,
  IMPORT_KEEP_DAYS,
  type ImportChange,
  type ImportItem,
  type ImportJob,
  type ImportResult,
  isNewGamesReview,
  type MatchState,
} from "@zeta/shared";
import { Art, Banner, BulkBar, Button, Checkbox, ProgressBar, SectionHeader, Select, statusOptions, useToast } from "@zeta/ui";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmSheet } from "../components/ConfirmSheet.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { ErrorBanner } from "../components/ErrorBanner.tsx";
import { Loading, LoadFailed } from "../components/QueryView.tsx";
import { StatusSheet } from "../components/StatusSheet.tsx";
import { api, importBusy, importJobQuery, importStatusQuery, isNotFound, keys, lookupsQuery, read, writeAnswer } from "../lib/api.ts";
import { plural } from "../lib/format.ts";
import { pathId } from "../lib/nav.ts";
import { useLookupsAvailable } from "../lib/lookups.ts";
import { useLateError } from "../lib/useLateError.ts";
import { usePageTitle } from "../lib/usePageTitle.ts";
import { useSelection } from "../lib/useSelection.ts";
import { igdbArtSeed } from "../lib/games.ts";
import { chosenCandidate, parseTargetValue, plan, rowDetails, shownReason, sourceLabels, targetOptions, targetValue } from "../lib/imports.ts";
import { Rows, Section } from "../components/Section.tsx";

interface Group {
  state: MatchState;
  title: string;
  hint: string;
  /** Instead of `hint`, while lookups are off. */
  offHint?: string;
}

const groups: Group[] = [
  { state: "review", title: "Needs a look", hint: "Not sure about these. Pick the right game, or skip." },
  {
    state: "notFound",
    title: "Not found",
    hint: "No match on IGDB. They'll be added by hand with the imported title.",
    offHint: "They'll be added by hand with the imported title.",
  },
  {
    state: "auto",
    title: "Matched",
    hint: "Same game in your library (merged) or one clear IGDB match (added).",
    offHint: "Same game in your library (merged), or one clear match.",
  },
];

function ImportNotFound() {
  usePageTitle("Import not found");
  return (
    <EmptyState icon="import" title="Import not found">
      <Link to="/import" className="text-accent">
        Back to imports
      </Link>
    </EmptyState>
  );
}

/** The /import/$jobId route: a fresh page per import. */
export function ImportJobRoute() {
  const id = pathId(useParams({ from: "/import/$jobId" }).jobId);
  return id === null ? <ImportNotFound /> : <ImportJobPage key={id} id={id} />;
}

/** One import: progress while it matches, the review screen, then what happened. */
export function ImportJobPage({ id }: { id: number }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Small status polled while busy; the full job (all items) only once it settles.
  const summary = useQuery(importStatusQuery(id));
  const status = summary.data?.status;
  const settled = !!status && !importBusy(status);
  const job = useQuery({ ...importJobQuery(id), enabled: settled });
  // The review depends on it, so it waits for the answer.
  const reviewing = status === "review";
  const lookups = useQuery({ ...lookupsQuery(), enabled: reviewing });
  usePageTitle("Import");
  // A step finished while this page watched: reload the items and the list (ImportWatcher reloads the library from that).
  // Not on opening the page: everything was just loaded, and past imports changed nothing.
  const seen = useRef(status);
  useEffect(() => {
    const before = seen.current;
    seen.current = status;
    if (!status || !before || before === status || importBusy(status)) return;
    void qc.invalidateQueries({ queryKey: keys.importJob(id), exact: true });
    void qc.invalidateQueries({ queryKey: keys.imports, exact: true });
  }, [status, id, qc]);

  const apply = useMutation({
    mutationFn: () => read(api.imports[":id"].apply.$post({ param: { id: String(id) } })),
    onSuccess: async (s) => {
      await writeAnswer(qc, importStatusQuery(id), s);
      void qc.invalidateQueries({ queryKey: keys.imports, exact: true });
    },
    onError: useLateError("Couldn't start the import"),
  });
  const discard = useMutation({
    mutationFn: () => read(api.imports[":id"].$delete({ param: { id: String(id) } })),
    // Only the list: asking for this import again would get "not found" while its page is still up.
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.imports, exact: true }),
    onError: useLateError("Couldn't remove the import"),
  });
  const [discarding, setDiscarding] = useState(false);
  const doDiscard = () => discard.mutate(undefined, { onSuccess: () => void navigate({ to: "/import" }) });

  if (isNotFound(summary.error) || isNotFound(job.error)) return <ImportNotFound />;
  // A poll that fails now and then keeps the progress on screen; the next one catches up.
  const failed = summary.isLoadingError ? summary : settled && job.isLoadingError ? job : reviewing && lookups.isLoadingError ? lookups : null;
  if (failed) return <LoadFailed title="Couldn't load this import" error={failed.error} onRetry={() => void failed.refetch()} />;
  if (!summary.data || (settled && !job.data) || (reviewing && !lookups.data)) return <Loading />;
  // Status from the poll; items from the full job once it has settled.
  const j = summary.data;
  const items = settled && job.data ? { ...job.data, ...j } : null;
  const title = `${sourceLabels[j.source]} import${j.label ? ` · ${j.label}` : ""}`;
  const pct = j.progress.total ? (j.progress.done / j.progress.total) * 100 : 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to="/import" className="text-small text-muted">
          ← Imports
        </Link>
        <h1 className="font-display text-display-l font-extrabold">{title}</h1>
      </div>

      {importBusy(j.status) && (
        <section className="flex flex-col gap-3 rounded-xl bg-surface p-4">
          <p className="font-semibold">
            {/* Only the step is announced: the count changes every second. */}
            <span role="status">{j.status === "applying" ? "Adding games" : "Matching games"}…</span> {j.progress.done} of {j.progress.total}
          </p>
          <ProgressBar value={pct} label="Import progress" />
          <p className="text-small text-muted">You can leave this page; it keeps going on the server.</p>
        </section>
      )}

      {j.status === "failed" && (
        <Banner tone="warn" title="This import stopped">
          {j.error}
        </Banner>
      )}

      {j.notice && j.status === "review" && <Banner title={j.source === "steam" ? "About your Steam library" : "How the file was read"}>{j.notice}</Banner>}
      {items && j.status === "review" && <Review job={items} applying={apply.isPending} onApply={() => apply.mutate()} />}
      {items && j.status === "done" && <Results job={items} />}
      <ErrorBanner error={apply.error} />

      {!importBusy(j.status) && (
        <div>
          {/* A review can hold many choices, so that one asks first. */}
          <Button size="sm" icon="trash" disabled={discard.isPending} onClick={() => (j.status === "review" ? setDiscarding(true) : doDiscard())}>
            {j.status === "review" ? "Discard import" : "Remove from list"}
          </Button>
          <p className="mt-2 text-small text-muted">
            {isNewGamesReview(j)
              ? "These games wait here until you import or discard them."
              : `Finished imports keep only titles and results, and every import is deleted after ${IMPORT_KEEP_DAYS} days.`}
          </p>
          {!discarding && <ErrorBanner error={discard.error} />}
          <ConfirmSheet
            open={discarding}
            onOpenChange={setDiscarding}
            title="Discard this import?"
            description="Nothing is added, and the choices you made here are lost."
            action="Discard"
            onConfirm={doDiscard}
            pending={discard.isPending}
            error={discard.error}
          />
        </div>
      )}
    </div>
  );
}

/** Apply changes to the cached job right away; the server's copy replaces them. */
const applyChanges = (items: ImportItem[], changes: ImportChange[]) => {
  const byIndex = new Map(changes.map((c) => [c.index, c]));
  return items.map((it) => {
    const c = byIndex.get(it.index);
    return c ? { ...it, ...(c.target && { target: c.target }), ...(c.status && { row: { ...it.row, status: c.status } }) } : it;
  });
};

/** Rows of a group shown at first, and added by "Show more": each has two pickers, so hundreds at once are slow on a phone. */
const PAGE = 50;

function Review({ job, applying, onApply }: { job: ImportJob; applying: boolean; onApply: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const selection = useSelection<number>();
  const { selecting, selected } = selection;
  const [statusOpen, setStatusOpen] = useState(false);
  /** Rows shown of each group. */
  const [shown, setShown] = useState<Partial<Record<MatchState, number>>>({});
  const onError = useLateError("Couldn't save your choices");
  const choose = useMutation({
    // One at a time, in the order I made them: the last one is pending until all are saved, and so is Import.
    scope: { id: `import-${job.id}` },
    mutationFn: (changes: ImportChange[]) => read(api.imports[":id"].$patch({ param: { id: String(job.id) }, json: { changes } })),
    onMutate: async (changes) => {
      qc.setQueryData<ImportJob>(keys.importJob(job.id), (j) => (j ? { ...j, items: applyChanges(j.items, changes) } : j));
      // A reload read before this would put the old choice back.
      await qc.cancelQueries({ queryKey: keys.importJob(job.id), exact: true });
    },
    // Only the changed items come back: put them in place.
    onSuccess: ({ items }) => {
      const changed = new Map(items.map((it) => [it.index, it]));
      qc.setQueryData<ImportJob>(keys.importJob(job.id), (j) => (j ? { ...j, items: j.items.map((it) => changed.get(it.index) ?? it) } : j));
    },
    onError: (err) => {
      onError(err);
      return qc.invalidateQueries({ queryKey: keys.importJob(job.id) });
    },
  });
  const p = plan(job.items);
  const lookups = useLookupsAvailable();
  // Matched before lookups went off: these can't be added now.
  const stuck = lookups ? [] : job.items.filter((it) => it.target.type === "igdb");
  const onChange = useCallback((change: ImportChange) => choose.mutate([change]), [choose.mutate]);
  const chosen = [...selected];
  // Only games that will be added take the new status: merged games keep
  // their own, skipped ones aren't imported.
  const picked = job.items.filter((it) => selected.has(it.index));
  const adding = picked.filter((it) => it.target.type === "igdb" || it.target.type === "manual").length;
  const merging = picked.filter((it) => it.target.type === "entry").length;

  const setStatus = async (status: GameStatus) => {
    try {
      // Not a mutate() callback: changing a row meanwhile would drop it.
      await choose.mutateAsync(chosen.map((index) => ({ index, status })));
    } catch {
      return; // Shown above the list.
    }
    toast({
      text: [`Set for ${plural(adding, "game")}.`, merging ? `${plural(merging, "merged game keeps its", "merged games keep their")} own status.` : ""]
        .filter(Boolean)
        .join(" "),
    });
    selection.stop();
  };

  return (
    <>
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <p>
          <strong>{p.add}</strong> to add, <strong>{p.merge}</strong> to merge into games you have, <strong>{p.skip}</strong> to skip. Merging keeps your
          status, notes, rating and play log.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon="check" disabled={applying || choose.isPending || stuck.length > 0 || p.add + p.merge === 0} onClick={onApply}>
            {applying ? "Starting…" : "Import"}
          </Button>
          {selecting ? (
            <Button onClick={() => selection.select(job.items.map((it) => it.index))}>Select all</Button>
          ) : (
            <Button icon="check" onClick={selection.start}>
              Select
            </Button>
          )}
        </div>
        {stuck.length > 0 && (
          <Banner
            title={`${plural(stuck.length, "game")} matched on IGDB can't be added`}
            action={{ label: "Add by hand", onClick: () => choose.mutate(stuck.map(({ index }) => ({ index, target: { type: "manual" } }))) }}
          >
            Game lookups are off or have no IGDB key. Turn them on in Settings, or add these with just the imported title.
          </Banner>
        )}
        <ErrorBanner error={choose.error} />
      </div>
      {groups.map((g) => {
        const items = job.items.filter((it) => it.state === g.state);
        if (!items.length) return null;
        return (
          <section key={g.state} className="flex flex-col gap-3">
            <SectionHeader
              title={`${g.title} (${items.length})`}
              action={selecting ? { label: "Select these", onClick: () => selection.select(items.map((it) => it.index)) } : undefined}
            />
            <p className="text-small text-muted">{(!lookups && g.offHint) || g.hint}</p>
            <Rows as="ul">
              {items.slice(0, shown[g.state] ?? PAGE).map((it) => (
                <ItemRow
                  key={it.index}
                  item={it}
                  lookups={lookups}
                  selecting={selecting}
                  selected={selected.has(it.index)}
                  onToggle={selection.toggle}
                  onChange={onChange}
                />
              ))}
            </Rows>
            {items.length > (shown[g.state] ?? PAGE) && (
              <Button className="self-center" onClick={() => setShown((n) => ({ ...n, [g.state]: (n[g.state] ?? PAGE) + PAGE }))}>
                Show more · {items.length - (shown[g.state] ?? PAGE)} left
              </Button>
            )}
          </section>
        );
      })}
      {selecting && <div className="h-20" aria-hidden />}
      {selecting && <BulkBar count={chosen.length} onChangeStatus={() => setStatusOpen(true)} onCancel={selection.stop} />}
      <StatusSheet
        open={statusOpen}
        onOpenChange={setStatusOpen}
        title={`Status for ${plural(chosen.length, "game")}`}
        onPick={(status) => void setStatus(status)}
      />
    </>
  );
}

/** Memoized: a Steam import can list hundreds of rows. */
const ItemRow = memo(function ItemRow({
  item,
  lookups,
  selecting,
  selected,
  onToggle,
  onChange,
}: {
  item: ImportItem;
  /** Lookups are on. Off, nothing from IGDB is shown or offered. */
  lookups: boolean;
  selecting: boolean;
  selected: boolean;
  onToggle: (index: number) => void;
  onChange: (change: ImportChange) => void;
}) {
  const candidate = chosenCandidate(item);
  const chosen = lookups || candidate?.type === "entry" ? candidate : undefined;
  const details = rowDetails(item);
  const reason = shownReason(item, lookups);
  const adding = item.target.type === "igdb" || item.target.type === "manual";
  return (
    <li className={item.target.type === "skip" ? "flex flex-wrap items-center gap-3 py-3 opacity-60" : "flex flex-wrap items-center gap-3 py-3"}>
      {selecting && <Checkbox aria-label={`Select ${item.row.title}`} checked={selected} onCheckedChange={() => onToggle(item.index)} />}
      <Art src={chosen?.coverUrl} title={item.row.title} seed={chosen?.type === "igdb" ? igdbArtSeed(chosen.igdbId) : undefined} shape="square" width={40} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{item.row.title}</div>
        {details && <div className="truncate text-small text-muted">{details}</div>}
        {reason && <div className="text-small text-status-paused">{reason}</div>}
      </div>
      {/* On a phone the pickers get their own line, so the title keeps its room. */}
      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        <Select
          size="sm"
          aria-label={`What to do with ${item.row.title}`}
          value={targetValue(item.target)}
          onValueChange={(value) => onChange({ index: item.index, target: parseTargetValue(value) })}
          options={targetOptions(item, lookups)}
          className="max-w-full sm:max-w-80"
        />
        {adding && (
          <Select
            size="sm"
            aria-label={`Status for ${item.row.title}`}
            value={item.row.status ?? "backlog"}
            onValueChange={(status) => onChange({ index: item.index, status })}
            options={statusOptions}
          />
        )}
      </div>
    </li>
  );
});

function Results({ job }: { job: ImportJob }) {
  const count = (o: ImportResult["outcome"]) => job.items.filter((it) => it.result?.outcome === o).length;
  const line = ({ index, row }: ImportItem, text: string): ResultLine => ({ index, title: row.title, text });
  const failed = job.items.flatMap((it) => (it.result?.outcome === "failed" ? [line(it, it.result.error)] : []));
  const noted = job.items.flatMap((it) => (it.result && "note" in it.result && it.result.note ? [line(it, it.result.note)] : []));
  return (
    <section className="flex flex-col gap-3">
      <div className="rounded-xl bg-surface p-4">
        <p>
          Added <strong>{count("added")}</strong>, merged <strong>{count("merged")}</strong>, skipped <strong>{count("skipped")}</strong>
          {failed.length ? (
            <>
              , <strong>{failed.length}</strong> failed
            </>
          ) : null}
          .
        </p>
        <div className="mt-3">
          <Button size="sm" variant="primary" asChild>
            <Link to="/library">Go to my library</Link>
          </Button>
        </div>
      </div>
      <ResultLines title="Worth knowing" lines={noted} />
      <ResultLines title="Not imported" lines={failed} />
    </section>
  );
}

interface ResultLine {
  index: number;
  title: string;
  text: string;
}

/** Games worth a word after an import, and what to know about each. */
function ResultLines({ title, lines }: { title: string; lines: ResultLine[] }) {
  if (!lines.length) return null;
  return (
    <Section title={title}>
      <Rows as="ul">
        {lines.map((it) => (
          <li key={it.index} className="py-3">
            <div className="font-semibold">{it.title}</div>
            <div className="text-small text-muted">{it.text}</div>
          </li>
        ))}
      </Rows>
    </Section>
  );
}
