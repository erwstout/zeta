/** A date as YYYY-MM-DD in the local time zone (the server's TZ, or the browser's). */
export const localIsoDate = (d: Date = new Date()): string => d.toLocaleDateString("en-CA");

/** YYYY-MM-DD for `n` days before today, in the local time zone. */
export function daysAgoIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localIsoDate(d);
}
