import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, SettingRow } from "@zeta/ui";
import { Link } from "@tanstack/react-router";
import { api, backupsQuery, EXPORT_URL, keys, read, writeAnswer } from "../../lib/api.ts";
import { formatDateTime } from "../../lib/format.ts";
import { useLateError } from "../../lib/useLateError.ts";
import { ErrorBanner } from "../ErrorBanner.tsx";
import { PartFailed } from "../QueryView.tsx";
import { Rows, Section } from "../Section.tsx";

/** Unlike the export, backups are full copies of the database. */
const BACKUP_PRIVACY = "Backups include your password hash and API keys: keep them private.";

/** Full JSON export and nightly backups. */
export function DataSettings() {
  const qc = useQueryClient();
  const backups = useQuery(backupsQuery());
  const run = useMutation({
    mutationFn: () => read(api.data.backups.$post()),
    onSuccess: async (s) => {
      await writeAnswer(qc, backupsQuery(), s);
      void qc.invalidateQueries({ queryKey: keys.storage });
    },
    onError: useLateError("Couldn't back up"),
  });
  const b = backups.data;
  const last = b?.backups[0];

  return (
    <Section title="Import, export and backup">
      <Rows>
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
              <a href={EXPORT_URL} download>
                Download
              </a>
            </Button>
          }
        />
        <SettingRow
          title="Nightly backup"
          hint={
            !b
              ? undefined
              : !b.available
                ? "Not available on this server."
                : last
                  ? `Last backup ${formatDateTime(last.createdAt)}. Keeps ${b.keep} in /data/backups. ${BACKUP_PRIVACY}`
                  : `No backup yet. Keeps ${b.keep} in /data/backups. ${BACKUP_PRIVACY}`
          }
          trailing={
            <Button size="sm" disabled={!b?.available || run.isPending} onClick={() => run.mutate()}>
              {run.isPending ? "Backing up…" : "Back up now"}
            </Button>
          }
        />
      </Rows>
      <PartFailed title="Couldn't load your backups" query={backups} />
      <ErrorBanner error={run.error} />
    </Section>
  );
}
