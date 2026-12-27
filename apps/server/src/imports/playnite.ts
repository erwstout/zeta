import { type ImportRow, MAX_IMPORT_ROWS, MAX_NAME_LENGTH, MAX_TITLE_LENGTH, normalizePlatform, z } from "@zeta/shared";
import { parseJson } from "../json.ts";
import { ImportFileError, isPlausibleYear, parseDate, parseSteamAppId, setPlaytime, toHalfStars } from "./csv.ts";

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
export function rowsFromPlayniteJson(raw: string): { rows: ImportRow[]; notice: string | null } {
  const data = parseJson(raw.replace(/^\uFEFF/, ""));
  if (data === undefined) throw new ImportFileError("This isn't valid JSON. Export it again from Playnite, or upload the CSV.");
  if (!Array.isArray(data)) throw new ImportFileError("Expected a list of games in the Playnite export");
  if (data.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Too many games: the most is ${MAX_IMPORT_ROWS} per import`);

  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const item of data) {
    const g = playniteGame.parse(item);
    const title = g.Name?.slice(0, MAX_TITLE_LENGTH);
    if (!title) {
      skipped++;
      continue;
    }
    const row: ImportRow = { title };
    if (g.Platform && g.Platform !== "Unknown") row.platform = normalizePlatform(g.Platform).slice(0, MAX_NAME_LENGTH);
    if (g.Sources && g.Sources !== "Unknown") row.storefront = g.Sources.slice(0, MAX_NAME_LENGTH);
    const year = Number((g.ReleaseDate && parseDate(g.ReleaseDate))?.slice(0, 4) ?? 0);
    if (isPlausibleYear(year)) row.releaseYear = year;
    const lastPlayed = g.LastPlayed && parseDate(g.LastPlayed);
    if (lastPlayed) row.lastPlayedOn = lastPlayed;
    if (g.UserScore !== undefined && g.UserScore > 0) row.rating = toHalfStars(g.UserScore / 10);
    const appId = parseSteamAppId(String(g.SteamId ?? ""));
    if (appId) row.steamAppId = appId;
    // Playnite keeps playtime in seconds.
    if (g.Playtime !== undefined && g.Playtime >= 60) setPlaytime(row, Math.round(g.Playtime / 60));
    rows.push(row);
  }
  if (!rows.length) throw new ImportFileError("No games found in the file");
  const notice = skipped ? `${skipped} game${skipped === 1 ? "" : "s"} had no name and ${skipped === 1 ? "was" : "were"} skipped.` : null;
  return { rows, notice };
}
