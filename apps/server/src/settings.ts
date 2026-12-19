import { eq } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { settings } from "./db/schema.ts";

/** Known settings keys and their value types. */
export interface SettingsMap {
  /** IGDB (Twitch app) credentials. */
  igdb: { clientId: string; clientSecret: string };
  /** Lookups on/off. Off = fully offline. Missing = on. */
  lookups: { enabled: boolean };
}

export async function getSetting<K extends keyof SettingsMap>(db: Db, key: K): Promise<SettingsMap[K] | null> {
  const row = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
  return (row?.value as SettingsMap[K] | undefined) ?? null;
}

export async function setSetting<K extends keyof SettingsMap>(db: Db, key: K, value: SettingsMap[K]): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date().toISOString() } });
}

export async function deleteSetting(db: Db, key: keyof SettingsMap): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}
