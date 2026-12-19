import { type ImportRow, MAX_IMPORT_ROWS, normalizePlatform, parseImportStatus } from "@zeta/shared";

/** A file the import can't read, with a message for the person. */
export class ImportFileError extends Error {}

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

/** Header names each field is read from (lowercase, letters and digits only). */
const columns = {
  title: ["title", "game", "name", "gametitle", "gamename"],
  releaseYear: ["year", "yearreleased", "releaseyear", "released", "releasedate"],
  platform: ["platform", "platforms", "system", "console", "playedon"],
  status: ["status", "state", "list", "playstatus"],
  rating: ["rating", "score", "stars", "myrating", "userrating"],
  notes: ["notes", "note", "review", "comment", "comments"],
  startedOn: ["started", "startdate", "datestarted", "startedon"],
  finishedOn: ["finished", "finishdate", "datefinished", "finishedon", "completed", "completedon", "datecompleted", "datebeaten"],
  datePlayed: ["dateplayed", "lastplayed"],
  steamAppId: ["steamappid", "appid"],
} as const;

type Field = keyof typeof columns;

const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A date as YYYY-MM-DD, from ISO dates/timestamps or a written date ("Dec 5, 2024"). */
export function parseDate(value: string): string | undefined {
  const v = value.trim();
  const iso = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const [, y, m, d] = iso;
    const out = `${y}-${m!.padStart(2, "0")}-${d!.padStart(2, "0")}`;
    return isRealDate(out) ? out : undefined;
  }
  // Only dates with a month name ("Dec 5, 2024", "5 December 2024"):
  // 03/04/2024 could be March or April, so it is skipped.
  if (!/^(\d{1,2}\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(st|nd|rd|th)?,?\s+\d{4}$|^\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}$/i.test(v)) {
    return undefined;
  }
  const t = Date.parse(v.replace(/(\d)(st|nd|rd|th)\b/i, "$1"));
  if (Number.isNaN(t)) return undefined;
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const isRealDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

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
 * status, rating, platform, dates, notes and a Steam app id are read when
 * present. Works with Backloggd-style exports ("Game", "Rating", "Status").
 */
export function rowsFromCsv(text: string): { rows: ImportRow[]; skipped: number; notice: string | null } {
  const [header, ...lines] = parseCsv(text);
  if (!header) throw new ImportFileError("The file is empty");
  const keys = header.map(headerKey);
  const index = {} as Record<Field, number>;
  for (const field of Object.keys(columns) as Field[]) {
    index[field] = keys.findIndex((k) => (columns[field] as readonly string[]).includes(k));
  }
  if (index.title < 0) throw new ImportFileError("No title column found. Name one column “Title” or “Game”.");
  if (lines.length > MAX_IMPORT_ROWS) throw new ImportFileError(`Too many games: the most is ${MAX_IMPORT_ROWS} per import`);

  const get = (line: string[], field: Field) => (index[field] >= 0 ? (line[index[field]] ?? "").trim() : "");
  const ratings = lines.map((l) => Number.parseFloat(get(l, "rating"))).filter((n) => Number.isFinite(n));
  const scale = ratingScale(ratings);
  // Announced games can be a few years out; later is a typo.
  const maxYear = new Date().getFullYear() + 5;

  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const line of lines) {
    const title = get(line, "title").slice(0, 200);
    if (!title) {
      skipped++;
      continue;
    }
    const row: ImportRow = { title };
    const year = Number(get(line, "releaseYear").match(/\b(19[5-9]\d|20\d{2})\b/)?.[1]);
    if (year && year <= maxYear) row.releaseYear = year;
    const platform = get(line, "platform").split(/[,;|]/)[0]?.trim();
    if (platform) row.platform = normalizePlatform(platform).slice(0, 60);
    const status = parseImportStatus(get(line, "status"));
    if (status) row.status = status;
    const rating = Number.parseFloat(get(line, "rating"));
    if (Number.isFinite(rating) && rating > 0) {
      const half = scale === 10 ? Math.round(rating / 10) : Math.round(rating * scale);
      row.rating = Math.min(10, Math.max(1, half));
    }
    const notes = get(line, "notes");
    if (notes) row.notes = notes.slice(0, 10_000);
    const started = parseDate(get(line, "startedOn"));
    if (started) row.startedOn = started;
    const finishedCell = get(line, "finishedOn");
    const finished = parseDate(finishedCell);
    if (finished) row.finishedOn = finished;
    // Some trackers have a yes/no "Completed" column.
    else if (!row.status && /^(yes|y|true|x|1)$/i.test(finishedCell)) row.status = "completed";
    // Backloggd's "Date Played": the finish date for finished games, else the start.
    const played = parseDate(get(line, "datePlayed"));
    if (played) {
      if (row.status === "completed" || row.status === "dropped") row.finishedOn ??= played;
      else row.startedOn ??= played;
    }
    if (row.startedOn && row.finishedOn && row.finishedOn < row.startedOn) delete row.startedOn;
    const appId = Number(get(line, "steamAppId"));
    if (Number.isSafeInteger(appId) && appId > 0) row.steamAppId = appId;
    rows.push(row);
  }
  if (!rows.length) throw new ImportFileError("No games found in the file");
  const notes: string[] = [];
  if (ratings.length) notes.push(`Ratings read as ${scale === 2 ? "0–5 stars" : scale === 1 ? "out of 10" : "out of 100"}.`);
  if (skipped) notes.push(`${skipped} row${skipped === 1 ? "" : "s"} had no title and ${skipped === 1 ? "was" : "were"} skipped.`);
  return { rows, skipped, notice: notes.join(" ") || null };
}
