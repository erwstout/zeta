import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banner, Button, SectionHeader, SettingRow } from "@zeta/ui";
import { Link } from "@tanstack/react-router";
import { api, backupsQuery, EXPORT_URL, keys, read } from "../../lib/api.ts";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Unlike the export, backups are full copies of the database. */
const BACKUP_PRIVACY = "Backups include your password hash and API keys: keep them private.";

/** Full JSON export and nightly backups. */
export function DataSettings() {
  const qc = useQueryClient();
  const backups = useQuery(backupsQuery());
  const run = useMutation({
    mutationFn: () => read(api.data.backups.$post()),
    onSuccess: (s) => qc.setQueryData(keys.backups, s),
  });
  const b = backups.data;
  const last = b?.backups[0];

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Import, export and backup" />
      <div className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        <SettingRow
          title="Import"
          hint="Bring games in from Steam, a Backloggd-style CSV, or any CSV with a title column. You review every match first."
          trailing={
            <Button size="sm" icon="import" asChild>
              <Link to="/import">Import games</Link>
            </Button>
          }
        />
        <SettingRow
          title="Export"
          hint="Your whole library, play log and settings as one JSON file. No passwords or keys."
          trailing={
            <Button size="sm" icon="export" asChild>
              <a href={EXPORT_URL} download>Download</a>
            </Button>
          }
        />
        <SettingRow
          title="Nightly backup"
          hint={
            !b
              ? "…"
              : !b.available
                ? "Not available on this server."
                : last
                  ? `Last backup ${when(last.createdAt)}. Keeps ${b.keep} in /data/backups. ${BACKUP_PRIVACY}`
                  : `No backup yet. Keeps ${b.keep} in /data/backups. ${BACKUP_PRIVACY}`
          }
          trailing={
            <Button size="sm" disabled={!b?.available || run.isPending} onClick={() => run.mutate()}>
              {run.isPending ? "Backing up…" : "Back up now"}
            </Button>
          }
        />
      </div>
      {(backups.isError || run.isError) && <Banner tone="warn">{(run.error ?? backups.error)?.message}</Banner>}
    </section>
  );
}
