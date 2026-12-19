import { useQuery } from "@tanstack/react-query";
import { SectionHeader } from "@zeta/ui";
import { GameDatabaseSettings } from "../components/GameDatabaseSettings.tsx";
import { Page } from "../components/Page.tsx";
import { healthQuery } from "../lib/api.ts";

export function SettingsPage() {
  const health = useQuery(healthQuery());
  // A 503 still has a body: the server answered but its database failed.
  const status = health.isPending
    ? "Checking…"
    : health.isError
      ? "Can't reach the server"
      : health.data.status === "ok"
        ? "Running"
        : "Database error";

  return (
    <Page title="Settings">
      <GameDatabaseSettings />
      <section className="flex flex-col gap-3">
        <SectionHeader title="About" />
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl bg-surface p-4">
          <dt className="text-muted">Server</dt>
          <dd data-testid="server-status">{status}</dd>
          <dt className="text-muted">Version</dt>
          <dd>{health.data?.version ?? "—"}</dd>
        </dl>
      </section>
    </Page>
  );
}
