/**
 * The standard spelling of a time zone name ("america/new_york" → "America/New_York"),
 * or null when it isn't one this runtime knows. Fixed offsets ("+05:00") are
 * refused: they ignore clock changes, and the TZ variable reads their sign backwards.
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
