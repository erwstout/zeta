/**
 * Typed hours as minutes: "1.5" → 90, and "1,5" too (phone keypads type the
 * local decimal mark). Null when it isn't a number of hours above zero.
 */
export function parseHours(text: string): number | null {
  const hours = Number(text.replace(",", "."));
  const minutes = Math.round(hours * 60);
  return text.trim() !== "" && Number.isFinite(minutes) && minutes >= 1 ? minutes : null;
}

/** Minutes as hours to type over, to two places: 90 → "1.5". Empty for none. */
export const hoursText = (minutes: number) => (minutes > 0 ? String(+(minutes / 60).toFixed(2)) : "");

/** 1430 → "23h 50m", 45 → "45m", 120 → "2h". */
export function formatMinutes(total: number) {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
