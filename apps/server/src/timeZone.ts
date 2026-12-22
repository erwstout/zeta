import { canonicalTimeZone } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { log } from "./log.ts";
import { getSetting } from "./settings.ts";

/** Puts the whole server in this time zone. Node re-reads TZ when it is set, so every local date follows at once. */
export function applyTimeZone(timeZone: string): void {
  process.env.TZ = timeZone;
}

/** At startup: the time zone picked in ZETA wins over the TZ variable, which is only the default until one is picked. */
export async function applySavedTimeZone(db: Db): Promise<void> {
  const saved = await getSetting(db, "timeZone");
  if (saved === null) return;
  if (canonicalTimeZone(saved)) applyTimeZone(saved);
  else log.warn(`This server doesn't know the saved time zone ${saved}. Pick another in Settings.`);
}
