import { useQuery } from "@tanstack/react-query";
import type { StorageUse } from "@zeta/shared";
import { healthQuery, storageQuery } from "../../lib/api.ts";
import { formatBytes } from "../../lib/format.ts";
import { PartFailed } from "../QueryView.tsx";
import { Section } from "../Section.tsx";

const storageParts: { key: Exclude<keyof StorageUse, "total">; label: string }[] = [
  { key: "gameArt", label: "Game art" },
  { key: "imageCache", label: "Image cache" },
  { key: "backups", label: "Backups" },
  { key: "database", label: "Database" },
];

/** The server's state and version, the space its data takes, and what ZETA asks of others. */
export function AboutSettings() {
  const health = useQuery(healthQuery());
  const storage = useQuery(storageQuery());
  // A 503 still has a body: the server answered but its database failed.
  const status = health.isPending ? "Checking…" : health.isError ? "Can't reach the server" : health.data.status === "ok" ? "Running" : "Database error";

  return (
    <Section title="About">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl bg-surface p-4">
        <dt className="text-muted">Server</dt>
        <dd data-testid="server-status">{status}</dd>
        <dt className="text-muted">Version</dt>
        <dd>{health.data?.version ?? "—"}</dd>
        <dt className="text-muted">Storage</dt>
        <dd data-testid="storage">{storage.data ? <StorageDetails use={storage.data} /> : storage.isPending ? "Measuring…" : "—"}</dd>
        <dt className="text-muted">Privacy</dt>
        <dd>
          No telemetry, no ads, no third-party scripts. Your data stays on this server. The only outside calls are IGDB game lookups while they are on, Steam
          only when you turn on Steam import (when you run it, or every few hours with playtime sync on), and GitHub only when you check for updates, or once a
          day if you turn that on. Home Assistant sensors, if you turn them on, go to the broker you set up.
        </dd>
      </dl>
      <PartFailed title="Couldn't measure storage" query={storage} />
    </Section>
  );
}

/** The total, then what it's made of. */
function StorageDetails({ use }: { use: StorageUse }) {
  return (
    <>
      {formatBytes(use.total)}
      <ul className="mt-1 text-small text-muted">
        {storageParts.map(({ key, label }) => (
          <li key={key} className="flex max-w-60 justify-between gap-4 tabular-nums">
            <span>{label}</span>
            <span>{formatBytes(use[key])}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
