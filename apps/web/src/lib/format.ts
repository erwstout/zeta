/** A date and time in the reader's locale, e.g. "Dec 20, 2026, 9:49 PM". */
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const dateFormat: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/**
 * "2026-12-19" → "Dec 19, 2026". A full timestamp (e.g. createdAt, in UTC)
 * is shown in the browser's time zone, so an evening add isn't dated tomorrow.
 */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  if (iso.length > 10) return new Date(iso).toLocaleDateString(undefined, dateFormat);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!ymd) return iso;
  return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3])).toLocaleDateString(undefined, dateFormat);
}

/** "1 game", "1,204 games". `many` is for words that don't just take an s. */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** A file size: "0 kB", "177 kB", "9.4 MB", "1.2 GB". In thousands, like phones and most file managers count. */
export function formatBytes(bytes: number) {
  const kb = Math.ceil(bytes / 1000);
  const [n, unit] = kb < 1000 ? [kb, "kilobyte"] : kb < 999_500 ? [kb / 1000, "megabyte"] : [kb / 1e6, "gigabyte"];
  return n.toLocaleString(undefined, { style: "unit", unit, maximumFractionDigits: unit !== "kilobyte" && n < 10 ? 1 : 0 });
}
