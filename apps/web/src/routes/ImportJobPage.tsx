import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import type { ImportItem, ImportJob, ImportJobSummary, MatchState } from "@zeta/shared";
import { Art, Banner, Button, ProgressBar, SectionHeader, Select } from "@zeta/ui";
import { memo, useEffect } from "react";
import { EmptyState } from "../components/EmptyState.tsx";
import { api, importJobQuery, keys, read } from "../lib/api.ts";
import { chosenCandidate, parseTargetValue, plan, rowDetails, sourceLabels, targetOptions, targetValue } from "../lib/imports.ts";

const groups: { state: MatchState; title: string; hint: string }[] = [
  { state: "review", title: "Needs a look", hint: "Not sure about these. Pick the right game, or skip." },
  { state: "notFound", title: "Not found", hint: "No match on IGDB. They'll be added by hand with the imported title." },
  { state: "auto", title: "Matched", hint: "Same game in your library (merged) or one clear IGDB match (added)." },
];

/** The /import/$jobId route: a fresh page per import. */
export function ImportJobRoute() {
  const { jobId } = useParams({ from: "/import/$jobId" });
  return <ImportJobPage key={jobId} id={Number(jobId)} />;
}

/** One import: progress while it matches, the review screen, then what happened. */
export function ImportJobPage({ id }: { id: number }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const job = useQuery(importJobQuery(id));
  useEffect(() => {
    document.title = "Import · ZETA";
  }, []);
  const status = job.data?.status;
  // When an import finishes adding games, the library and the list change.
  useEffect(() => {
    if (status === "done") {
      void qc.invalidateQueries({ queryKey: keys.library });
      void qc.invalidateQueries({ queryKey: keys.imports });
    }
  }, [status, qc]);

  const apply = useMutation({
    mutationFn: () => read<ImportJobSummary>(api.imports[":id"].apply.$post({ param: { id: String(id) } })),
    onSuccess: (s) => qc.setQueryData<ImportJob>(keys.importJob(id), (j) => (j ? { ...j, ...s } : j)),
  });
  const discard = useMutation({
    mutationFn: () => read<void>(api.imports[":id"].$delete({ param: { id: String(id) } })),
    onSuccess: () => {
      qc.removeQueries({ queryKey: keys.importJob(id) });
      void qc.invalidateQueries({ queryKey: keys.imports });
      void navigate({ to: "/import" });
    },
  });

  if (job.isPending) return <p className="text-muted">Loading…</p>;
  if (job.isError) {
    return (
      <EmptyState icon="import" title="Import not found">
        <Link to="/import" className="text-accent">Back to imports</Link>
      </EmptyState>
    );
  }
  const j = job.data;
  const title = `${sourceLabels[j.source]} import${j.label ? ` · ${j.label}` : ""}`;
  const pct = j.progress.total ? (j.progress.done / j.progress.total) * 100 : 0;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link to="/import" className="text-small text-muted">← Imports</Link>
        <h1 className="font-display text-display-l font-extrabold">{title}</h1>
      </div>

      {(j.status === "running" || j.status === "pending" || j.status === "applying") && (
        <section className="flex flex-col gap-3 rounded-xl bg-surface p-4" aria-live="polite">
          <p className="font-semibold">
            {j.status === "applying" ? "Adding games" : "Matching games"}… {j.progress.done} of {j.progress.total}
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

      {j.status === "review" && <Review job={j} applying={apply.isPending} onApply={() => apply.mutate()} />}
      {j.status === "done" && <Results job={j} />}
      {apply.isError && <Banner tone="warn">{apply.error.message}</Banner>}

      {j.status !== "running" && j.status !== "applying" && (
        <div>
          <Button size="sm" icon="trash" disabled={discard.isPending} onClick={() => discard.mutate()}>
            {j.status === "review" ? "Discard import" : "Remove from list"}
          </Button>
          {discard.isError && <Banner tone="warn">{discard.error.message}</Banner>}
        </div>
      )}
    </div>
  );
}

function Review({ job, applying, onApply }: { job: ImportJob; applying: boolean; onApply: () => void }) {
  const qc = useQueryClient();
  const choose = useMutation({
    mutationFn: ({ index, value }: { index: number; value: string }) =>
      read<ImportJob>(api.imports[":id"].$patch({ param: { id: String(job.id) }, json: { targets: [{ index, target: parseTargetValue(value) }] } })),
    // Show the choice right away; the server's copy replaces it.
    onMutate: ({ index, value }) =>
      qc.setQueryData<ImportJob>(keys.importJob(job.id), (j) =>
        j ? { ...j, items: j.items.map((it) => (it.index === index ? { ...it, target: parseTargetValue(value) } : it)) } : j,
      ),
    onSuccess: (j) => qc.setQueryData(keys.importJob(job.id), j),
    onError: () => qc.invalidateQueries({ queryKey: keys.importJob(job.id) }),
  });
  const p = plan(job.items);

  return (
    <>
      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <p>
          <strong>{p.add}</strong> to add, <strong>{p.merge}</strong> to merge into games you have, <strong>{p.skip}</strong> to skip.
          Merging keeps your status, notes, rating and play log.
        </p>
        <div>
          <Button variant="primary" icon="check" disabled={applying || choose.isPending || p.add + p.merge === 0} onClick={onApply}>
            {applying ? "Starting…" : "Import"}
          </Button>
        </div>
        {choose.isError && <Banner tone="warn">{choose.error.message}</Banner>}
      </div>
      {groups.map((g) => {
        const items = job.items.filter((it) => it.state === g.state);
        if (!items.length) return null;
        return (
          <section key={g.state} className="flex flex-col gap-3">
            <SectionHeader title={`${g.title} (${items.length})`} />
            <p className="text-small text-muted">{g.hint}</p>
            <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
              {items.map((it) => (
                <ItemRow key={it.index} item={it} onChoose={(value) => choose.mutate({ index: it.index, value })} />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** Memoized: a Steam import can list hundreds of rows. */
const ItemRow = memo(function ItemRow({ item, onChoose }: { item: ImportItem; onChoose: (value: string) => void }) {
  const chosen = chosenCandidate(item);
  const details = rowDetails(item);
  return (
    <li className={item.target.type === "skip" ? "flex flex-wrap items-center gap-3 py-3 opacity-60" : "flex flex-wrap items-center gap-3 py-3"}>
      <Art src={chosen?.coverUrl} title={item.row.title} shape="square" width={40} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{item.row.title}</div>
        {details && <div className="truncate text-small text-muted">{details}</div>}
        {item.reason && <div className="text-small text-status-paused">{item.reason}</div>}
      </div>
      <Select
        size="sm"
        aria-label={`What to do with ${item.row.title}`}
        value={targetValue(item.target)}
        onValueChange={onChoose}
        options={targetOptions(item)}
        className="max-w-full sm:max-w-80"
      />
    </li>
  );
});

function Results({ job }: { job: ImportJob }) {
  const count = (o: string) => job.items.filter((it) => it.result?.outcome === o).length;
  const failed = job.items.filter((it) => it.result?.outcome === "failed");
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
      {!!failed.length && (
        <>
          <SectionHeader title="Not imported" />
          <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
            {failed.map((it) => (
              <li key={it.index} className="py-3">
                <div className="font-semibold">{it.row.title}</div>
                <div className="text-small text-muted">{it.result?.error}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
