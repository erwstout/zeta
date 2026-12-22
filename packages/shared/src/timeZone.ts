/**
 * The standard spelling of a time zone name ("america/new_york" → "America/New_York"),
 * or null when it isn't one this runtime knows. Bare offsets ("+05:00")
 * are refused: the TZ variable reads their sign backwards. Named ones ("Etc/GMT+5") work.
 */
export function canonicalTimeZone(name: string | undefined): string | null {
  if (!name || !/^[a-z]/i.test(name)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** The time zone this runtime is in: the browser's device, or the server. UTC when it can't tell. */
export const localTimeZone = (): string => canonicalTimeZone(new Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC";
