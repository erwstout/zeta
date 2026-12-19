import { eq } from "drizzle-orm";
import type { AppSettings, LibraryViewSetting, SettingsPatch, SteamKey, ThemeSetting } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import type { Conn } from "./library.ts";
import { settings } from "./db/schema.ts";

/** Known settings keys and their value types. */
export interface SettingsMap {
  /** IGDB (Twitch app) credentials. */
  igdb: { clientId: string; clientSecret: string };
  /** Lookups on/off. Off = fully offline. Missing = on. */
  lookups: { enabled: boolean };
  /** Login password (scrypt). Missing = login off. */
  login: { hash: string };
  /** First-run setup finished. */
  onboarded: { at: string };
  /** Steam Web API key and SteamID64. */
  steam: SteamKey;
  /** Steam import switched on (after the privacy warning). Missing = off. */
  steamEnabled: { enabled: boolean };
  theme: ThemeSetting;
  libraryView: LibraryViewSetting;
  platforms: string[];
  storefronts: string[];
}

export async function getSetting<K extends keyof SettingsMap>(db: Conn, key: K): Promise<SettingsMap[K] | null> {
  const row = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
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

/** Display and "what I own" settings, with defaults filled in. */
export async function getAppSettings(db: Conn): Promise<AppSettings> {
  const [theme, libraryView, platforms, storefronts] = await Promise.all([
    getSetting(db, "theme"),
    getSetting(db, "libraryView"),
    getSetting(db, "platforms"),
    getSetting(db, "storefronts"),
  ]);
  return { theme, libraryView: libraryView ?? "grid", platforms: platforms ?? [], storefronts: storefronts ?? [] };
}

/** Saves only the fields given. A null theme goes back to ZETA Default. */
export async function patchAppSettings(db: Db, patch: SettingsPatch): Promise<AppSettings> {
  await db.transaction(async (tx) => {
    if (patch.theme === null) await deleteSetting(tx, "theme");
    else if (patch.theme) await setSetting(tx, "theme", patch.theme);
    if (patch.libraryView) await setSetting(tx, "libraryView", patch.libraryView);
    if (patch.platforms) await setSetting(tx, "platforms", patch.platforms);
    if (patch.storefronts) await setSetting(tx, "storefronts", patch.storefronts);
  });
  return getAppSettings(db);
}
