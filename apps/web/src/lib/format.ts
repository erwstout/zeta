/** A date and time in the reader's locale, e.g. "Dec 20, 2026, 9:49 PM". */
export const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A date in the reader's locale, e.g. "Dec 20, 2026". */
export const dateOnly = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
