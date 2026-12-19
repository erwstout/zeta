import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import type { FileImportSource, ImportJobSummary } from "@zeta/shared";
import { Banner, Button, SectionHeader, Select, SettingRow } from "@zeta/ui";
import { useState } from "react";
import { Page } from "../components/Page.tsx";
import { api, importsQuery, keys, read, steamQuery, uploadImport } from "../lib/api.ts";
import { formatDate } from "../lib/games.ts";
import { jobStatusLabels, sourceLabels } from "../lib/imports.ts";

const fileSources: { value: FileImportSource; label: string }[] = [
  { value: "backloggd", label: "Backloggd (CSV)" },
  { value: "playnite", label: "Playnite (JSON or CSV)" },
  { value: "csv", label: "Other CSV" },
];

/** Step-by-step guide: which Playnite add-on, how to export, how to import. */
export const PLAYNITE_GUIDE = "https://github.com/erwstout/zeta/blob/main/docs/import-playnite.md";

/** Start an import (Steam or a file) and see past ones. Every import is reviewed before anything is added. */
export function ImportPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const steam = useQuery(steamQuery());
  const jobs = useQuery(importsQuery());
  const [source, setSource] = useState<FileImportSource>("backloggd");
  const [file, setFile] = useState<File | null>(null);

  const opened = (job: ImportJobSummary) => {
    void qc.invalidateQueries({ queryKey: keys.imports });
    void navigate({ to: "/import/$jobId", params: { jobId: String(job.id) } });
  };
  const startSteam = useMutation({ mutationFn: () => read<ImportJobSummary>(api.imports.steam.$post()), onSuccess: opened });
  const upload = useMutation({ mutationFn: (f: File) => uploadImport(f, source), onSuccess: opened });

  const s = steam.data;
  return (
    <Page title="Import">
      <p className="text-muted">
        ZETA matches each game to your library and IGDB, then shows you the matches. Nothing is added until you say so,
        and games you already have are merged, never duplicated.
      </p>

      <section className="flex flex-col gap-3">
        <SectionHeader title="Steam" />
        <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
          <SettingRow
            title="Steam library"
            hint={
              !s
                ? "…"
                : !s.enabled
                  ? "Steam import is off. Turn it on in Settings."
                  : !s.configured
                    ? "Add your Steam key and SteamID in Settings."
                    : "Your owned games and playtime."
            }
            trailing={
              s?.enabled && s.configured ? (
                <Button size="sm" variant="primary" disabled={startSteam.isPending} onClick={() => startSteam.mutate()}>
                  {startSteam.isPending ? "Reading Steam…" : "Import from Steam"}
                </Button>
              ) : (
                <Button size="sm" asChild>
                  <Link to="/settings">Settings</Link>
                </Button>
              )
            }
          />
        </div>
        {startSteam.isError && <Banner tone="warn">{startSteam.error.message}</Banner>}
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeader title="From a file" />
        <form
          className="flex flex-col gap-4 rounded-xl bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (file) upload.mutate(file);
          }}
        >
          <p className="text-small text-muted">
            A CSV with a header row. Only a title column (“Title” or “Game”) is needed. ZETA also reads status, rating
            (stars, out of 10 or out of 100), platform, year, notes, start and finish dates, and Steam app id. Backloggd
            has no export of its own; Backloggd-style CSVs from export tools (“Game”, “Rating”, “Status”, “Date Played”)
            work as they are. Up to 5 MB.
          </p>
          {source === "playnite" && (
            <Banner title="Playnite needs a free add-on to export">
              Install Library Exporter Advanced (CSV) or playnite-json (JSON) in Playnite, export your library, then
              upload the file here. Playnite also brings in your Epic, GOG, Xbox and other games.{" "}
              <a href={PLAYNITE_GUIDE} target="_blank" rel="noreferrer" className="font-semibold text-accent">
                Step-by-step guide
              </a>
            </Banner>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Select size="sm" aria-label="File type" value={source} onValueChange={(v) => setSource(v as typeof source)} options={fileSources} />
            <input
              type="file"
              accept={source === "playnite" ? ".json,.csv,application/json,text/csv" : ".csv,.tsv,.txt,text/csv"}
              aria-label="Import file"
              className="text-small file:mr-3 file:rounded-lg file:border-0 file:bg-raised file:px-3 file:py-2 file:text-fg"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          {upload.isError && <Banner tone="warn">{upload.error.message}</Banner>}
          <div>
            <Button type="submit" size="sm" variant="primary" icon="import" disabled={!file || upload.isPending}>
              {upload.isPending ? "Uploading…" : "Upload and match"}
            </Button>
          </div>
        </form>
      </section>

      {!!jobs.data?.length && (
        <section className="flex flex-col gap-3">
          <SectionHeader title="Past imports" />
          <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
            {jobs.data.map((j) => (
              <li key={j.id}>
                <Link
                  to="/import/$jobId"
                  params={{ jobId: String(j.id) }}
                  className="flex min-h-11 items-center justify-between gap-3 py-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {sourceLabels[j.source]}
                      {j.label ? ` · ${j.label}` : ""}
                    </span>
                    <span className="block text-small text-muted">
                      {formatDate(j.createdAt)} · {j.progress.total} games
                    </span>
                  </span>
                  <span className="shrink-0 text-small text-muted">{jobStatusLabels[j.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
