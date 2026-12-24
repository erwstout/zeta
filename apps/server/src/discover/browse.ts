import {
  type DiscoverBrowse,
  type DiscoverFacet,
  type DiscoverGenreFacet,
  type DiscoverPick,
  igdbKey,
  type Released,
  type ReleasedRange,
  releasedRanges,
  releasedYear,
} from "@zeta/shared";
import { providerImageUrl } from "../images.ts";

/** Discover's filters: release date and genre, over games already on the server. Pure: no database, no IGDB. */

/** Most backlog games a filtered view shows. */
const BROWSE_BACKLOG = 24;

/** A stored pick or pool game, as the screen shows it. */
export function storedPick(
  p: { igdbId: number; title: string; releaseYear: number | null; coverImageId: string | null; genres: string[]; summary: string | null; why: string },
  released: boolean,
): DiscoverPick {
  return {
    key: igdbKey(p.igdbId),
    igdbId: p.igdbId,
    entryId: null,
    title: p.title,
    releaseYear: p.releaseYear,
    coverUrl: providerImageUrl("cover", p.coverImageId),
    heroUrl: null,
    genres: p.genres,
    summary: p.summary,
    why: p.why,
    comingSoon: !released,
  };
}

/** A game a filtered view can show: a new pick or a backlog game. */
export interface BrowseItem {
  kind: "new" | "backlog";
  pick: DiscoverPick;
  /** Unix seconds, when known (for library games, only when the exact day is). */
  date: number | null;
  year: number | null;
  released: boolean;
}

const RANGE_YEARS: Record<Exclude<ReleasedRange, "coming-soon">, number> = { "past-year": 1, "past-2-years": 2, "past-5-years": 5 };

/**
 * Whether a game fits a release choice. "Past year" is the last 12 months
 * up to today. A library game with only a year counts when that
 * year overlaps the range.
 */
function matchesReleased(i: BrowseItem, r: Released | null, now: Date): boolean {
  if (r == null) return true;
  if (r === "coming-soon") return !i.released;
  if (!(r in RANGE_YEARS)) return i.year === Number(r);
  if (!i.released) return false;
  const years = RANGE_YEARS[r as keyof typeof RANGE_YEARS];
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - years);
  if (i.date != null) return i.date * 1000 >= since.getTime();
  return i.year != null && i.year >= since.getUTCFullYear();
}

export interface BrowseFilter {
  released: Released | null;
  genre: string | null;
  /** Most new games to return. */
  limit: number;
  /** Offer "Coming soon". */
  showUnreleased: boolean;
  now: Date;
}

/** The items that fit the filter, and how many each other choice would give. `items` come best fit first, new games before backlog. */
export function browseItems(
  items: BrowseItem[],
  { released, genre, limit, showUnreleased, now }: BrowseFilter,
): Pick<DiscoverBrowse, "released" | "genre" | "picks" | "total" | "backlog" | "backlogTotal" | "anyTime" | "ranges" | "years" | "genres"> {
  const byRelease = (r: Released | null) => (i: BrowseItem) => matchesReleased(i, r, now);
  const byGenre = (name: string | null) => (i: BrowseItem) => name == null || i.pick.genres.includes(name);
  const matching = items.filter(byRelease(released)).filter(byGenre(genre));
  const picks = matching.filter((i) => i.kind === "new").map((i) => i.pick);
  const backlog = matching.filter((i) => i.kind === "backlog").map((i) => i.pick);

  const inGenre = items.filter(byGenre(genre));
  const ranges: DiscoverFacet<ReleasedRange>[] = releasedRanges
    .filter((r) => showUnreleased || r !== "coming-soon")
    .map((r) => ({ value: r, count: inGenre.filter(byRelease(r)).length }));
  const years = new Map<number, number>();
  // Only years a filter can ask for.
  for (const i of inGenre) if (i.year != null && releasedYear.test(String(i.year))) years.set(i.year, (years.get(i.year) ?? 0) + 1);
  // Best fit comes first: a genre's first covers are its best picks.
  const genres = new Map<string, DiscoverGenreFacet>();
  for (const i of items.filter(byRelease(released))) {
    for (const name of new Set(i.pick.genres)) {
      const g = genres.get(name) ?? { value: name, count: 0, covers: [] };
      g.count++;
      if (g.covers.length < 3) g.covers.push({ title: i.pick.title, url: i.pick.coverUrl });
      genres.set(name, g);
    }
  }

  return {
    released,
    genre,
    picks: picks.slice(0, limit),
    total: picks.length,
    backlog: backlog.slice(0, BROWSE_BACKLOG),
    backlogTotal: backlog.length,
    anyTime: inGenre.length,
    ranges,
    years: [...years].sort((a, b) => b[0] - a[0]).map(([year, count]) => ({ value: String(year) as `${number}`, count })),
    genres: [...genres.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)),
  };
}
