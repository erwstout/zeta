import { eq } from "drizzle-orm";
import type {
  AppSettings,
  IgdbCredentials,
  LibraryViewSetting,
  ReleaseInfo,
  SettingsPatch,
  SteamAutoImportStatus,
  SteamKey,
  SteamSyncStatus,
  ThemeSetting,
} from "@zeta/shared";
import { localTimeZone } from "@zeta/shared";
import type { Conn, Db } from "./db/client.ts";
import { settings } from "./db/schema.ts";

export interface SteamSyncState {
  /** The last try, whether it worked or not. */
  triedAt: string;
  error: string | null;
  /** The last sync that worked, and whose library it read. Null until one has. */
  synced: { at: string; steamId: string } | null;
  moved: SteamSyncStatus["moved"];
}

export interface SteamAutoImportState {
  /** The last try, whether it worked or not. */
  triedAt: string;
  error: string | null;
  /** Steam or IGDB didn't answer at all: try again sooner than the next check. */
  retrySoon: boolean;
  /** The last try that worked. */
  checkedAt: string | null;
  /**
   * Every Steam app auto-import is done with, and whose library they are from: owned when it was
   * turned on, or added, skipped or put up for review since. Only grows, so a game I delete or skip
   * stays out, and so does one Steam leaves out of an answer and sends again. Null until Steam answered once.
   */
  seen: { steamId: string; appIds: number[] } | null;
  added: SteamAutoImportStatus["added"];
}

/** Known settings keys and their value types. */
export interface SettingsMap {
  /** IGDB (Twitch app) credentials. */
  igdb: IgdbCredentials;
  /** Lookups on/off. Off = fully offline. A missing switch, here and below, is as in `switchDefaults`. */
  lookups: { enabled: boolean };
  /** Login password (scrypt). Missing = login off. */
  login: { hash: string };
  /**
   * Signs device cookies (see DEVICE_COOKIE in auth.ts). Made at first login; removed when login goes off.
   * `forgotten`: ids of devices logged out from Settings, whose cookies no longer count.
   */
  deviceKey: { key: string; forgotten?: string[] };
  /** Home Assistant's login is enough to open ZETA there. Goes when login goes off. */
  skipPasswordInHomeAssistant: { enabled: boolean };
  /** First-run setup finished. */
  onboarded: { at: string };
  /** Steam Web API key and SteamID64. */
  steam: SteamKey;
  /** Steam import switched on (after the privacy warning). */
  steamEnabled: { enabled: boolean };
  /** Playtime sync switched on. */
  steamSync: { enabled: boolean };
  /** What the playtime sync last did. Gone when sync goes off, so turning it on again starts fresh. */
  steamSyncState: SteamSyncState;
  /** Adding newly bought Steam games switched on. */
  steamAutoImport: { enabled: boolean };
  /** What auto-import knows and last did. Gone when it goes off, so turning it on again starts from what I own then. */
  steamAutoImportState: SteamAutoImportState;
  /**
   * Home Assistant sensors. Missing = off. `id` names this ZETA on the broker and outlives switching off.
   * `remove`: turned off, but the broker hasn't been told yet.
   */
  sensors: { id: string; enabled: boolean; remove: boolean };
  theme: ThemeSetting;
  libraryView: LibraryViewSetting;
  platforms: string[];
  storefronts: string[];
  /** Discover shows games that aren't out yet. */
  discoverUnreleased: { enabled: boolean };
  /** Discover and Related games leave out other versions of games in my library. */
  hideVersions: { enabled: boolean };
  /** Picked in setup or Settings. Missing = the TZ variable's, or UTC. */
  timeZone: string;
  /** When Discover's new-game picks were last worked out. */
  discoverRefreshedAt: { at: string };
  /** Check GitHub for a new release once a day. */
  updateAutoCheck: { enabled: boolean };
  /** The last update check: when, what it found, and why it failed (if it did). */
  updateCheck: { at: string; latest: ReleaseInfo | null; error: string | null };
}

/** Any stored setting value. */
export type SettingValue = SettingsMap[keyof SettingsMap];

export async function getSetting<K extends keyof SettingsMap>(db: Conn, key: K): Promise<SettingsMap[K] | null> {
  const row = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  // Each key is only ever written with its own type (setSetting), so the stored value is that type.
  return (row?.value as SettingsMap[K] | undefined) ?? null;
}

export async function setSetting<K extends keyof SettingsMap>(db: Conn, key: K, value: SettingsMap[K]): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date().toISOString() } });
}

export async function deleteSetting(db: Conn, key: keyof SettingsMap): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

/** Settings that are just on or off, and what each is until I pick. */
const switchDefaults = {
  lookups: true,
  steamEnabled: false,
  steamSync: false,
  steamAutoImport: false,
  discoverUnreleased: true,
  hideVersions: false,
  updateAutoCheck: false,
  skipPasswordInHomeAssistant: false,
} as const satisfies Partial<Record<keyof SettingsMap, boolean>>;

/** Whether one of those settings is on. */
export async function isOn(db: Conn, key: keyof typeof switchDefaults): Promise<boolean> {
  return (await getSetting(db, key))?.enabled ?? switchDefaults[key];
}

/** Display and "what I own" settings, with defaults filled in. */
export async function getAppSettings(db: Conn): Promise<AppSettings> {
  const [theme, libraryView, platforms, storefronts, discoverUnreleased, hideVersions, timeZone] = await Promise.all([
    getSetting(db, "theme"),
    getSetting(db, "libraryView"),
    getSetting(db, "platforms"),
    getSetting(db, "storefronts"),
    isOn(db, "discoverUnreleased"),
    isOn(db, "hideVersions"),
    getSetting(db, "timeZone"),
  ]);
  return {
    theme,
    libraryView: libraryView ?? "grid",
    platforms: platforms ?? [],
    storefronts: storefronts ?? [],
    discoverUnreleased,
    hideVersions,
    timeZone: timeZone ?? localTimeZone(),
  };
}

/** Saves only the fields given. A null theme goes back to ZETA Default. */
export async function patchAppSettings(db: Db, patch: SettingsPatch): Promise<AppSettings> {
  await db.transaction(async (tx) => {
    if (patch.theme === null) await deleteSetting(tx, "theme");
    else if (patch.theme) await setSetting(tx, "theme", patch.theme);
    if (patch.libraryView) await setSetting(tx, "libraryView", patch.libraryView);
    if (patch.platforms) await setSetting(tx, "platforms", patch.platforms);
    if (patch.storefronts) await setSetting(tx, "storefronts", patch.storefronts);
    if (patch.discoverUnreleased !== undefined) await setSetting(tx, "discoverUnreleased", { enabled: patch.discoverUnreleased });
    if (patch.hideVersions !== undefined) await setSetting(tx, "hideVersions", { enabled: patch.hideVersions });
    if (patch.timeZone) await setSetting(tx, "timeZone", patch.timeZone);
  });
  return getAppSettings(db);
}
