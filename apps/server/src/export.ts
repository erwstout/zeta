import { asc } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { discoverHidden, games, libraryEntries, playSessions, upNext } from "./db/schema.ts";
import { getAppSettings } from "./settings.ts";
import { version } from "./version.ts";

/**
 * Everything I entered, as one JSON file. Leaves out secrets (IGDB key,
 * password hash) and image files; covers can be fetched again.
 */
export async function exportAll(db: Db) {
  // One transaction: a consistent snapshot, with no write landing halfway.
  const [settings, gameRows, entryRows, queueRows, sessionRows, hiddenRows] = await db.transaction((tx) =>
    Promise.all([
      getAppSettings(tx),
      tx.select().from(games).orderBy(asc(games.id)),
      tx.select().from(libraryEntries).orderBy(asc(libraryEntries.id)),
      tx.select().from(upNext).orderBy(asc(upNext.position)),
      tx.select().from(playSessions).orderBy(asc(playSessions.playedOn), asc(playSessions.id)),
      tx.select().from(discoverHidden).orderBy(asc(discoverHidden.hiddenAt)),
    ]),
  );
  return {
    app: "zeta" as const,
    format: 1,
    version,
    exportedAt: new Date().toISOString(),
    settings,
    // Discover's IGDB details are a cache: left out.
    games: gameRows.map(({ discoverMeta: _meta, discoverMetaAt: _at, ...g }) => g),
    library: entryRows,
    upNext: queueRows.map((q) => q.entryId),
    sessions: sessionRows,
    discoverHidden: hiddenRows,
  };
}
