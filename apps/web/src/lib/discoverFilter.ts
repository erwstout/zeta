import { isReleasedRange, type Released, type ReleasedRange, releasedSchema, z } from "@zeta/shared";
import { optionalParam, textParam } from "./search.ts";

/** Discover's filters, as they sit in the URL: /discover?released=past-year&genre=Shooter. */
const discoverSearchSchema = z.object({
  // TanStack parses ?released=2012 as a number.
  released: optionalParam(z.preprocess((r) => (typeof r === "number" ? String(r) : r), releasedSchema)),
  genre: textParam(80, true),
});
export type DiscoverSearch = z.infer<typeof discoverSearchSchema>;

export const validateDiscoverSearch = (search: Record<string, unknown>): DiscoverSearch => discoverSearchSchema.parse(search);

export const rangeLabels: Record<ReleasedRange, string> = {
  "past-year": "Past year",
  "past-2-years": "Past 2 years",
  "past-5-years": "Past 5 years",
  "coming-soon": "Coming soon",
};

/** "Past 2 years", or the year itself. */
export const releasedLabel = (r: Released) => (isReleasedRange(r) ? rangeLabels[r] : r);

/** "Role-playing (RPG)" → "Role-playing". */
export const genreLabel = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, "").trim() || name;

/** For the count line: "released in the past 2 years", "released in 2012", "coming soon". */
export function releasedPhrase(r: Released): string {
  if (r === "coming-soon") return "Coming soon";
  if (isReleasedRange(r)) return `Released in the ${rangeLabels[r].toLowerCase()}`;
  return `Released in ${r}`;
}
