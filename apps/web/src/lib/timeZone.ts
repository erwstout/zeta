/** "America/Argentina/Buenos_Aires" → "Argentina, Buenos Aires". */
export const timeZoneCity = (timeZone: string) => timeZone.slice(timeZone.indexOf("/") + 1).replaceAll("_", " ").replaceAll("/", ", ");

const regionOf = (timeZone: string) => (timeZone.includes("/") ? timeZone.slice(0, timeZone.indexOf("/")) : "Other");

/** Every time zone this browser knows, by region. `current` is always in it, also when only the server knows it. */
export function timeZoneGroups(current: string) {
  const regions = new Map<string, { value: string; label: string }[]>();
  for (const value of [...new Set([...Intl.supportedValuesOf("timeZone"), "UTC", current])].sort()) {
    const region = regionOf(value);
    regions.set(region, [...(regions.get(region) ?? []), { value, label: timeZoneCity(value) }]);
  }
  return [...regions].map(([label, options]) => ({ label, options }));
}

/** The time there now, e.g. "Tue 6:45 PM". Null for a zone this browser doesn't know. */
export function timeIn(timeZone: string, now = new Date()): string | null {
  try {
    return now.toLocaleString(undefined, { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return null;
  }
}
