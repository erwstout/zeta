import { type ImportRow, MAX_IMPORT_ROWS, normalizePlatform, parseImportStatus } from "@zeta/shared";
import { ImportFileError, parseDate, setPlaytime } from "./csv.ts";

type Named = string | { Name?: unknown } | null | undefined;

/** Playnite writes some fields as names and some as objects with a Name. */
const nameOf = (v: Named): string | undefined => {
  const name = typeof v === "string" ? v : typeof v?.Name === "string" ? v.Name : undefined;
  return name?.trim() || undefined;
};

const firstName = (v: unknown): string | undefined => (Array.isArray(v) ? nameOf(v[0] as Named) : nameOf(v as Named));

const dateOf = (v: unknown) => (typeof v === "string" ? parseDate(v) : undefined);

/**
 * Reads a Playnite JSON export: an array of games, as written by the
 * playnite-json add-on (Name, Platform, Sources, Playtime in seconds,
 * LastPlayed, ReleaseDate, SteamId) or by tools that dump Playnite's own game
 * objects (Platforms, Source, CompletionStatus, LastActivity, UserScore, Notes).
 */
export function rowsFromPlayniteJson(text: string): { rows: ImportRow[]; skipped: number; notice: string | null } {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportFileError("This isn't valid JSON. Export it again from Playnite, or upload the CSV.");
  }
  const games = Array.isArray(data) ? data : (data as { Games?: unknown })?.Games;
  if (!Array.isArray(games)) throw new ImportFileError("Expected a list of games in the Playnite export");
  if (games.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Too many games: the most is ${MAX_IMPORT_ROWS} per import`);

  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const raw of games) {
    const g = (raw ?? {}) as Record<string, unknown>;
    const title = typeof g.Name === "string" ? g.Name.trim().slice(0, 200) : "";
    if (!title) {
      skipped++;
      continue;
    }
    const row: ImportRow = { title };
    const platform = firstName(g.Platform) ?? firstName(g.Platforms);
    if (platform && platform !== "Unknown") row.platform = normalizePlatform(platform).slice(0, 60);
    const store = firstName(g.Sources) ?? firstName(g.Source);
    if (store && store !== "Unknown") row.storefront = store.slice(0, 60);
    const status = nameOf(g.CompletionStatus as Named);
    if (status) {
      const parsed = parseImportStatus(status);
      if (parsed) row.status = parsed;
    }
    const released = dateOf(g.ReleaseDate) ?? (typeof g.ReleaseYear === "number" ? `${g.ReleaseYear}-01-01` : undefined);
    // Same range as file imports: 1950 to a few years ahead.
    const year = released ? Number(released.slice(0, 4)) : 0;
    if (year >= 1950 && year <= new Date().getFullYear() + 5) row.releaseYear = year;
    const lastPlayed = dateOf(g.LastPlayed) ?? dateOf(g.LastActivity);
    if (lastPlayed) row.lastPlayedOn = lastPlayed;
    if (typeof g.UserScore === "number" && g.UserScore > 0) row.rating = Math.min(10, Math.max(1, Math.round(g.UserScore / 10)));
    if (typeof g.Notes === "string" && g.Notes.trim()) row.notes = g.Notes.trim().slice(0, 10_000);
    const steamId = Number(g.SteamId ?? (/^steam$/i.test(row.storefront ?? "") ? g.GameId : undefined));
    if (Number.isSafeInteger(steamId) && steamId > 0) row.steamAppId = steamId;
    // Playnite keeps playtime in seconds.
    const seconds = Number(g.Playtime);
    if (Number.isFinite(seconds) && seconds >= 60) setPlaytime(row, Math.round(seconds / 60));
    rows.push(row);
  }
  if (!rows.length) throw new ImportFileError("No games found in the file");
  const notice = skipped ? `${skipped} game${skipped === 1 ? "" : "s"} had no name and ${skipped === 1 ? "was" : "were"} skipped.` : null;
  return { rows, skipped, notice };
}
