import { z } from "zod";
import { type ImportRow, MAX_IMPORT_ROWS, normalizePlatform } from "@zeta/shared";
import { ImportFileError, parseDate, setPlaytime } from "./csv.ts";

/** A field that doesn't fit is left out; the rest of the game still imports. */
const text = z.string().trim().min(1).optional().catch(undefined);
const num = z.number().finite().optional().catch(undefined);

/** One game in a playnite-json export (only the fields ZETA reads). */
const playniteGame = z
  .object({
    Name: text,
    Platform: text,
    Sources: text,
    ReleaseDate: text,
    LastPlayed: text,
    UserScore: num,
    SteamId: z.union([z.number(), z.string()]).optional().catch(undefined),
    /** Seconds. */
    Playtime: num,
  })
  .catch({});

/**
 * Reads the JSON file written by the playnite-json add-on
 * (github.com/zachvlat/playnite-json): an array of games with Name,
 * Platform, Sources, Playtime (seconds), LastPlayed, ReleaseDate, SteamId
 * (Steam games only) and UserScore (0–100). It has no completion status or
 * notes, so every game comes in as Backlog.
 */
export function rowsFromPlayniteJson(raw: string): { rows: ImportRow[]; skipped: number; notice: string | null } {
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportFileError("This isn't valid JSON. Export it again from Playnite, or upload the CSV.");
  }
  if (!Array.isArray(data)) throw new ImportFileError("Expected a list of games in the Playnite export");
  if (data.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Too many games: the most is ${MAX_IMPORT_ROWS} per import`);

  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const item of data) {
    const g = playniteGame.parse(item);
    const title = g.Name?.slice(0, 200);
    if (!title) {
      skipped++;
      continue;
    }
    const row: ImportRow = { title };
    if (g.Platform && g.Platform !== "Unknown") row.platform = normalizePlatform(g.Platform).slice(0, 60);
    if (g.Sources && g.Sources !== "Unknown") row.storefront = g.Sources.slice(0, 60);
    // Same range as file imports: 1950 to a few years ahead.
    const year = Number((g.ReleaseDate && parseDate(g.ReleaseDate))?.slice(0, 4) ?? 0);
    if (year >= 1950 && year <= new Date().getFullYear() + 5) row.releaseYear = year;
    const lastPlayed = g.LastPlayed && parseDate(g.LastPlayed);
    if (lastPlayed) row.lastPlayedOn = lastPlayed;
    if (g.UserScore !== undefined && g.UserScore > 0) row.rating = Math.min(10, Math.max(1, Math.round(g.UserScore / 10)));
    const steamId = String(g.SteamId ?? "");
    const appId = /^\d+$/.test(steamId) ? Number(steamId) : Number.NaN;
    if (Number.isSafeInteger(appId) && appId > 0) row.steamAppId = appId;
    // Playnite keeps playtime in seconds.
    if (g.Playtime !== undefined && g.Playtime >= 60) setPlaytime(row, Math.round(g.Playtime / 60));
    rows.push(row);
  }
  if (!rows.length) throw new ImportFileError("No games found in the file");
  const notice = skipped ? `${skipped} game${skipped === 1 ? "" : "s"} had no name and ${skipped === 1 ? "was" : "were"} skipped.` : null;
  return { rows, skipped, notice };
}
