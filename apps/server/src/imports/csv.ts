import {
  type ImportRow,
  type ImportSource,
  localIsoDate,
  MAX_IMPORT_ROWS,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  MAX_TITLE_LENGTH,
  normalizePlatform,
  parseImportStatus,
} from "@zeta/shared";
import { isFuture } from "../dates.ts";
import { AppError } from "../errors.ts";

/** A file the import can't read, with a message for the person. */
export class ImportFileError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

/**
 * Splits CSV text into rows of cells (RFC 4180: quoted cells may hold commas,
 * quotes as "" and line breaks). Also reads semicolon- or tab-separated files,
 * picked from the header line.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const delimiter = [",", ";", "\t"].reduce((best, d) => (count(firstLine, d) > count(firstLine, best) ? d : best), ",");

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  /** Inside quotes now. */
  let quoted = false;
  /** This cell was quoted: later quotes are text, never a new quoted section. */
  let wasQuoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
    wasQuoted = false;
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !wasQuoted && cell.trim() === "") {
      // A quote opens a field, also after spaces (`a, "b,c"`), which are dropped.
      quoted = true;
      wasQuoted = true;
      cell = "";
    } else if (ch === delimiter) endCell();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endCell();
      rows.push(row);
      row = [];
    } else if (!(wasQuoted && (ch === " " || ch === "\t"))) cell += ch;
  }
  if (quoted) throw new ImportFileError("The file has a quote that never closes");
  if (cell !== "" || row.length) {
    endCell();
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const count = (s: string, ch: string) => s.split(ch).length - 1;

const playniteOnlyStoreNames = ["source", "sources", "library"];

/** Header names each field is read from (lowercase, letters and digits only). */
const columns = {
  title: ["title", "game", "name", "gametitle", "gamename"],
  releaseYear: ["year", "yearreleased", "releaseyear", "released", "releasedate"],
  platform: ["platform", "platforms", "system", "console", "playedon"],
  status: ["status", "state", "list", "playstatus", "completionstatus"],
  rating: ["rating", "score", "stars", "myrating", "userrating", "userscore"],
  storefront: ["store", "storefront", "source", "sources", "library"],
  notes: ["notes", "note", "review", "comment", "comments"],
  startedOn: ["started", "startdate", "datestarted", "startedon"],
  finishedOn: ["finished", "finishdate", "datefinished", "finishedon", "completed", "completedon", "datecompleted", "datebeaten"],
  datePlayed: ["dateplayed"],
  lastPlayed: ["lastplayed", "lastactivity"],
  steamAppId: ["steamappid", "appid"],
  /** Playnite's store id: the Steam app id for Steam games. */
  gameId: ["gameid"],
  /** Playtime: "Time Played" is seconds in Playnite exports, else hours. */
  playtime: ["timeplayed", "playtime"],
  minutesPlayed: ["minutesplayed", "playtimeminutes"],
  hoursPlayed: ["hoursplayed", "playtimehours", "hours"],
} as const;

type Field = keyof typeof columns;

const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A date as YYYY-MM-DD, from ISO dates/timestamps or a written date ("Dec 5, 2024"). */
export function parseDate(value: string): string | undefined {
  const v = value.trim();
  const iso = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const [, y, m = "", d = ""] = iso;
    const out = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
    return isRealDate(out) ? out : undefined;
  }
  // Only dates with a month name ("Dec 5, 2024", "5 December 2024"):
  // 03/04/2024 could be March or April, so it is skipped.
  if (
    !/^(\d{1,2}\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(st|nd|rd|th)?,?\s+\d{4}$|^\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}$/i.test(
      v,
    )
  ) {
    return undefined;
  }
  const t = Date.parse(v.replace(/(\d)(st|nd|rd|th)\b/i, "$1"));
  if (Number.isNaN(t)) return undefined;
  const date = new Date(t);
  // "Feb 30, 2024" is read as March 1: no such day, like 2024-02-30 above.
  return date.getDate() === Number.parseInt(v.match(/\d+/)?.[0] ?? "", 10) ? localIsoDate(date) : undefined;
}

const isRealDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/**
 * A date as Playnite's CSV writes it: in the Windows date format, e.g.
 * "12/5/2024 3:12:00 PM" (US) or "05.12.2024 15:12" (Germany). Dotted dates
 * are always day.month. For slashes and dashes the order is picked once per
 * file by `dayFirst` (see `slashDatesDayFirst`). Only used for "last played".
 */
function parseLocalDate(value: string, dayFirst = false): string | undefined {
  const m = value.trim().match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})\b/);
  if (!m) return undefined;
  const [a, b] = [Number(m[1]), Number(m[3])];
  const [month, day] = dayFirst || m[2] === "." ? [b, a] : [a, b];
  const iso = `${m[4]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isRealDate(iso) ? iso : undefined;
}

/** A file is day/month when any of its slash or dash dates (Last Played, Release Date) starts with a number over 12. */
function slashDatesDayFirst(values: string[]): boolean {
  return values.some((v) => {
    const m = v.trim().match(/^(\d{1,2})[/-]\d{1,2}[/-]\d{4}\b/);
    return !!m && Number(m[1]) > 12;
  });
}

/** A day I started or finished a game. One in the future is a typo, and is left out. */
function parsePastDate(value: string): string | undefined {
  const date = parseDate(value);
  return date && !isFuture(date) ? date : undefined;
}

/** "4,5" → "4.5", as files from much of Europe write it. "1,234" stays: that's more likely a thousand. */
const decimalPoint = (value: string) => value.replace(/(\d),(\d{1,2})(?!\d)/, "$1.$2");

/**
 * Playtime in minutes. Numbers are in `unit` ("seconds", "minutes" or
 * "hours"); "12:30" or "12:30:00" is hours:minutes(:seconds); "12h 30m" works too.
 */
function parsePlaytime(value: string, unit: "seconds" | "minutes" | "hours"): number | undefined {
  const v = decimalPoint(value.trim().toLowerCase());
  if (!v) return undefined;
  let minutes: number | undefined;
  const clock = v.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  const words = v.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/);
  if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2]) + Number(clock[3] ?? 0) / 60;
  else if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    minutes = unit === "seconds" ? n / 60 : unit === "hours" ? n * 60 : n;
  } else if (words && (words[1] || words[2])) minutes = Number(words[1] ?? 0) * 60 + Number(words[2] ?? 0);
  if (minutes === undefined || !Number.isFinite(minutes)) return undefined;
  const rounded = Math.round(minutes);
  return rounded > 0 && rounded < 10_000_000 ? rounded : undefined;
}

/**
 * Ratings in a file are on one scale: 0–5 stars (halves allowed), 0–10 or
 * 0–100, picked from the biggest value in the file. Out: half stars 1–10.
 */
function ratingScale(values: number[]): number {
  const max = Math.max(0, ...values);
  return max > 10 ? 10 : max > 5 ? 1 : 2;
}

/**
 * Reads games from a CSV with a header row. Only a title column is needed;
 * status, rating, platform, store, playtime, dates, notes and a Steam app id
 * are read when present. Works with Backloggd-style exports ("Game",
 * "Rating", "Status") and Playnite's Library Exporter Advanced ("Name",
 * "Completion Status", "Time Played" in seconds, "Source", "Game ID").
 */
export function rowsFromCsv(text: string, source: ImportSource = "csv"): { rows: ImportRow[]; notice: string | null } {
  const [header, ...lines] = parseCsv(text);
  if (!header) throw new ImportFileError("The file is empty");
  const keys = header.map(headerKey);
  const index = {} as Record<Field, number>;
  for (const field of Object.keys(columns) as Field[]) {
    let names: readonly string[] = columns[field];
    // Elsewhere "Source" or "Library" often means something else ("Physical", "Game Pass").
    if (field === "storefront" && source !== "playnite") names = names.filter((n) => !playniteOnlyStoreNames.includes(n));
    index[field] = keys.findIndex((k) => names.includes(k));
  }
  if (index.title < 0) throw new ImportFileError("No title column found. Name one column “Title” or “Game”.");
  if (lines.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Too many games: the most is ${MAX_IMPORT_ROWS} per import`);

  const get = (line: string[], field: Field) => (index[field] >= 0 ? (line[index[field]] ?? "").trim() : "");
  const ratingOf = (line: string[]) => Number.parseFloat(decimalPoint(get(line, "rating")));
  const ratings = lines.map(ratingOf).filter((n) => Number.isFinite(n));
  // Playnite scores are always 0–100.
  const scale = source === "playnite" ? 10 : ratingScale(ratings);
  // Release Date uses the same Windows format and is filled for most games: more samples.
  const dayFirst = source === "playnite" && slashDatesDayFirst(lines.flatMap((l) => [get(l, "lastPlayed"), get(l, "releaseYear")]));

  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const line of lines) {
    const title = get(line, "title").slice(0, MAX_TITLE_LENGTH);
    if (!title) {
      skipped++;
      continue;
    }
    const row: ImportRow = { title };
    const year = Number(get(line, "releaseYear").match(/\b(19[5-9]\d|20\d{2})\b/)?.[1]);
    if (isPlausibleYear(year)) row.releaseYear = year;
    const platform = get(line, "platform").split(/[,;|]/)[0]?.trim();
    if (platform) row.platform = normalizePlatform(platform).slice(0, MAX_NAME_LENGTH);
    const status = parseImportStatus(get(line, "status"), source);
    if (status) row.status = status;
    const rating = ratingOf(line);
    if (Number.isFinite(rating) && rating > 0) row.rating = toHalfStars(scale === 10 ? rating / 10 : rating * scale);
    const notes = get(line, "notes");
    if (notes) row.notes = notes.slice(0, MAX_NOTES_LENGTH);
    const started = parsePastDate(get(line, "startedOn"));
    if (started) row.startedOn = started;
    const finishedCell = get(line, "finishedOn");
    const finished = parsePastDate(finishedCell);
    if (finished) row.finishedOn = finished;
    // Some trackers have a yes/no "Completed" column.
    else if (!row.status && /^(yes|y|true|x|1)$/i.test(finishedCell)) row.status = "completed";
    // Backloggd's "Date Played" (other trackers: "Last Played"): the finish
    // date for finished games, else the start. Playnite keeps Last Played
    // for its playtime session instead.
    const played = parsePastDate(get(line, "datePlayed")) ?? (source === "playnite" ? undefined : parsePastDate(get(line, "lastPlayed")));
    if (played) {
      if (row.status === "completed" || row.status === "dropped") row.finishedOn ??= played;
      else row.startedOn ??= played;
    }
    if (row.startedOn && row.finishedOn && row.finishedOn < row.startedOn) delete row.startedOn;
    const store = get(line, "storefront").split(/[,;|]/)[0]?.trim();
    if (store) row.storefront = store.slice(0, MAX_NAME_LENGTH);
    const lastPlayedCell = get(line, "lastPlayed");
    const lastPlayed = parseDate(lastPlayedCell) ?? (source === "playnite" ? parseLocalDate(lastPlayedCell, dayFirst) : undefined);
    if (lastPlayed) row.lastPlayedOn = lastPlayed;
    const steamId = get(line, "steamAppId") || (/^steam$/i.test(row.storefront ?? "") ? get(line, "gameId") : "");
    const appId = parseSteamAppId(steamId);
    if (appId) row.steamAppId = appId;
    const playtime =
      parsePlaytime(get(line, "playtime"), source === "playnite" ? "seconds" : "hours") ??
      parsePlaytime(get(line, "minutesPlayed"), "minutes") ??
      parsePlaytime(get(line, "hoursPlayed"), "hours");
    if (playtime) setPlaytime(row, playtime);
    rows.push(row);
  }
  if (!rows.length) throw new ImportFileError("No games found in the file");
  const notes: string[] = [];
  if (ratings.length) notes.push(`Ratings read as ${scale === 2 ? "0–5 stars" : scale === 1 ? "out of 10" : "out of 100"}.`);
  if (skipped) notes.push(`${skipped} row${skipped === 1 ? "" : "s"} had no title and ${skipped === 1 ? "was" : "were"} skipped.`);
  return { rows, notice: notes.join(" ") || null };
}

/** A Steam app id from a cell or field, or undefined when it isn't one. */
export function parseSteamAppId(value: string): number | undefined {
  const id = /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

/** A release year a file can have: 1950 to a few years ahead (announced games); later is a typo. */
export const isPlausibleYear = (year: number) => year >= 1950 && year <= new Date().getFullYear() + 5;

/** A rating on ZETA's scale: whole half stars, 1 to 10. */
export const toHalfStars = (value: number) => Math.min(10, Math.max(1, Math.round(value)));

/** Steam games keep playtime as Steam playtime (as a Steam import would); others as tracked playtime. */
export function setPlaytime(row: ImportRow, minutes: number) {
  if (row.steamAppId != null) row.steamMinutes = minutes;
  else row.minutesPlayed = minutes;
}
