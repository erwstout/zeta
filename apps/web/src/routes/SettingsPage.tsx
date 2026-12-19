import { useQuery } from "@tanstack/react-query";
import { ScreenHeader, SectionHeader } from "@zeta/ui";
import { healthQuery } from "../lib/api.ts";

export function SettingsPage() {
  const health = useQuery(healthQuery());
  const status = health.isPending
    ? "Checking…"
    : health.isError || health.data.status !== "ok"
      ? "Can't reach the server"
      : "Running";

  return (
    <div className="flex flex-col gap-6">
      <ScreenHeader title="Settings" />
      <section className="flex flex-col gap-3">
        <SectionHeader title="About" />
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl bg-surface p-4">
          <dt className="text-muted">Server</dt>
          <dd data-testid="server-status">{status}</dd>
          <dt className="text-muted">Version</dt>
          <dd>{health.data?.version ?? "—"}</dd>
        </dl>
      </section>
    </div>
  );
}
