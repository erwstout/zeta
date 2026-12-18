/** 1430 → "23h 50m", 45 → "45m", 120 → "2h". */
export function formatMinutes(total: number) {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
