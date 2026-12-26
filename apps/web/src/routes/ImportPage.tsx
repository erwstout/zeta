import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { type FileImportSource, IMPORT_TOO_LARGE, type ImportJobSummary, MAX_IMPORT_BYTES, type SteamStatus } from "@zeta/shared";
import { Banner, Button, Select, SettingRow } from "@zeta/ui";
import { useState } from "react";
import { FieldError } from "../components/Field.tsx";
import { FileInput } from "../components/FileInput.tsx";
import { Page } from "../components/Page.tsx";
import { api, importsQuery, keys, read, steamQuery, uploadImport } from "../lib/api.ts";
import { formatDate, plural } from "../lib/format.ts";
import { jobStatusLabels, sourceLabels } from "../lib/imports.ts";
import { useLookupsOff } from "../lib/lookups.ts";
import { useLateError } from "../lib/useLateError.ts";
import { PartFailed } from "../components/QueryView.tsx";
import { Rows, Section } from "../components/Section.tsx";

const fileSources: { value: FileImportSource; label: string }[] = [
  { value: "backloggd", label: "Backloggd (CSV)" },
  { value: "playnite", label: "Playnite (JSON or CSV)" },
  { value: "csv", label: "Other CSV" },
];

const steamHint = (s: SteamStatus) => {
  if (!s.enabled) return "Steam import is off. Turn it on in Settings.";
  return s.configured ? "Your owned games and playtime." : "Add your Steam key and SteamID in Settings.";
};

/** Start an import (Steam or a file) and see past ones. Every import is reviewed before anything is added. */
export function ImportPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const steam = useQuery(steamQuery());
  const lookupsOff = useLookupsOff();
  const jobs = useQuery(importsQuery());
  const [source, setSource] = useState<FileImportSource>("backloggd");
  const [file, setFile] = useState<File | null>(null);

  const listChanged = () => void qc.invalidateQueries({ queryKey: keys.imports, exact: true });
  // Given to mutate(), which skips it once I've left this page: reading Steam can take a while, and shouldn't pull me back.
  const open = { onSuccess: (job: ImportJobSummary) => void navigate({ to: "/import/$jobId", params: { jobId: String(job.id) } }) };
  const startSteam = useMutation({
    mutationFn: () => read(api.imports.steam.$post()),
    onSuccess: listChanged,
    onError: useLateError("Couldn't import from Steam"),
  });
  const upload = useMutation({ mutationFn: (f: File) => uploadImport(f, source), onSuccess: listChanged, onError: useLateError("Couldn't upload the file") });
  const tooLarge = !!file && file.size > MAX_IMPORT_BYTES;

  const s = steam.data;
  return (
    <Page title="Import">
      <p className="text-muted">
        ZETA matches each game to your library{!lookupsOff && " and IGDB"}, then shows you the matches. Nothing is added until you say so, and games you already
        have are merged, never duplicated.
      </p>

      <Section title="Steam">
        <Rows>
          <SettingRow
            title="Steam library"
            hint={s && steamHint(s)}
            trailing={
              !s ? undefined : s.enabled && s.configured ? (
                <Button size="sm" variant="primary" disabled={startSteam.isPending} onClick={() => startSteam.mutate(undefined, open)}>
                  {startSteam.isPending ? "Reading Steam…" : "Import from Steam"}
                </Button>
              ) : (
                <Button size="sm" asChild>
                  <Link to="/settings">Settings</Link>
                </Button>
              )
            }
          />
        </Rows>
        <PartFailed title="Couldn't check Steam" query={steam} />
        {startSteam.isError && <Banner tone="warn">{startSteam.error.message}</Banner>}
      </Section>

      <Section title="From a file">
        <form
          className="flex flex-col gap-4 rounded-xl bg-surface p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (file && !tooLarge) upload.mutate(file, open);
          }}
        >
          <p className="text-small text-muted">
            A CSV with a header row. Only a title column (“Title” or “Game”) is needed. ZETA also reads status, rating (stars, out of 10 or out of 100),
            platform, year, notes, start and finish dates, and Steam app id. Backloggd has no export of its own; Backloggd-style CSVs from export tools (“Game”,
            “Rating”, “Status”, “Date Played”) work as they are. Up to {MAX_IMPORT_BYTES / 1024 / 1024} MB.
          </p>
          {source === "playnite" && (
            <Banner title="Playnite needs a free add-on to export">
              Install Library Exporter Advanced (CSV) or playnite-json (JSON) in Playnite, export your library, then upload the file here. Playnite also brings
              in your Epic, GOG, Xbox and other games.{" "}
              <Link to="/guides/$slug" params={{ slug: "playnite" }} className="font-semibold text-accent">
                Step-by-step guide
              </Link>
            </Banner>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Select size="sm" aria-label="File type" value={source} onValueChange={setSource} options={fileSources} />
            <FileInput
              accept={source === "playnite" ? ".json,.csv,application/json,text/csv" : ".csv,.tsv,.txt,text/csv"}
              aria-label="Import file"
              onPick={setFile}
            />
          </div>
          {tooLarge && <FieldError>{IMPORT_TOO_LARGE}</FieldError>}
          {upload.isError && <Banner tone="warn">{upload.error.message}</Banner>}
          <div>
            <Button type="submit" size="sm" variant="primary" icon="import" disabled={!file || tooLarge || upload.isPending}>
              {upload.isPending ? "Uploading…" : "Upload and match"}
            </Button>
          </div>
        </form>
      </Section>

      <PartFailed title="Couldn't load your past imports" query={jobs} />
      {!!jobs.data?.length && (
        <Section title="Past imports">
          <Rows as="ul">
            {jobs.data.map((j) => (
              <li key={j.id}>
                <Link to="/import/$jobId" params={{ jobId: String(j.id) }} className="flex min-h-touch items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {sourceLabels[j.source]}
                      {j.label ? ` · ${j.label}` : ""}
                    </span>
                    <span className="block text-small text-muted">
                      {formatDate(j.createdAt)} · {plural(j.progress.total, "game")}
                    </span>
                  </span>
                  <span className="shrink-0 text-small text-muted">{jobStatusLabels[j.status]}</span>
                </Link>
              </li>
            ))}
          </Rows>
        </Section>
      )}
    </Page>
  );
}
