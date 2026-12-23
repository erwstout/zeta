import { canonicalTimeZone } from "@zeta/shared";

/** Browsers list some cities under old names (the time zone database never drops one). Show today's. */
const RENAMED: Record<string, string> = {
  Asmera: "Asmara",
  Calcutta: "Kolkata",
  "Coral Harbour": "Atikokan",
  Enderbury: "Kanton",
  Faeroe: "Faroe",
  Godthab: "Nuuk",
  Katmandu: "Kathmandu",
  Kiev: "Kyiv",
  Ponape: "Pohnpei",
  Rangoon: "Yangon",
  Saigon: "Ho Chi Minh City",
  "Ho Chi Minh": "Ho Chi Minh City",
  Truk: "Chuuk",
};

/** "America/Argentina/Buenos_Aires" → "Argentina, Buenos Aires". */
export function timeZoneCity(timeZone: string): string {
  const name = timeZone
    .slice(timeZone.indexOf("/") + 1)
    .replaceAll("_", " ")
    .replaceAll("/", ", ");
  return RENAMED[name] ?? name;
}

/**
 * A zone in this browser's own spelling, so it can be compared with the
 * device's and found in the list: the server may say Asia/Calcutta where the
 * browser says Asia/Kolkata. A zone only the server knows stays as it is.
 */
export const browserTimeZone = (timeZone: string) => canonicalTimeZone(timeZone) ?? timeZone;

const regionOf = (timeZone: string) => (timeZone.includes("/") ? timeZone.slice(0, timeZone.indexOf("/")) : "Other");

/** Every time zone this browser knows, by region. `current` is always in it, also when only the server knows it. */
export function timeZoneGroups(current: string) {
  const regions = new Map<string, { value: string; label: string }[]>();
  for (const value of [...new Set([...Intl.supportedValuesOf("timeZone"), "UTC", current])].sort()) {
    const region = regionOf(value);
    regions.set(region, [...(regions.get(region) ?? []), { value, label: timeZoneCity(value) }]);
  }
  return [...regions].map(([label, options]) => ({ label, options: options.sort((a, b) => a.label.localeCompare(b.label)) }));
}

/** The time there now, e.g. "Tue 6:45 PM". Null for a zone this browser doesn't know. */
export function timeIn(timeZone: string, now = new Date()): string | null {
  try {
    return now.toLocaleString(undefined, { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" });
  } catch {
    return null;
  }
}
