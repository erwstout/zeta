import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { DiscoverBrowse, DiscoverState, HiddenPick } from "@zeta/shared";
import { games, libraryEntries, upNext } from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { Discover } from "../src/discover/index.ts";
import { loadLibrary } from "../src/discover/library.ts";
import { generalWhy } from "../src/discover/suggest.ts";
import { playedMinutes } from "../src/library.ts";
import { buildProfile, GENRE_HIDE_PENALTY, quality, starsLabel, topLikes, ttbLabel, weightOf } from "../src/discover/score.ts";
import type { GameMeta } from "../src/discover/types.ts";
import { type GameProvider, LookupsOffError, type ProviderCandidate, ProviderError } from "../src/providers/types.ts";
import { setSetting } from "../src/settings.ts";
import { ArtCache } from "../src/discover/artCache.ts";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testApp, testDatabase } from "./helpers.ts";

const NOW = new Date("2026-12-19T12:00:00Z");
const nowSec = NOW.getTime() / 1000;
const YEAR = 365 * 24 * 3600;

const ROGUE = { id: 1, name: "Roguelike" };
const RPG = { id: 2, name: "Role-playing (RPG)" };
const SHOOTER = { id: 3, name: "Shooter" };
const FANTASY = { id: 10, name: "Fantasy" };
const SUPERGIANT = { id: 500, name: "Supergiant Games" };
const HADES_SERIES = { id: 700, name: "Hades" };

/** The smallest bytes that sniff as a JPEG. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

const meta = (over: Partial<GameMeta> = {}): GameMeta => ({ genres: [], themes: [], developers: [], series: [], similar: [], ...over });

function candidate(id: number, title: string, over: Partial<ProviderCandidate> = {}): ProviderCandidate {
  return {
    id,
    title,
    releaseYear: 2024,
    releaseDate: nowSec - YEAR,
    summary: `${title} summary`,
    coverImageId: `c${id}`,
    heroImageId: null,
    rating: 85,
    ratingCount: 100,
    ...meta(),
    ...over,
  };
}

/** A fake IGDB for Discover: library details by id, plus fixed answers. */
function fakeProvider(all: ProviderCandidate[]) {
  const byId = new Map(all.map((c) => [c.id, c]));
  const calls: string[] = [];
  const provider: Partial<GameProvider> = {
    async discoverMeta(ids, mainOnly) {
      calls.push(`meta:${mainOnly}:${ids.join(",")}`);
      return ids.flatMap((id) => byId.get(id) ?? []);
    },
    async libraryGames(ids) {
      const found = await this.discoverMeta!(ids, false);
      return found.map((c) => ({
        ...c,
        releasedOn: "2024-05-06",
        studios: c.developers.map((d) => d.name),
        gameModes: ["Single player"],
        ratings: { critics: { score: 93, count: 61 }, players: null },
        timeToBeat: null,
      }));
    },
    async versionLinks() {
      return [];
    },
    async popular() {
      calls.push("popular");
      return all.filter((c) => c.ratingCount >= 20);
    },
    async inSeries(ids) {
      calls.push(`series:${ids.join(",")}`);
      return all.filter((c) => c.series.some((s) => ids.includes(s.id)));
    },
    async seriesHighlights() {
      return { rated: [], next: null, unrated: [] };
    },
    async recentAndUpcoming(since) {
      calls.push("recent");
      return all.filter((c) => c.releaseDate == null || c.releaseDate >= since);
    },
    async image(imageId, size) {
      calls.push(`image:${size}:${imageId}`);
      return JPEG;
    },
  };
  return { provider: provider as GameProvider, calls };
}

interface AddOptions {
  igdbId?: number;
  status?: "backlog" | "playing" | "completed" | "dropped" | "paused" | "wishlist";
  rating?: number | null;
  genres?: string[];
  ttbNormal?: number | null;
  createdAt?: string;
  releaseYear?: number;
}

async function addGame(db: Db, title: string, o: AddOptions = {}) {
  const game = await db
    .insert(games)
    .values({
      source: o.igdbId ? "igdb" : "manual",
      sourceId: o.igdbId ? String(o.igdbId) : null,
      title,
      genres: o.genres ?? [],
      ttbNormal: o.ttbNormal ?? null,
      releaseYear: o.releaseYear ?? null,
    })
    .returning({ id: games.id })
    .get();
  const entry = await db
    .insert(libraryEntries)
    .values({ gameId: game.id, status: o.status ?? "backlog", rating: o.rating ?? null, ...(o.createdAt ? { createdAt: o.createdAt } : {}) })
    .returning({ id: libraryEntries.id })
    .get();
  return entry.id;
}

/** Five rated games: loves roguelikes and Supergiant, dislikes shooters. */
async function ratedLibrary(db: Db) {
  await addGame(db, "Hades", { igdbId: 101, status: "completed", rating: 10 });
  await addGame(db, "Dead Cells", { igdbId: 102, status: "completed", rating: 9 });
  await addGame(db, "Bastion", { igdbId: 103, status: "completed", rating: 8 });
  await addGame(db, "Doom", { igdbId: 104, status: "dropped", rating: 2 });
  await addGame(db, "Okay Game", { igdbId: 105, status: "completed", rating: 6 });
}

const library = [
  candidate(101, "Hades", { genres: [ROGUE], themes: [FANTASY], developers: [SUPERGIANT], series: [HADES_SERIES], similar: [201, 202, 104] }),
  candidate(102, "Dead Cells", { genres: [ROGUE], similar: [203] }),
  candidate(103, "Bastion", { genres: [RPG], developers: [SUPERGIANT] }),
  candidate(104, "Doom", { genres: [SHOOTER] }),
  candidate(105, "Okay Game", { genres: [RPG] }),
];
const pool = [
  candidate(201, "Similar Rogue", { genres: [ROGUE] }),
  candidate(202, "Similar Shooter", { genres: [SHOOTER] }),
  candidate(203, "Cells Friend", { genres: [ROGUE, RPG] }),
  candidate(204, "Popular Rogue", { genres: [ROGUE], themes: [FANTASY] }),
  candidate(205, "Hades II", { genres: [ROGUE], series: [HADES_SERIES], developers: [SUPERGIANT], releaseDate: nowSec - 30 * 24 * 3600 }),
  candidate(206, "Hades III", { genres: [ROGUE], series: [HADES_SERIES], releaseDate: nowSec + YEAR }),
  candidate(209, "Hades Zero", { genres: [ROGUE], series: [HADES_SERIES], releaseDate: null, releaseYear: null, ratingCount: 50 }),
  candidate(210, "Hades Next", { genres: [ROGUE], series: [HADES_SERIES], releaseDate: null, releaseYear: null, ratingCount: 0, rating: null }),
  candidate(211, "God of War", { genres: [ROGUE], series: [HADES_SERIES], releaseYear: 2018 }),
  candidate(207, "Supergiant New", { genres: [RPG], developers: [SUPERGIANT], releaseDate: nowSec - 100 * 24 * 3600 }),
  candidate(208, "Supergiant Old", { genres: [RPG], developers: [SUPERGIANT], releaseDate: nowSec - 10 * YEAR }),
];

async function setup(art: ArtCache | null = null) {
  const database = await testDatabase();
  const { db } = database;
  const fake = fakeProvider([...library, ...pool]);
  let lookups = true;
  let now = NOW;
  const discover = new Discover(
    db,
    async () => (lookups ? fake.provider : null),
    async () => lookups,
    () => now,
    art,
  );
  return { db, discover, fake, setLookups: (on: boolean) => (lookups = on), setNow: (d: Date) => (now = d) };
}

const rowOf = (state: DiscoverState, id: string) => state.rows.find((r) => r.id === id);
const titles = (state: DiscoverState, id: string) => rowOf(state, id)?.picks.map((p) => p.title) ?? [];

describe("discover scoring", () => {
  it("weighs ratings first, then status and playtime", () => {
    expect(weightOf({ rating: 10, status: "completed", minutes: 0 })).toBe(1);
    expect(weightOf({ rating: 2, status: "dropped", minutes: 0 })).toBeCloseTo(-0.6);
    expect(weightOf({ rating: null, status: "completed", minutes: 0 })).toBe(0.5);
    expect(weightOf({ rating: null, status: "dropped", minutes: 600 })).toBe(-0.5);
    expect(weightOf({ rating: null, status: "playing", minutes: 6000 })).toBeGreaterThan(0.3);
  });

  it("counts played minutes from the log, earlier playtime and Steam without doubling", () => {
    expect(playedMinutes({ logged: 0, earlier: null, steam: 1500 })).toBe(1500); // Steam only
    expect(playedMinutes({ logged: 0, earlier: 6480, steam: null })).toBe(6480); // earlier only
    expect(playedMinutes({ logged: 120, earlier: 6480, steam: null })).toBe(6600); // earlier + log add up
    // Steam's 112h already holds the 3h logged here: not 108 + 3 + 112.
    expect(playedMinutes({ logged: 180, earlier: 6480, steam: 6720 })).toBe(6720);
  });

  it("builds a profile where the top feature is 1, and genre hides lower a genre", () => {
    const g = (rating: number, genres: string[]) => ({
      entryId: rating,
      igdbId: null,
      title: "",
      status: "completed" as const,
      rating,
      minutes: 0,
      genres,
      meta: null,
    });
    const profile = buildProfile([g(10, ["Roguelike"]), g(9, ["Roguelike"]), g(2, ["Shooter"])]);
    expect(profile.get("genre:Roguelike")).toBe(1);
    expect(profile.get("genre:Shooter")).toBeLessThan(0);
    const hidden = buildProfile([g(10, ["Roguelike"]), g(9, ["Roguelike"])], new Map([["Roguelike", 1]]));
    expect(hidden.get("genre:Roguelike")).toBeCloseTo(1 - GENRE_HIDE_PENALTY);
  });

  it("writes short why lines", () => {
    const profile = new Map([
      ["genre:Role-playing (RPG)", 0.9],
      ["theme:Fantasy", 0.5],
      ["genre:Shooter", -1],
    ]);
    expect(topLikes(meta({ genres: [RPG, SHOOTER], themes: [FANTASY] }), profile)).toEqual(["Role-playing", "Fantasy"]);
    expect(starsLabel(9)).toBe("4.5 stars");
    expect(starsLabel(2)).toBe("1 star");
    expect(ttbLabel(370)).toBe("About 6 hours to beat");
    expect(ttbLabel(30)).toBe("Under an hour to beat");
    expect(quality({ rating: null, ratingCount: 0 })).toBe(0.5);
    expect(quality({ rating: 90, ratingCount: 0 })).toBeCloseTo(0.6);
  });
});

describe("discover", () => {
  it("builds the backlog row from short games and long-waiting ones, without queued or hidden games", async () => {
    const { db, discover, setLookups } = await setup();
    setLookups(false);
    const short = await addGame(db, "Short One", { ttbNormal: 300 });
    await addGame(db, "Long New", { ttbNormal: 3000 });
    const old = await addGame(db, "Old Long", { ttbNormal: 3000, createdAt: "2024-03-02T10:00:00.000Z" });
    const queued = await addGame(db, "Queued Short", { ttbNormal: 200 });
    await db.insert(upNext).values({ entryId: queued, position: 0 }).run();
    await addGame(db, "Playing Short", { ttbNormal: 200, status: "playing" });

    const state = await discover.state();
    expect(state).toMatchObject({ lookups: false, rated: 0, ratedNeeded: 5, refreshing: false });
    expect(state.rows.map((r) => r.id)).toEqual(["backlog"]);
    const picks = rowOf(state, "backlog")!.picks;
    expect(picks).toHaveLength(2);
    expect(picks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: `entry:${short}`, entryId: short, why: "About 5 hours to beat" }),
        expect.objectContaining({ key: `entry:${old}`, entryId: old, why: "In your backlog since Mar 2024" }),
      ]),
    );

    await discover.hide({ key: `entry:${short}` });
    expect(titles(await discover.state(), "backlog")).toEqual(["Old Long"]);
  });

  /** A just-imported library: 40 short games, 40 long RPGs, and none that has waited 30 days. */
  async function imported() {
    const s = await setup();
    s.setLookups(false);
    await addGame(s.db, "Loved RPG", { status: "completed", rating: 10, genres: ["RPG"] });
    await addGame(s.db, "Bad Shooter", { status: "dropped", rating: 1, genres: ["Shooter"] });
    for (let i = 0; i < 40; i++) {
      await addGame(s.db, `Short ${i}`, { ttbNormal: 300, genres: ["Puzzle"], createdAt: NOW.toISOString() });
      await addGame(s.db, `Long ${i}`, { ttbNormal: 3600, genres: ["RPG"], createdAt: NOW.toISOString() });
      await addGame(s.db, `Shooter ${i}`, { ttbNormal: 3600, genres: ["Shooter"], createdAt: NOW.toISOString() });
    }
    const row = async () => rowOf(await s.discover.state(), "backlog")!.picks;
    return { ...s, row };
  }

  it("fills the backlog row with short games and long ones I'd like, mixed", async () => {
    const { row } = await imported();
    const picks = await row();
    expect(new Set(picks.map((p) => p.key)).size).toBe(12);
    const isLong = picks.map((p) => p.title.startsWith("Long"));
    expect(isLong.filter(Boolean)).toHaveLength(6);
    expect(picks.filter((p) => p.title.startsWith("Shooter"))).toEqual([]);
    for (const p of picks) expect(p.why).toBe(p.title.startsWith("Long") ? "You like RPG" : "About 5 hours to beat");
    // Neither in blocks nor taking turns.
    const switches = isLong.filter((long, i) => i > 0 && long !== isLong[i - 1]).length;
    expect(switches).toBeGreaterThan(1);
    expect(switches).toBeLessThan(11);
  });

  it("keeps the backlog row all day, and draws a new one the next day", async () => {
    const { db, row, setNow } = await imported();
    // Local times: the day changes at midnight in ZETA's time zone.
    setNow(new Date(2026, 11, 19, 0, 1));
    const first = (await row()).map((p) => p.key);
    // A changed taste doesn't reshuffle it.
    await addGame(db, "Loved Puzzle", { status: "completed", rating: 10, genres: ["Puzzle"] });
    await addGame(db, "New Short", { ttbNormal: 60, genres: ["Puzzle"] });
    setNow(new Date(2026, 11, 19, 23, 59));
    expect((await row()).map((p) => p.key)).toEqual(first);

    setNow(new Date(2026, 11, 20, 0, 0));
    const next = (await row()).map((p) => p.key);
    expect(next).toHaveLength(12);
    expect(next.filter((k) => !first.includes(k)).length).toBeGreaterThan(3);
  });

  it("puts one new game in a hidden backlog pick's place, and gives the place back on undo", async () => {
    const { discover, row } = await imported();
    const first = (await row()).map((p) => p.key);
    const gone = first[4]!;
    await discover.hide({ key: gone });
    const after = (await row()).map((p) => p.key);
    expect(after).toHaveLength(12);
    expect(first).not.toContain(after[4]);
    expect(after.toSpliced(4, 1)).toEqual(first.toSpliced(4, 1));

    await discover.unhide(gone);
    expect((await row()).map((p) => p.key)).toEqual(first);
  });

  it("takes matches out of the backlog row once I'm not into their genre", async () => {
    const { discover, row } = await imported();
    const first = await row();
    const long = first.filter((p) => p.title.startsWith("Long"));
    // One hide lowers the genre, two leave nothing to like about it.
    await discover.hide({ key: long[0]!.key, reason: "genre", genre: "RPG" });
    await discover.hide({ key: long[1]!.key, reason: "genre", genre: "RPG" });
    const after = await row();
    expect(after).toHaveLength(12);
    first.forEach((p, i) => {
      if (p.title.startsWith("Short")) expect(after[i]!.key).toBe(p.key);
      else expect(after[i]!.title).toMatch(/^Short/);
    });
    await discover.unhide(long[0]!.key);
    await discover.unhide(long[1]!.key);
    expect(await row()).toEqual(first);
  });

  it("doesn't take owning a genre for liking it", async () => {
    const { db, discover } = await setup();
    const genres = ["Sport", "Shooter", "Platform", "Puzzle"];
    for (let i = 0; i < 40; i++) await addGame(db, `Owned ${i}`, { ttbNormal: i < 15 ? 300 : 3000, genres: [genres[i % 4]!] });
    // Nothing played: no taste to match.
    const whys = async () => rowOf(await discover.state(), "backlog")!.picks.map((p) => p.why);
    expect(new Set(await whys())).toEqual(new Set(["About 5 hours to beat"]));

    const second = await setup();
    await addGame(second.db, "Bad Shooter", { status: "dropped", rating: 1, genres: ["Shooter"] });
    await addGame(second.db, "Good Puzzle", { status: "completed", rating: 9, genres: ["Puzzle"] });
    for (let i = 0; i < 200; i++) await addGame(second.db, `Owned ${i}`, { ttbNormal: 3000, genres: [genres[i % 4]!] });
    const picks = rowOf(await second.discover.state(), "backlog")!.picks;
    expect(picks).toHaveLength(12);
    expect(new Set(picks.map((p) => p.why))).toEqual(new Set(["You like Puzzle"]));
  });

  it("draws forgotten games from all that have waited, not just the first ones imported", async () => {
    const { db, discover, setNow } = await setup();
    for (let i = 0; i < 100; i++) await addGame(db, `Old ${i}`, { createdAt: "2026-01-02T10:00:00.000Z" });
    const seen = new Set<string>();
    for (let day = 1; day <= 10; day++) {
      setNow(new Date(2026, 10, day, 12));
      for (const t of titles(await discover.state(), "backlog")) seen.add(t);
    }
    expect(seen.size).toBeGreaterThan(50);
  });

  it("can draw a stand-in again once the game it stood in for is back", async () => {
    const { db, discover } = await setup();
    const a = await addGame(db, "A", { ttbNormal: 300 });
    await addGame(db, "B", { ttbNormal: 300 });
    const row = async () => titles(await discover.state(), "backlog").sort();
    expect(await row()).toEqual(["A", "B"]);
    await discover.hide({ key: `entry:${a}` });
    await addGame(db, "C", { ttbNormal: 300 });
    expect(await row()).toEqual(["B", "C"]);
    await discover.unhide(`entry:${a}`);
    expect(await row()).toEqual(["A", "B", "C"]);
    await discover.hide({ key: `entry:${a}` });
    expect(await row()).toEqual(["B", "C"]);
  });

  it("fills up the backlog row when games are added during the day", async () => {
    const { db, discover } = await setup();
    await addGame(db, "Only One", { ttbNormal: 300 });
    expect(titles(await discover.state(), "backlog")).toEqual(["Only One"]);
    for (let i = 0; i < 20; i++) await addGame(db, `Short ${i}`, { ttbNormal: 300 });
    const row = titles(await discover.state(), "backlog");
    expect(row).toHaveLength(12);
    expect(row[0]).toBe("Only One");
  });

  it("suggests nothing new until 5 games are rated, and only asks IGDB about my own games", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 101, status: "completed", rating: 10 });
    await discover.refreshIfStale();
    const state = await discover.state();
    expect(state.rated).toBe(1);
    expect(state.rows).toEqual([]);
    expect(fake.calls).toEqual(["meta:false:101"]);
  });

  it("works out all three new-game rows, each game once, with a why line", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    const state = await discover.state();
    expect(state.refreshedAt).toBe(NOW.toISOString());
    expect(state.error).toBeNull();

    // Library details were fetched as they are (not main games only).
    expect(fake.calls[0]).toMatch(/^meta:false:/);

    const series = rowOf(state, "series")!;
    expect(series.picks.map((p) => [p.title, p.why, p.comingSoon])).toEqual(
      expect.arrayContaining([
        ["Hades II", "More in the Hades series", false],
        ["Hades III", "More in the Hades series", true],
        ["Supergiant New", "New from Supergiant Games", false],
      ]),
    );
    // Old studio games aren't "new".
    expect(titles(state, "series")).not.toContain("Supergiant Old");

    const loved = rowOf(state, "loved")!;
    expect(loved.picks.find((p) => p.title === "Similar Rogue")?.why).toBe("Because you rated Hades 5 stars");
    expect(loved.picks.find((p) => p.title === "Cells Friend")?.why).toBe("Because you rated Dead Cells 4.5 stars");
    // Doom is in the library already.
    expect(titles(state, "loved")).not.toContain("Doom");

    expect(titles(state, "forYou")).toContain("Popular Rogue");
    expect(rowOf(state, "forYou")!.picks.find((p) => p.title === "Popular Rogue")?.why).toMatch(/^You like Roguelike/);
    // The disliked genre's game doesn't fit.
    expect(titles(state, "forYou")).not.toContain("Similar Shooter");

    // Each game shows once across rows.
    const all = state.rows.flatMap((r) => r.picks.map((p) => p.key));
    expect(new Set(all).size).toBe(all.length);
    expect(rowOf(state, "forYou")!.picks[0]).toMatchObject({ coverUrl: expect.stringMatching(/^\/api\/lookups\/cover\/c\d+$/), entryId: null });
  });

  it("hides picks, lowers a genre on request, and restores them", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    const hidden = await discover.hide({ key: "igdb:204", reason: "genre", genre: "Roguelike" });
    expect(hidden).toMatchObject({ key: "igdb:204", title: "Popular Rogue", reason: "genre", genre: "Roguelike" });
    // The refresh it started runs; wait for it.
    await discover.refresh();
    const state = await discover.state();
    const all = state.rows.flatMap((r) => r.picks.map((p) => p.title));
    expect(all).not.toContain("Popular Rogue");

    await expect(discover.hide({ key: "igdb:999999" })).rejects.toThrow(/gone/);
    await discover.unhide("igdb:204");
    expect(await discover.hidden()).toEqual([]);
  });

  it("leaves out unreleased games when the setting is off", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    await setSetting(db, "discoverUnreleased", { enabled: false });
    expect(titles(await discover.state(), "series")).not.toContain("Hades III");
  });

  it("doesn't hide other versions or ask IGDB about them until that is turned on", async () => {
    const { db, discover, fake } = await setup();
    let asked = 0;
    fake.provider.versionLinks = async () => {
      asked++;
      return [{ id: 211, releaseDate: null, sameGame: [101], remakes: [], editionOf: null }];
    };
    await ratedLibrary(db);
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toContain("God of War");
    expect(asked).toBe(0);

    await setSetting(db, "hideVersions", { enabled: true });
    await discover.hideVersionsChanged();
    // Joins the refresh that started.
    await discover.refresh();
    expect(asked).toBeGreaterThan(0);
    expect(titles(await discover.state(), "series")).not.toContain("God of War");
  });

  it("hides other versions of my games, and brings them back when that is turned off", async () => {
    const { db, discover, fake } = await setup();
    // 211 is the original of Hades (101): Hades is its remaster, 205 its port, 206 its remake.
    fake.provider.versionLinks = async (ids) =>
      ids.some((id) => id === 101 || id === 211) ? [{ id: 211, releaseDate: null, sameGame: [101, 205], remakes: [206], editionOf: null }] : [];
    await ratedLibrary(db);
    await setSetting(db, "hideVersions", { enabled: true });
    await discover.refresh();
    const series = titles(await discover.state(), "series");
    expect(series).toContain("Hades III");
    expect(series).not.toContain("God of War");
    expect(series).not.toContain("Hades II");
    expect((await discover.browse({})).picks.map((p) => p.title)).not.toContain("God of War");

    await setSetting(db, "hideVersions", { enabled: false });
    await discover.hideVersionsChanged();
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toEqual(expect.arrayContaining(["God of War", "Hades II"]));

    // Back on: the versions are known already.
    await setSetting(db, "hideVersions", { enabled: true });
    expect(titles(await discover.state(), "series")).not.toContain("God of War");
  });

  it("still refreshes when versions can't be looked up, and asks again next time", async () => {
    const { db, discover, fake } = await setup();
    await setSetting(db, "hideVersions", { enabled: true });
    const works = fake.provider.versionLinks;
    fake.provider.versionLinks = async () => {
      throw new ProviderError("IGDB refused");
    };
    await ratedLibrary(db);
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toContain("Hades II");

    fake.provider.versionLinks = works;
    await discover.refresh();
    expect((await db.select().from(games).all()).every((g) => Array.isArray(g.discoverMeta?.versions))).toBe(true);
    // Only the versions were asked for again, not every game's details.
    expect(fake.calls.filter((c) => c.startsWith("meta:false"))).toHaveLength(1);
  });

  it("keeps the versions it knows when details are renewed and the versions can't be looked up", async () => {
    const { db, discover, fake } = await setup();
    await setSetting(db, "hideVersions", { enabled: true });
    await addGame(db, "Hades", { igdbId: 101 });
    await db
      .update(games)
      .set({ discoverMeta: { ...meta(), versions: [211] }, discoverMetaAt: "2026-01-01T00:00:00.000Z" })
      .run();
    fake.provider.versionLinks = async () => {
      throw new ProviderError("IGDB refused");
    };
    await discover.refresh();
    expect(await db.select().from(games).get()).toMatchObject({
      discoverMetaAt: NOW.toISOString(),
      discoverMeta: { similar: [201, 202, 104], versions: [211] },
    });
  });

  it("stops asking about versions of a game IGDB no longer knows", async () => {
    const { db, discover, fake } = await setup();
    await setSetting(db, "hideVersions", { enabled: true });
    await addGame(db, "Gone", { igdbId: 999 });
    await db.update(games).set({ discoverMeta: meta(), discoverMetaAt: NOW.toISOString() }).run();
    let asked = 0;
    fake.provider.versionLinks = async () => {
      asked++;
      return [];
    };
    await discover.refresh();
    await discover.refresh();
    expect(asked).toBe(1);
    expect(fake.calls).not.toContain("meta:false:999");
    expect((await db.select().from(games).get())?.discoverMeta).toEqual({ ...meta(), versions: [] });
  });

  it("drops a pick once the game is added to the library", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    await addGame(db, "Hades II", { igdbId: 205 });
    expect(titles(await discover.state(), "series")).not.toContain("Hades II");
  });

  it("keeps old picks and reports the error when a refresh fails", async () => {
    const { db, discover, fake, setLookups } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    fake.provider.inSeries = async () => {
      throw new ProviderError("IGDB is down");
    };
    await db.update(games).set({ discoverMetaAt: null }).run();
    await expect(discover.refresh()).rejects.toThrow("IGDB is down");
    const state = await discover.state();
    expect(state.error).toBe("IGDB is down");
    expect(titles(state, "series")).toContain("Hades II");

    setLookups(false);
    expect((await discover.state()).error).toBeNull();
    // Nor does it come back with lookups.
    discover.lookupsWentOff();
    setLookups(true);
    expect((await discover.state()).error).toBeNull();
  });

  it("shows a game IGDB lists twice only once, in every row", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    const { inSeries, popular, recentAndUpcoming, discoverMeta } = fake.provider;
    // A game in two series comes back once per query, and a popular one can be on two pages.
    fake.provider.inSeries = async (ids) => (await inSeries(ids)).flatMap((c) => [c, c]);
    fake.provider.popular = async () => (await popular()).flatMap((c) => [c, c]);
    fake.provider.recentAndUpcoming = async (since, now) => (await recentAndUpcoming(since, now)).flatMap((c) => [c, c]);
    fake.provider.discoverMeta = async (ids, mainOnly) => (await discoverMeta(ids, mainOnly)).flatMap((c) => (mainOnly ? [c, c] : [c]));
    await discover.refresh();
    const state = await discover.state();
    expect(state.error).toBeNull();
    for (const [row, title] of [
      ["series", "Hades II"],
      ["loved", "Similar Rogue"],
      ["forYou", "Popular Rogue"],
    ] as const) {
      expect(titles(state, row).filter((t) => t === title)).toEqual([title]);
    }
  });

  it("fills a row past a game listed twice", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    const many = Array.from({ length: 14 }, (_, i) => candidate(900 + i, `Hades Side ${i}`, { series: [HADES_SERIES] }));
    fake.provider.inSeries = async () => many.flatMap((c) => [c, c]);
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toHaveLength(12);
  });

  it("keeps old picks and shows no database error when saving new ones fails, then recovers", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    const before = (await discover.state()).rows;
    await db.run(sql`CREATE TRIGGER fail_picks BEFORE INSERT ON discover_picks BEGIN SELECT RAISE(ABORT, 'UNIQUE constraint failed'); END`);
    await expect(discover.refresh()).rejects.toThrow();
    const failed = await discover.state();
    expect(failed.rows).toEqual(before);
    expect(failed.error).toMatch(/^Something went wrong in ZETA/);
    await db.run(sql`DROP TRIGGER fail_picks`);
    await discover.refresh();
    const recovered = await discover.state();
    expect(recovered.error).toBeNull();
    expect(recovered.rows).toEqual(before);
  });

  it("counts a repeated game once toward the most from one favorite", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    const similar = Array.from({ length: 5 }, (_, i) => candidate(800 + i, `Like Hades ${i}`, { genres: [ROGUE] }));
    const hades = { ...library[0]!, similar: similar.map((c) => c.id) };
    fake.provider.discoverMeta = async (_ids, mainOnly) => (mainOnly ? similar.flatMap((c) => [c, c]) : [hades, ...library.slice(1)]);
    await discover.refresh();
    expect(titles(await discover.state(), "loved")).toHaveLength(4);
  });

  it("refreshes stale picks only", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await discover.refreshIfStale();
    const n = fake.calls.length;
    expect(n).toBeGreaterThan(0);
    await discover.refreshIfStale();
    expect(fake.calls.length).toBe(n);
  });

  it("fills in facts for library games without a refresh, even with too few rated for picks", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 204, releaseYear: 2020 });
    const before = (await db.select().from(games).get())!;
    await discover.refreshIfStale();
    expect(fake.calls).toEqual(["meta:false:204"]);
    const after = (await db.select().from(games).get())!;
    expect(after).toMatchObject({
      releasedOn: "2024-05-06",
      releaseYear: 2024,
      gameModes: ["Single player"],
      criticsScore: 93,
      criticsCount: 61,
      playersScore: null,
      updatedAt: before.updatedAt,
    });
    await discover.refreshIfStale();
    expect(fake.calls).toHaveLength(1);
  });
});

describe("library details without a refresh", () => {
  const old = (days: number) => new Date(NOW.getTime() - days * 24 * 3600 * 1000).toISOString();

  it("asks for nothing while lookups are off", async () => {
    const { db, discover, fake, setLookups } = await setup();
    await addGame(db, "Hades", { igdbId: 101 });
    setLookups(false);
    await discover.refreshIfStale();
    expect(fake.calls).toEqual([]);
  });

  it("isn't a failure when lookups go off halfway, and tries again later", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 101 });
    const real = fake.provider.libraryGames;
    fake.provider.libraryGames = async () => {
      throw new LookupsOffError();
    };
    await discover.refreshIfStale();
    expect((await discover.state()).error).toBeNull();
    fake.provider.libraryGames = real;
    await discover.refreshIfStale();
    expect(fake.calls).toEqual(["meta:false:101"]);
  });

  it("fetches games that may not be out yet, or just came out, weekly, others monthly", async () => {
    const { db, discover, fake } = await setup();
    const add = async (igdbId: number, days: number, facts: { releasedOn?: string; releaseYear?: number }) => {
      await addGame(db, `Game ${igdbId}`, { igdbId });
      await db
        .update(games)
        .set({ ...facts, discoverMetaAt: old(days) })
        .where(eq(games.sourceId, String(igdbId)))
        .run();
    };
    await add(1, 8, { releasedOn: "2027-02-01", releaseYear: 2027 });
    await add(2, 8, { releaseYear: 2026 });
    await add(3, 8, {});
    await add(4, 8, { releasedOn: "2026-02-01", releaseYear: 2026 });
    await add(5, 8, { releaseYear: 2020 });
    await add(6, 31, { releaseYear: 2020 });
    await add(7, 6, { releasedOn: "2027-02-01", releaseYear: 2027 });
    await add(8, 8, { releasedOn: old(20).slice(0, 10), releaseYear: 2026 });
    await discover.refreshIfStale();
    expect(fake.calls).toEqual(["meta:false:1,2,3,6,8"]);
  });

  it("keeps last year's games without an exact day weekly in early January, not in March", async () => {
    const { db, discover, fake, setNow } = await setup();
    await addGame(db, "December Game", { igdbId: 1, releaseYear: 2026 });
    const checkedDaysAgo = async (now: string, days: number) => {
      setNow(new Date(now));
      const at = new Date(Date.parse(now) - days * 24 * 3600 * 1000).toISOString();
      await db.update(games).set({ releasedOn: null, releaseYear: 2026, discoverMetaAt: at }).run();
      fake.calls.length = 0;
      await discover.refreshIfStale();
      return fake.calls.length;
    };
    expect(await checkedDaysAgo("2027-01-05T12:00:00Z", 8)).toBe(1);
    expect(await checkedDaysAgo("2027-03-10T12:00:00Z", 8)).toBe(0);
  });

  it("brings time to beat up to date, and drops it when IGDB has none any more", async () => {
    const { db, discover, fake, setNow } = await setup();
    const entryId = await addGame(db, "GTA", { igdbId: 101, ttbNormal: 200_000 });
    await db.update(libraryEntries).set({ customTtbMinutes: 600 }).where(eq(libraryEntries.id, entryId)).run();
    const saved = async () => {
      const g = (await db.select().from(games).get())!;
      return [g.ttbRushed, g.ttbNormal, g.ttbComplete];
    };
    const real = fake.provider.libraryGames.bind(fake.provider);
    fake.provider.libraryGames = async (ids) => (await real(ids)).map((g) => ({ ...g, timeToBeat: { rushed: null, normal: 9240, complete: 12_000 } }));
    await discover.refreshIfStale();
    expect(await saved()).toEqual([null, 9240, 12_000]);
    // My own estimate waits behind IGDB's time, as on the game page.
    expect((await loadLibrary(db))[0]!.ttbMinutes).toBe(9240);

    fake.provider.libraryGames = real;
    setNow(new Date(NOW.getTime() + 29 * 24 * 3600 * 1000));
    await discover.refreshIfStale();
    expect(await saved()).toEqual([null, 9240, 12_000]);
    setNow(new Date(NOW.getTime() + 31 * 24 * 3600 * 1000));
    await discover.refreshIfStale();
    expect(await saved()).toEqual([null, null, null]);
    expect((await loadLibrary(db))[0]!.ttbMinutes).toBe(600);
  });

  it("keeps the saved time to beat when IGDB's answer doesn't say for sure, and updates the rest", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 101, ttbNormal: 300 });
    const real = fake.provider.libraryGames.bind(fake.provider);
    fake.provider.libraryGames = async (ids) => (await real(ids)).map((g) => ({ ...g, timeToBeat: undefined }));
    await discover.refreshIfStale();
    expect(await db.select().from(games).get()).toMatchObject({ ttbNormal: 300, releasedOn: "2024-05-06" });
  });

  it("keeps the saved time to beat when IGDB doesn't know the game or can't be reached", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Gone", { igdbId: 999, ttbNormal: 300 });
    const real = fake.provider.libraryGames;
    fake.provider.libraryGames = async () => {
      throw new Error("down");
    };
    await discover.refreshIfStale();
    expect(await db.select().from(games).get()).toMatchObject({ ttbNormal: 300, discoverMetaAt: null });
    fake.provider.libraryGames = real;
    await discover.refreshIfStale();
    expect(await db.select().from(games).get()).toMatchObject({ ttbNormal: 300, discoverMetaAt: NOW.toISOString() });
  });

  it("isn't done twice when a refresh starts meanwhile", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 101 });
    const real = fake.provider.libraryGames.bind(fake.provider);
    let release = () => {};
    let started = () => {};
    const waiting = new Promise<void>((r) => (release = r));
    const asked = new Promise<void>((r) => (started = r));
    fake.provider.libraryGames = async (ids) => {
      started();
      await waiting;
      return real(ids);
    };
    const update = discover.refreshIfStale();
    await asked;
    const refresh = discover.refresh();
    release();
    await Promise.all([update, refresh]);
    expect(fake.calls.filter((c) => c.startsWith("meta:false:"))).toEqual(["meta:false:101"]);
  });

  it("treats a backlog game due later this year as coming soon", async () => {
    const { db, discover } = await setup();
    await addGame(db, "Almost", { releaseYear: 2026 });
    await addGame(db, "Out", { releaseYear: 2026 });
    await db.update(games).set({ releasedOn: "2026-12-30" }).where(eq(games.title, "Almost")).run();
    await db.update(games).set({ releasedOn: "2026-03-01" }).where(eq(games.title, "Out")).run();
    expect((await discover.browse({ released: "coming-soon" })).backlog.map((p) => p.title)).toEqual(["Almost"]);
    expect((await discover.browse({ released: "past-year" })).backlog.map((p) => p.title)).toEqual(["Out"]);
  });
});

describe("discover refresh rules", () => {
  it("doesn't retry a failed first refresh on every visit", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    let calls = 0;
    fake.provider.discoverMeta = async () => {
      calls++;
      throw new ProviderError("IGDB refused the key");
    };
    await discover.state();
    await expect(discover.refresh()).rejects.toThrow(); // joins the run state() started
    expect(calls).toBe(1);
    const state = await discover.state();
    await discover.state();
    expect(calls).toBe(1);
    expect(state).toMatchObject({ error: "IGDB refused the key", refreshing: false });
  });

  it("runs once more when asked during a refresh, so a new hide counts", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    const before = fake.calls.filter((c) => c === "popular").length;
    const running = discover.refresh();
    await discover.hide({ key: "igdb:204", reason: "genre", genre: "Roguelike" });
    await running;
    expect(fake.calls.filter((c) => c === "popular").length).toBe(before + 2);
  });

  it("refreshes after restoring a new game's pick or a genre hide, not a backlog pick", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    const backlog = await addGame(db, "Short One", { ttbNormal: 300 });
    await discover.refresh();
    await discover.hide({ key: `entry:${backlog}` });
    const beforeBacklog = fake.calls.length;
    await discover.unhide(`entry:${backlog}`);
    expect(fake.calls.length).toBe(beforeBacklog);

    await discover.hide({ key: "igdb:201" });
    await discover.refresh();
    expect(titles(await discover.state(), "loved")).not.toContain("Similar Rogue");
    await discover.unhide("igdb:201");
    await discover.refresh();
    expect(titles(await discover.state(), "loved")).toContain("Similar Rogue");
    const n = fake.calls.length;
    await discover.hide({ key: "igdb:204", reason: "genre", genre: "Roguelike" });
    await discover.refresh();
    const afterHide = fake.calls.length;
    expect(afterHide).toBeGreaterThan(n);
    await discover.unhide("igdb:204");
    await discover.refresh();
    expect(fake.calls.length).toBeGreaterThan(afterHide);
  });

  it("matches hand-added games by title and year, so reboots still show", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await addGame(db, "God of War", { releaseYear: 2005, status: "completed" });
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toContain("God of War");
    await addGame(db, "Hades II", { releaseYear: 2024 });
    expect(titles(await discover.state(), "series")).not.toContain("Hades II");
  });

  it("treats a dated-less game with ratings as out, and without as coming soon", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    const series = rowOf(await discover.state(), "series")!.picks;
    expect(series.find((p) => p.title === "Hades Zero")?.comingSoon).toBe(false);
    expect(series.find((p) => p.title === "Hades Next")?.comingSoon).toBe(true);
  });

  it("asks IGDB about every played game's similar games and series, not just favorites", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    // Doom (disliked) is a similar game of Hades; Dead Cells' 203 is asked too. Sorted, no ranking.
    expect(fake.calls).toContain("meta:true:104,201,202,203");
    expect(fake.calls).toContain("series:700");
  });

  it("asks about rated games I haven't played too, so a favorite among them doesn't stand out", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await addGame(db, "Unplayed", { igdbId: 106, status: "backlog", rating: 4 });
    const meh = candidate(106, "Unplayed", { similar: [204] });
    const inner = fake.provider.discoverMeta;
    fake.provider.discoverMeta = async (ids, mainOnly) => [...(await inner(ids, mainOnly)), ...(ids.includes(106) ? [meh] : [])];
    await discover.refresh();
    expect(fake.calls).toContain("meta:true:104,201,202,203,204");
  });

  it("finds a favorite's similar games in a big library, whatever their ids", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    const favorite = 900_000;
    const many = Array.from({ length: 300 }, (_, i) => 1000 + i);
    for (const id of many) await addGame(db, `Game ${id}`, { igdbId: id, status: "completed", rating: 5 });
    await addGame(db, "Favorite", { igdbId: favorite, status: "completed", rating: 10 });
    const inner = fake.provider.discoverMeta;
    fake.provider.discoverMeta = async (ids, mainOnly) => [
      ...(await inner(ids, mainOnly)),
      ...ids.filter((id) => many.includes(id)).map((id) => candidate(id, `Game ${id}`, { similar: Array.from({ length: 10 }, (_, i) => id * 100 + i) })),
      ...ids.filter((id) => id === favorite).map((id) => candidate(id, "Favorite", { similar: [950_000] })),
      ...ids.filter((id) => id === 950_000).map((id) => candidate(id, "Newest Neighbor")),
    ];
    await discover.refresh();
    expect(titles(await discover.state(), "loved")).toContain("Newest Neighbor");
  });

  it("works out the first picks as soon as 5 games are rated, also after a genre hide", async () => {
    const { db, discover } = await setup();
    const waiting = await addGame(db, "Waiting", { ttbNormal: 300, genres: ["Puzzle"] });
    await discover.hide({ key: `entry:${waiting}`, reason: "genre", genre: "Puzzle" });
    await discover.refresh();
    expect((await discover.state()).refreshedAt).toBeNull();
    await ratedLibrary(db);
    expect((await discover.state()).refreshing).toBe(true);
    await discover.refresh();
    expect(titles(await discover.state(), "series")).toContain("Hades II");
  });

  it("doesn't call lookups being turned off a failed refresh", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    fake.provider.popular = async () => {
      throw new LookupsOffError();
    };
    await discover.refresh();
    expect(await discover.state()).toMatchObject({ error: null, refreshedAt: null });
  });
});

describe("discover API", () => {
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  it("serves picks, hides and restores them, and refuses a refresh with lookups off", async () => {
    const { app, database } = await testApp();
    const id = await addGame(database.db, "Short One", { ttbNormal: 300 });
    const state = (await (await app.request("/api/discover")).json()) as DiscoverState;
    expect(state.rows[0]?.picks[0]?.key).toBe(`entry:${id}`);

    expect((await app.request("/api/discover/refresh", { method: "POST" })).status).toBe(409);
    expect((await app.request("/api/discover/hidden", json("POST", { key: "bad" }))).status).toBe(400);
    expect((await app.request("/api/discover/hidden", json("POST", { key: `entry:${id}`, reason: "genre" }))).status).toBe(400);

    const res = await app.request("/api/discover/hidden", json("POST", { key: `entry:${id}`, reason: "played" }));
    expect(res.status).toBe(201);
    const list = (await (await app.request("/api/discover/hidden")).json()) as HiddenPick[];
    expect(list).toMatchObject([{ key: `entry:${id}`, title: "Short One", reason: "played", genre: null }]);
    expect(((await (await app.request("/api/discover")).json()) as DiscoverState).rows).toEqual([]);

    expect((await app.request(`/api/discover/hidden/entry:${id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request("/api/discover/hidden/nope", { method: "DELETE" })).status).toBe(404);
    expect(((await (await app.request("/api/discover")).json()) as DiscoverState).rows).toHaveLength(1);
  });

  it("removes a game's hide when the game is deleted", async () => {
    const { app, database } = await testApp();
    const id = await addGame(database.db, "Short One", { ttbNormal: 300 });
    await app.request("/api/discover/hidden", json("POST", { key: `entry:${id}` }));
    expect((await app.request(`/api/library/${id}`, { method: "DELETE" })).status).toBe(204);
    expect(await (await app.request("/api/discover/hidden")).json()).toEqual([]);
  });

  it("saves the unreleased setting and exports hidden picks", async () => {
    const { app, database } = await testApp();
    const id = await addGame(database.db, "Short One", { ttbNormal: 300 });
    await app.request("/api/discover/hidden", json("POST", { key: `entry:${id}` }));
    const saved = await (await app.request("/api/settings", json("PATCH", { discoverUnreleased: false }))).json();
    expect(saved).toMatchObject({ discoverUnreleased: false });
    const data = (await (await app.request("/api/data/export")).json()) as { discoverHidden: unknown[]; games: object[] };
    expect(data.discoverHidden).toMatchObject([{ key: `entry:${id}` }]);
    expect(data.games[0]).not.toHaveProperty("discoverMeta");
  });
});

describe("IGDB queries for Discover", () => {
  function fakeFetch(answers: Record<string, unknown[]>) {
    const bodies: { url: string; body: string }[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000000 });
      const body = String(init?.body);
      bodies.push({ url, body });
      const endpoint = url.split("/").pop()!;
      return Response.json(answers[endpoint] ?? []);
    }) as typeof globalThis.fetch;
    return { fetch, bodies };
  }

  it("saves a game once when it is in two series asked about in separate queries", async () => {
    const { IgdbProvider } = await import("../src/providers/igdb.ts");
    // 21 series: one more than fits in a query. The first and the last share a game.
    const owned = Array.from({ length: 21 }, (_, i) => ({ id: 1000 + i, name: `Played ${i}`, collections: [{ id: 1 + i, name: `Series ${i}` }] }));
    const shared = { id: 5000, name: "Crossover", first_release_date: nowSec - YEAR, collections: [owned[0]!.collections[0]!, owned[20]!.collections[0]!] };
    const seriesQueries: string[] = [];
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000000 });
      const body = String(init?.body);
      if (!url.endsWith("/games")) return Response.json([]);
      if (body.includes("where id = (")) return Response.json(owned);
      const asked = /collections = \(([\d,]+)\)/.exec(body)?.[1]?.split(",").map(Number);
      if (!asked) return Response.json([]);
      seriesQueries.push(body);
      return Response.json(shared.collections.some((s) => asked.includes(s.id)) ? [shared] : []);
    }) as typeof globalThis.fetch;
    const { db } = await testDatabase();
    for (const g of owned) await addGame(db, g.name, { igdbId: g.id, status: "completed", rating: 9 });
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    const discover = new Discover(
      db,
      async () => igdb,
      async () => true,
      () => NOW,
    );
    await discover.refresh();
    expect(seriesQueries).toHaveLength(2);
    expect(titles(await discover.state(), "series")).toEqual(["Crossover"]);
  });

  it("finds originals by what they list as their versions", async () => {
    const { IgdbProvider } = await import("../src/providers/igdb.ts");
    const { fetch, bodies } = fakeFetch({
      games: [
        { id: 1, first_release_date: 1000, remasters: [2], ports: [3], expanded_games: [4], remakes: [5, "x"] },
        { id: 6, version_parent: 1 },
      ],
    });
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    expect(await igdb.versionLinks([6, 2])).toEqual([
      { id: 1, releaseDate: 1000, sameGame: [2, 3, 4], remakes: [5], editionOf: null },
      { id: 6, releaseDate: null, sameGame: [], remakes: [], editionOf: 1 },
    ]);
    expect(bodies[0]!.body).toContain("where id = (2,6) | remasters = (2,6) | remakes = (2,6) | ports = (2,6) | expanded_games = (2,6);");
  });

  it("skips a bad item in an IGDB list instead of dropping the game", async () => {
    const { IgdbProvider } = await import("../src/providers/igdb.ts");
    const { fetch } = fakeFetch({
      games: [
        {
          id: 1,
          name: "Hades",
          summary: 42,
          genres: [{ id: 1, name: "Roguelike" }, { id: 2 }, null],
          involved_companies: [{ developer: true, company: { id: 500, name: "Supergiant Games" } }, { developer: true, company: 600 }, { developer: true }],
          similar_games: [2, "x"],
        },
        { id: 2 },
      ],
    });
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    const found = await igdb.discoverMeta([1, 2], false);
    // Only the game with no name is dropped.
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      title: "Hades",
      summary: null,
      genres: [{ id: 1, name: "Roguelike" }],
      developers: [{ id: 500, name: "Supergiant Games" }],
      similar: [2],
    });
  });

  it("reads developers, series and similar games, and keeps main games only for suggestions", async () => {
    const { IgdbProvider } = await import("../src/providers/igdb.ts");
    const { fetch, bodies } = fakeFetch({
      games: [
        {
          id: 1,
          name: "Hades",
          first_release_date: 1600300800,
          genres: [{ id: 1, name: "Roguelike" }],
          involved_companies: [
            { developer: true, company: { id: 500, name: "Supergiant Games" } },
            { developer: false, company: { id: 600, name: "Some Publisher" } },
          ],
          collections: [{ id: 700, name: "Hades" }],
          similar_games: [2, 3, -1],
          total_rating: 93,
          total_rating_count: 400,
        },
      ],
    });
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    const [hades] = await igdb.discoverMeta([1, 1, 0], false);
    expect(hades).toMatchObject({
      developers: [{ id: 500, name: "Supergiant Games" }],
      series: [{ id: 700, name: "Hades" }],
      similar: [2, 3],
      rating: 93,
      releaseDate: 1600300800,
    });
    expect(bodies[0]!.body).toMatch(/where id = \(1\); limit 500;$/);

    await igdb.discoverMeta([2], true);
    expect(bodies[1]!.body).toContain("version_parent = null");

    // Fixed lists: nothing about taste goes into these queries.
    await igdb.popular();
    const where = bodies[2]!.body.split(" where ")[1]!;
    expect(where).not.toMatch(/genres|themes|collections|companies|id =/);

    await igdb.inSeries([700, 5]);
    expect(bodies[3]!.body).toContain("collections = (5,700)");

    await igdb.recentAndUpcoming(1700000000, 1800000000);
    expect(bodies[4]!.body).toContain("first_release_date >= 1700000000 & first_release_date <= 1800000000");
    expect(bodies[5]!.body).toContain("(first_release_date > 1800000000 | first_release_date = null) & hypes >= 3");

    expect(await igdb.inSeries([])).toEqual([]);
    expect(bodies).toHaveLength(6);
  });
});

describe("discover filters", () => {
  const keysOf = (b: DiscoverBrowse) => b.picks.map((p) => p.title);
  const facet = <V extends string>(list: { value: V; count: number }[], v: V) => list.find((f) => f.value === v)?.count ?? 0;

  async function refreshed() {
    const ctx = await setup();
    await ratedLibrary(ctx.db);
    await ctx.discover.refresh();
    return ctx;
  }

  it("keeps every scored game in the pool, row picks and public-list games alike, minus owned ones", async () => {
    const { discover } = await refreshed();
    const all = await discover.browse({});
    const titles = keysOf(all);
    // Row picks and games only on the public lists are both there.
    expect(titles).toEqual(expect.arrayContaining(["Hades II", "Similar Rogue", "Popular Rogue", "Supergiant Old", "Similar Shooter"]));
    expect(titles).not.toContain("Hades");
    expect(all.total).toBe(titles.length);
    // Best fit first: a loved series beats a disliked genre.
    expect(titles.indexOf("Hades II")).toBeLessThan(titles.indexOf("Similar Shooter"));
    for (const p of all.picks) expect(p.why).toBeTruthy();
  });

  it("filters by release range, a year and genre, with counts for each choice", async () => {
    const { discover } = await refreshed();
    const pastYear = await discover.browse({ released: "past-year" });
    expect(keysOf(pastYear)).toContain("Hades II");
    expect(keysOf(pastYear)).not.toContain("Supergiant Old");
    expect(keysOf(pastYear)).not.toContain("Hades III");

    const soon = await discover.browse({ released: "coming-soon" });
    expect(keysOf(soon)).toEqual(expect.arrayContaining(["Hades III", "Hades Next"]));
    expect(soon.picks.every((p) => p.comingSoon)).toBe(true);

    const y2018 = await discover.browse({ released: "2018" });
    expect(keysOf(y2018)).toEqual(["God of War"]);
    expect(y2018.years.map((y) => y.value)).toEqual(expect.arrayContaining(["2024", "2018"]));
    // Years under the genre only, newest first.
    expect(y2018.years.map((y) => Number(y.value))).toEqual([...y2018.years.map((y) => Number(y.value))].sort((a, b) => b - a));

    const rpg = await discover.browse({ genre: "Role-playing (RPG)" });
    expect(keysOf(rpg).sort()).toEqual(["Cells Friend", "Supergiant New", "Supergiant Old"]);
    expect(facet(rpg.ranges, "past-5-years")).toBe(2);
    expect(facet(rpg.genres, "Roguelike")).toBeGreaterThan(0);

    const both = await discover.browse({ released: "past-5-years", genre: "Role-playing (RPG)" });
    expect(keysOf(both).sort()).toEqual(["Cells Friend", "Supergiant New"]);
    expect(both.total).toBe(2);
    expect((await discover.browse({ genre: "Role-playing (RPG)", limit: 1 })).picks).toHaveLength(1);
  });

  it("hides a pick that is only in the pool, not in any row", async () => {
    const ctx = await setup();
    await ratedLibrary(ctx.db);
    // A well-known puzzle game: no row claims it (no taste for puzzles), so it is in the pool only.
    const { provider } = fakeProvider([...library, ...pool, candidate(299, "Puzzle Thing", { genres: [{ id: 9, name: "Puzzle" }] })]);
    const discover = new Discover(
      ctx.db,
      async () => provider,
      async () => true,
      () => NOW,
    );
    await discover.refresh();
    const rows = (await discover.state()).rows.flatMap((r) => r.picks.map((p) => p.key));
    const poolOnly = (await discover.browse({})).picks.find((p) => !rows.includes(p.key))!;
    expect(poolOnly).toBeDefined();
    await expect(discover.hide({ key: poolOnly.key, reason: "genre", genre: "Shooter" })).resolves.toMatchObject({ title: poolOnly.title });
    expect((await discover.browse({})).picks.map((p) => p.key)).not.toContain(poolOnly.key);
  });

  it("shows nothing from IGDB with lookups off, though its picks are still stored", async () => {
    const { discover, fake, setLookups } = await refreshed();
    expect((await discover.state()).refreshedAt).not.toBeNull();
    setLookups(false);
    const before = fake.calls.length;
    const state = await discover.state();
    expect(state.rows.filter((r) => r.id !== "backlog")).toEqual([]);
    expect(state).toMatchObject({ refreshedAt: null, refreshing: false, error: null });
    expect(await discover.browse({})).toMatchObject({ picks: [], refreshedAt: null, refreshing: false });
    expect(fake.calls).toHaveLength(before);
  });

  it("sends no filter to IGDB: browsing makes no calls", async () => {
    const { discover, fake } = await refreshed();
    const before = fake.calls.length;
    await discover.browse({ released: "2012", genre: "Shooter" });
    expect(fake.calls).toHaveLength(before);
  });

  it("leaves out hidden and newly owned games, and coming-soon games when unreleased is off", async () => {
    const { db, discover } = await refreshed();
    await discover.hide({ key: "igdb:204" });
    await addGame(db, "Similar Rogue", { igdbId: 201, status: "backlog" });
    const all = keysOf(await discover.browse({}));
    expect(all).not.toContain("Popular Rogue");
    expect(all).not.toContain("Similar Rogue");

    await setSetting(db, "discoverUnreleased", { enabled: false });
    const off = await discover.browse({});
    expect(keysOf(off)).not.toContain("Hades III");
    expect(off.ranges.map((r) => r.value)).not.toContain("coming-soon");
  });

  it("matches backlog games by their release year and genres, without lookups", async () => {
    const { db, discover, setLookups } = await setup();
    setLookups(false);
    await addGame(db, "Old RPG", { releaseYear: 2012, genres: ["Role-playing (RPG)"], ttbNormal: 600 });
    await addGame(db, "New RPG", { releaseYear: 2026, genres: ["Role-playing (RPG)"] });
    await addGame(db, "Old Shooter", { releaseYear: 2012, genres: ["Shooter"] });
    const queued = await addGame(db, "Queued RPG", { releaseYear: 2012, genres: ["Role-playing (RPG)"] });
    await db.insert(upNext).values({ entryId: queued, position: 0 }).run();

    const b = await discover.browse({ released: "2012", genre: "Role-playing (RPG)" });
    expect(b.picks).toEqual([]);
    expect(b.backlog.map((p) => [p.title, p.why])).toEqual([["Old RPG", "About 10 hours to beat"]]);
    expect(facet(b.years, "2012")).toBe(1);
    expect(facet(b.years, "2026")).toBe(1);
    expect(b.genres).toEqual([
      { value: "Role-playing (RPG)", count: 1, covers: [{ title: "Old RPG", url: null }] },
      { value: "Shooter", count: 1, covers: [{ title: "Old Shooter", url: null }] },
    ]);
    expect((await discover.browse({ released: "past-year" })).backlog.map((p) => p.title)).toEqual(["New RPG"]);
  });

  it("serves browse over the API and refuses unknown choices", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/discover/browse?released=past-2-years&genre=Shooter");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ released: "past-2-years", genre: "Shooter", picks: [], total: 0 });
    expect((await app.request("/api/discover/browse?released=last-week")).status).toBe(400);
    expect((await app.request("/api/discover/browse?released=12")).status).toBe(400);
    expect((await app.request("/api/discover/browse?limit=9999")).status).toBe(400);
  });
});

describe("discover art cache", () => {
  const cacheDir = () => mkdtempSync(join(tmpdir(), "zeta-art-"));

  it("keeps covers and the best heroes on disk after a refresh, and links only cached art when browsing", async () => {
    const art = new ArtCache(cacheDir());
    // Two games with wide art: Hades II scores high; Supergiant Old is the only one from its year.
    const { db, discover, fake } = await setup(art);
    await ratedLibrary(db);
    await discover.refresh();
    // Before warming: nothing on disk, so nothing is linked.
    const cold = await discover.browse({});
    expect(cold.picks.every((p) => p.coverUrl === null && p.heroUrl === null)).toBe(true);
    // The rows neither, and the page keeps asking until the covers are there.
    const rows = await discover.state();
    expect(rows.refreshing).toBe(true);
    expect(rows.rows.flatMap((r) => r.picks).every((p) => p.coverUrl === null)).toBe(true);

    await discover.warmArt();
    const shown = await discover.state();
    expect(shown.refreshing).toBe(false);
    expect(rowOf(shown, "series")?.picks[0]?.coverUrl).toMatch(/^\/api\/lookups\/cover\//);
    // Once each and not best first: IGDB's image servers must not see the picks or the ranking.
    const covers = fake.calls.filter((c) => c.startsWith("image:cover:"));
    expect(covers).toEqual([...new Set(covers)].sort());
    const files = readdirSync(art.dir);
    expect(files).toContain("cover-c205.img");
    expect(files).toContain("cover-c208.img");
    const warm = await discover.browse({});
    expect(warm.picks.find((p) => p.title === "Hades II")?.coverUrl).toBe("/api/lookups/cover/c205");

    // Browsing asks IGDB for nothing, images included.
    const before = fake.calls.length;
    await discover.browse({ released: "2018" });
    expect(fake.calls).toHaveLength(before);
  });

  it("caches the top hero overall and per year and genre, and prunes art no longer shown", async () => {
    const dir = cacheDir();
    const art = new ArtCache(dir);
    const ctx = await setup(art);
    await ratedLibrary(ctx.db);
    // Give every pool game wide art.
    const { provider } = fakeProvider([...library, ...pool.map((c) => ({ ...c, heroImageId: `h${c.id}` }))]);
    const discover = new Discover(
      ctx.db,
      async () => provider,
      async () => true,
      () => NOW,
      art,
    );
    await discover.refresh();
    await discover.warmArt();
    expect(readdirSync(dir).filter((f) => f.startsWith("hero-")).length).toBeGreaterThan(0);
    const b = await discover.browse({});
    expect(b.picks[0]?.heroUrl).toMatch(/^\/api\/lookups\/hero\/h\d+$/);

    await import("node:fs/promises").then((fs) => fs.writeFile(join(dir, "cover-gone.img"), JPEG));
    await discover.warmArt();
    expect(readdirSync(dir)).not.toContain("cover-gone.img");
  });

  it("runs a warm asked for during a warm again, and skips owned games when picking heroes", async () => {
    const dir = cacheDir();
    const art = new ArtCache(dir);
    const ctx = await setup(art);
    await ratedLibrary(ctx.db);
    const { provider, calls } = fakeProvider([...library, ...pool.map((c) => ({ ...c, heroImageId: `h${c.id}` }))]);
    const discover = new Discover(
      ctx.db,
      async () => provider,
      async () => true,
      () => NOW,
      art,
    );
    await discover.refresh();
    // Own the best pick: its hero is no longer wanted.
    const best = (await discover.browse({})).picks[0]!;
    await addGame(ctx.db, best.title, { igdbId: best.igdbId! });
    const first = discover.warmArt();
    const second = discover.warmArt();
    await Promise.all([first, second]);
    expect(readdirSync(dir)).not.toContain(`hero-h${best.igdbId}.img`);
    // The second ask made a second pass (which found nothing missing).
    expect(calls.filter((c) => c.startsWith("image:")).length).toBeGreaterThan(0);
  });

  it("drops temp files a crash left behind, but not fresh ones", async () => {
    const dir = cacheDir();
    const art = new ArtCache(dir);
    const fs = await import("node:fs/promises");
    await fs.writeFile(join(dir, ".old.tmp"), JPEG);
    await fs.utimes(join(dir, ".old.tmp"), new Date(0), new Date(0));
    await fs.writeFile(join(dir, ".new.tmp"), JPEG);
    const { provider } = fakeProvider([]);
    await art.warm(provider, []);
    expect(readdirSync(dir)).toEqual([".new.tmp"]);
  });

  it("serves cached art without asking IGDB, and none with lookups off", async () => {
    const asked: string[] = [];
    const fetch = (async (input: string | URL | Request) => {
      asked.push(String(input));
      return Response.json({ access_token: "tok", expires_in: 5000 });
    }) as typeof globalThis.fetch;
    const { app, database, imagesDir } = await testApp({ fetch });
    await setSetting(database.db, "igdb", { clientId: "id", clientSecret: "secret" });
    const dir = join(imagesDir, "..", "igdb-cache");
    await import("node:fs/promises").then((fs) => fs.writeFile(join(dir, "cover-abc.img"), JPEG));
    const res = await app.request("/api/lookups/cover/abc");
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    await setSetting(database.db, "lookups", { enabled: false });
    expect((await app.request("/api/lookups/cover/abc")).status).toBe(409);
    expect((await app.request("/api/lookups/hero/abc")).status).toBe(409);
    expect(asked).toEqual([]);
  });
});

describe("discover filter counts", () => {
  it("counts every backlog match, the any-time total, and only askable years", async () => {
    const { db, discover, setLookups } = await setup();
    setLookups(false);
    for (let i = 0; i < 30; i++) await addGame(db, `RPG ${i}`, { releaseYear: 2020, genres: ["Role-playing (RPG)"] });
    await addGame(db, "Ancient", { releaseYear: 1940, genres: ["Role-playing (RPG)"] });
    const b = await discover.browse({ genre: "Role-playing (RPG)" });
    expect(b.backlog).toHaveLength(24);
    expect(b.backlogTotal).toBe(31);
    expect(b.anyTime).toBe(31);
    expect(b.years.map((y) => y.value)).toEqual(["2020"]);
  });

  it("writes a general why line from taste, then newness, then players", () => {
    const profile = new Map([["genre:Roguelike", 1]]);
    expect(generalWhy(candidate(1, "A", { genres: [ROGUE] }), profile, nowSec)).toBe("You like Roguelike");
    expect(generalWhy(candidate(2, "B", { releaseDate: nowSec - 30 * 24 * 3600 }), profile, nowSec)).toBe("Out in the last year");
    expect(generalWhy(candidate(3, "C", { releaseDate: nowSec - 3 * YEAR, rating: 90 }), profile, nowSec)).toBe("Loved by players");
    expect(generalWhy(candidate(4, "D", { releaseDate: nowSec - 3 * YEAR, rating: 75 }), profile, nowSec)).toBe("Popular with players");
    expect(generalWhy(candidate(5, "E", { releaseDate: nowSec + YEAR }), profile, nowSec)).toMatch(/^Coming /);
  });
});
