import { asc } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { getAppSettings } from "./settings.ts";
import { version } from "./version.ts";

/**
 * Everything I entered, as one JSON file. Leaves out secrets (IGDB key,
 * password hash) and image files; covers can be fetched again.
 */
export async function exportAll(db: Db) {
  // One transaction: a consistent snapshot, with no write landing halfway.
  const [settings, gameRows, entryRows, queueRows, sessionRows] = await db.transaction((tx) =>
    Promise.all([
      getAppSettings(tx),
      tx.select().from(games).orderBy(asc(games.id)),
      tx.select().from(libraryEntries).orderBy(asc(libraryEntries.id)),
      tx.select().from(upNext).orderBy(asc(upNext.position)),
      tx.select().from(playSessions).orderBy(asc(playSessions.playedOn), asc(playSessions.id)),
    ]),
  );
  return {
    app: "zeta" as const,
    format: 1,
    version,
    exportedAt: new Date().toISOString(),
    settings,
    games: gameRows,
    library: entryRows,
    upNext: queueRows.map((q) => q.entryId),
    sessions: sessionRows,
  };
}
