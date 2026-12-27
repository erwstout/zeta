import { GameDatabaseSettings } from "../components/GameDatabaseSettings.tsx";
import { Page } from "../components/Page.tsx";
import { AboutSettings } from "../components/settings/AboutSettings.tsx";
import { DataSettings } from "../components/settings/DataSettings.tsx";
import { DiscoverSettings } from "../components/settings/DiscoverSettings.tsx";
import { DisplaySettings } from "../components/settings/DisplaySettings.tsx";
import { LoginSettings } from "../components/settings/LoginSettings.tsx";
import { OwnedSettings } from "../components/settings/OwnedSettings.tsx";
import { SensorSettings } from "../components/settings/SensorSettings.tsx";
import { SteamSettings } from "../components/settings/SteamSettings.tsx";
import { TimeZoneSettings } from "../components/settings/TimeZoneSettings.tsx";
import { UpdateSettings } from "../components/settings/UpdateSettings.tsx";

export function SettingsPage() {
  return (
    <Page title="Settings">
      <LoginSettings />
      <GameDatabaseSettings />
      <SteamSettings />
      <SensorSettings />
      <DisplaySettings />
      <TimeZoneSettings />
      <DiscoverSettings />
      <OwnedSettings />
      <DataSettings />
      <UpdateSettings />
      <AboutSettings />
    </Page>
  );
}
