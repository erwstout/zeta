import { type Released, type ReleasedRange, releasedRanges } from "@zeta/shared";

/** Discover's filters, as they sit in the URL: /discover?released=past-year&genre=Shooter. */
export interface DiscoverSearch {
  released?: Released;
  genre?: string;
}

const YEAR = /^(19[5-9][0-9]|2[0-9]{3})$/;

export function validateDiscoverSearch(search: Record<string, unknown>): DiscoverSearch {
  const r = search.released;
  // TanStack parses ?released=2012 as a number.
  const released = typeof r === "number" ? String(r) : r;
  const genre = typeof search.genre === "string" && search.genre.trim() ? search.genre.trim().slice(0, 80) : undefined;
  return {
    released:
      typeof released === "string" && ((releasedRanges as readonly string[]).includes(released) || YEAR.test(released))
        ? (released as Released)
        : undefined,
    genre,
  };
}

export const rangeLabels: Record<ReleasedRange, string> = {
  "past-year": "Past year",
  "past-2-years": "Past 2 years",
  "past-5-years": "Past 5 years",
  "coming-soon": "Coming soon",
};

/** "Past 2 years", or the year itself. */
export const releasedLabel = (r: Released) => (r in rangeLabels ? rangeLabels[r as ReleasedRange] : r);

/** "Role-playing (RPG)" → "Role-playing". */
export const genreLabel = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").trim() || name;

/** For the count line: "released in the past 2 years", "released in 2012", "coming soon". */
export function releasedPhrase(r: Released): string {
  if (r === "coming-soon") return "Coming soon";
  if (r in rangeLabels) return `Released in the ${rangeLabels[r as ReleasedRange].toLowerCase()}`;
  return `Released in ${r}`;
}
