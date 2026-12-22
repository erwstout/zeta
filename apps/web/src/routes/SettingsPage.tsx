import { useQuery } from "@tanstack/react-query";
import { GameDatabaseSettings } from "../components/GameDatabaseSettings.tsx";
import { Page } from "../components/Page.tsx";
import { DataSettings } from "../components/settings/DataSettings.tsx";
import { DiscoverSettings } from "../components/settings/DiscoverSettings.tsx";
import { DisplaySettings } from "../components/settings/DisplaySettings.tsx";
import { LoginSettings } from "../components/settings/LoginSettings.tsx";
import { OwnedSettings } from "../components/settings/OwnedSettings.tsx";
import { SteamSettings } from "../components/settings/SteamSettings.tsx";
import { TimeZoneSettings } from "../components/settings/TimeZoneSettings.tsx";
import { UpdateSettings } from "../components/settings/UpdateSettings.tsx";
import { healthQuery } from "../lib/api.ts";
import { Section } from "../components/Section.tsx";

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
      <LoginSettings />
      <GameDatabaseSettings />
      <SteamSettings />
      <DisplaySettings />
      <TimeZoneSettings />
      <DiscoverSettings />
      <OwnedSettings />
      <DataSettings />
      <UpdateSettings />
      <Section title="About">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-xl bg-surface p-4">
          <dt className="text-muted">Server</dt>
          <dd data-testid="server-status">{status}</dd>
          <dt className="text-muted">Version</dt>
          <dd>{health.data?.version ?? "—"}</dd>
          <dt className="text-muted">Privacy</dt>
          <dd>
            No telemetry, no ads, no third-party scripts. Your data stays on this server. The only outside calls are
            IGDB game lookups while they are on, Steam only when you turn on Steam import (when you run it, or every few
            hours with playtime sync on), and GitHub only when you check for updates.
          </dd>
        </dl>
      </Section>
    </Page>
  );
}
