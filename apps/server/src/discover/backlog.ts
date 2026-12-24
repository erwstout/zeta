import { createHash } from "node:crypto";
import { type DiscoverPick, entryKey, localIsoDate, type PickKey } from "@zeta/shared";
import { imageUrl } from "../images.ts";
import { DAY } from "../time.ts";
import type { LibraryRow } from "./library.ts";
import { featuresOf, monthYear, type Profile, tasteScore, topLikes, ttbLabel } from "./score.ts";

/** Picks from my own backlog: worked out on each request, from local data only. */

/** How many games the backlog row shows. */
const ROW_SIZE = 12;
/** Each day's games of a kind are drawn from its best this many, so the row changes but the picks stay good. */
const DRAW_FROM = 30;
/** "Short and sweet": time to beat at most this, in minutes. */
const SHORT_MINUTES = 10 * 60;
/** "Forgotten gems": in the backlog at least this long. */
const FORGOTTEN_DAYS = 30;

/** Backlog games that can be picked: not queued already, not hidden. */
const waitingGames = (library: LibraryRow[], hidden: ReadonlySet<PickKey>) =>
  library.filter((g) => g.status === "backlog" && !g.queued && !hidden.has(entryKey(g.entryId)));

const isForgotten = (g: LibraryRow, now: Date) => Date.parse(g.createdAt) <= now.getTime() - FORGOTTEN_DAYS * DAY;
const backlogSince = (g: LibraryRow) => `In your backlog since ${monthYear(g.createdAt)}`;

const tasteOf = (g: LibraryRow, profile: Profile) => tasteScore(featuresOf(g.meta, g.genres), profile);
/** What a game says for itself: how long it takes, else that I own it. */
function plainWhy(g: LibraryRow, now: Date): string {
  if (g.ttbMinutes != null && g.ttbMinutes > 0) return ttbLabel(g.ttbMinutes);
  return isForgotten(g, now) ? backlogSince(g) : "In your backlog";
}

/** Why a game is in the backlog row: it's short, it fits my taste (any length), or it has waited long. */
type Kind = "short" | "match" | "forgotten";
const kinds: Kind[] = ["short", "match", "forgotten"];

interface Drawn {
  entryId: number;
  kind: Kind;
}

/** The games each day's row is drawn from, per kind. A game can be in more than one. */
function drawPools(waiting: LibraryRow[], profile: Profile, now: Date): Record<Kind, number[]> {
  const byTaste = waiting.map((g) => ({ g, taste: tasteOf(g, profile) })).sort((a, b) => b.taste - a.taste || a.g.entryId - b.g.entryId);
  const isShort = (g: LibraryRow) => g.ttbMinutes != null && g.ttbMinutes > 0 && g.ttbMinutes <= SHORT_MINUTES;
  const best = (games: LibraryRow[]) => games.slice(0, DRAW_FROM).map((g) => g.entryId);
  return {
    short: best(byTaste.filter(({ g }) => isShort(g)).map(({ g }) => g)),
    match: best(byTaste.filter(({ taste }) => taste > 0).map(({ g }) => g)),
    forgotten: best(waiting.filter((g) => isForgotten(g, now)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.entryId - b.entryId)),
  };
}

/** The ids in an order that looks random, but is always the same for the same seed. */
function shuffled<T extends { entryId: number }>(items: T[], seed: string): T[] {
  const rank = (id: number) => createHash("sha256").update(`${seed}:${id}`).digest("hex");
  return items
    .map((item) => ({ item, at: rank(item.entryId) }))
    .sort((a, b) => (a.at < b.at ? -1 : 1))
    .map(({ item }) => item);
}

/**
 * The backlog row: games I own and haven't started, not already queued. Short
 * ones, ones that fit my taste at any length, and ones that have waited
 * longest, drawn anew each day (in ZETA's time zone) and mixed together.
 *
 * The day's draw is remembered, so rating or adding a game doesn't reshuffle
 * the row. It is kept in memory only: a restart draws again with the same
 * seed, which gives the same row unless the library changed since.
 */
export class BacklogRow {
  private day = "";
  /** One per place in the row: the game drawn for it, then its stand-ins. The first one still waiting shows, so an undone hide gets its place back. */
  private places: Drawn[][] = [];

  picks(library: LibraryRow[], profile: Profile, hidden: ReadonlySet<PickKey>, now: Date): DiscoverPick[] {
    const day = localIsoDate(now);
    if (day !== this.day) {
      this.day = day;
      this.places = [];
    }
    const waiting = new Map(waitingGames(library, hidden).map((g) => [g.entryId, g]));
    const showing = (place: Drawn[]) => place.find((d) => waiting.has(d.entryId));
    if (this.places.length < ROW_SIZE || !this.places.every(showing)) this.fill([...waiting.values()], profile, now, showing);
    return this.places.flatMap((place) => {
      const drawn = showing(place);
      const g = drawn && waiting.get(drawn.entryId);
      return g ? [backlogPick(g, rowWhy(g, drawn.kind, profile, now))] : [];
    });
  }

  /** Draws a stand-in for each place whose game is gone, then new places up to a full row. */
  private fill(waiting: LibraryRow[], profile: Profile, now: Date, showing: (place: Drawn[]) => Drawn | undefined): void {
    const used = new Set(this.places.flat().map((d) => d.entryId));
    const pools = drawPools(waiting, profile, now);
    const draws = new Map(
      kinds.map((kind) => [
        kind,
        shuffled(
          pools[kind].map((entryId) => ({ entryId, kind })),
          `${this.day}:draw`,
        ),
      ]),
    );
    const draw = (kind: Kind): Drawn | undefined => {
      const next = draws.get(kind)?.find((d) => !used.has(d.entryId));
      if (next) used.add(next.entryId);
      return next;
    };

    for (const place of this.places) {
      if (showing(place)) continue;
      // The same kind if there is one, so the mix holds through the day.
      const kind = place[0]?.kind;
      const next = (kind && draw(kind)) ?? draw("short") ?? draw("match") ?? draw("forgotten");
      if (next) place.push(next);
    }

    // An even share of each kind, and more of the others when one runs out.
    const added: Drawn[] = [];
    const room = ROW_SIZE - this.places.length;
    for (let left = true; left && added.length < room; ) {
      left = false;
      for (const kind of kinds) {
        const next = added.length < room ? draw(kind) : undefined;
        if (!next) continue;
        added.push(next);
        left = true;
      }
    }
    // Another seed than the draw's: that order would put a kind with few games to draw from last.
    this.places.push(...shuffled(added, `${this.day}:order`).map((d) => [d]));
  }
}

/** Why a game is in the row, from its data now. */
function rowWhy(g: LibraryRow, kind: Kind, profile: Profile, now: Date): string {
  if (kind === "forgotten") return backlogSince(g);
  if (kind === "match") {
    // Games added by hand have no IGDB details, only genre names.
    const genres = g.meta?.genres.length ? g.meta.genres : g.genres.map((name) => ({ name }));
    const likes = topLikes({ genres, themes: g.meta?.themes ?? [] }, profile);
    if (likes.length) return `You like ${likes.join(" and ")}`;
  }
  return plainWhy(g, now);
}

/** Every backlog game that can be picked, best fit first: what a filtered view searches. */
export function backlogByTaste(library: LibraryRow[], profile: Profile, hidden: ReadonlySet<PickKey>, now: Date): DiscoverPick[] {
  return waitingGames(library, hidden)
    .map((g) => ({ g, taste: tasteOf(g, profile) }))
    .sort((a, b) => b.taste - a.taste || a.g.entryId - b.g.entryId)
    .map(({ g }) => backlogPick(g, plainWhy(g, now)));
}

function backlogPick(g: LibraryRow, why: string): DiscoverPick {
  return {
    key: entryKey(g.entryId),
    igdbId: g.igdbId,
    entryId: g.entryId,
    title: g.title,
    releaseYear: g.releaseYear,
    coverUrl: imageUrl(g.coverPath),
    heroUrl: imageUrl(g.heroPath),
    genres: g.meta?.genres.map((x) => x.name) ?? g.genres,
    summary: g.summary,
    why,
    comingSoon: false,
  };
}
