/** A date as YYYY-MM-DD in the local time zone (the server's, see its timeZone.ts, or the browser's). */
export const localIsoDate = (d: Date = new Date()): string =>
  [String(d.getFullYear()).padStart(4, "0"), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");

/** YYYY-MM-DD for `n` days before today, in the local time zone. */
export function daysAgoIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localIsoDate(d);
}

/** A YYYY-MM-DD date moved by `days` (negative = back). Calendar math, so no time zone or clock change shifts it. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
