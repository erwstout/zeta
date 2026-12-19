import { describe, expect, it } from "vitest";
import type { DiscoverState, HiddenPick } from "@zeta/shared";
import { games, libraryEntries, upNext } from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { Discover } from "../src/discover/index.ts";
import { buildProfile, GENRE_HIDE_PENALTY, quality, starsLabel, topLikes, ttbLabel, weightOf } from "../src/discover/score.ts";
import type { GameMeta } from "../src/discover/types.ts";
import type { GameProvider, ProviderCandidate } from "../src/providers/types.ts";
import { setSetting } from "../src/settings.ts";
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

const meta = (over: Partial<GameMeta> = {}): GameMeta => ({ genres: [], themes: [], developers: [], series: [], similar: [], ...over });

function candidate(id: number, title: string, over: Partial<ProviderCandidate> = {}): ProviderCandidate {
  return {
    id,
    title,
    releaseYear: 2024,
    releaseDate: nowSec - YEAR,
    summary: `${title} summary`,
    coverImageId: `c${id}`,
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
    async popularIn({ genreIds, themeIds }) {
      calls.push(`popular:${genreIds.join(",")}:${themeIds.join(",")}`);
      return all.filter((c) => c.genres.some((g) => genreIds.includes(g.id)) || c.themes.some((t) => themeIds.includes(t.id)));
    },
    async inSeries(ids) {
      calls.push(`series:${ids.join(",")}`);
      return all.filter((c) => c.series.some((s) => ids.includes(s.id)));
    },
    async recentFromDevelopers(ids, since) {
      calls.push(`studios:${ids.join(",")}`);
      return all.filter((c) => c.developers.some((d) => ids.includes(d.id)) && (c.releaseDate == null || c.releaseDate >= since));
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
  candidate(207, "Supergiant New", { genres: [RPG], developers: [SUPERGIANT], releaseDate: nowSec - 100 * 24 * 3600 }),
  candidate(208, "Supergiant Old", { genres: [RPG], developers: [SUPERGIANT], releaseDate: nowSec - 10 * YEAR }),
];

async function setup() {
  const database = await testDatabase();
  const { db } = database;
  const fake = fakeProvider([...library, ...pool]);
  let lookups = true;
  const discover = new Discover(
    db,
    async () => (lookups ? fake.provider : null),
    async () => lookups,
    () => NOW,
  );
  return { db, discover, fake, setLookups: (on: boolean) => (lookups = on) };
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

  it("builds a profile where the top feature is 1, and genre hides lower a genre", () => {
    const g = (rating: number, genres: string[]) => ({ entryId: rating, igdbId: null, title: "", status: "completed" as const, rating, minutes: 0, genres, meta: null });
    const profile = buildProfile([g(10, ["Roguelike"]), g(9, ["Roguelike"]), g(2, ["Shooter"])]);
    expect(profile.get("genre:Roguelike")).toBe(1);
    expect(profile.get("genre:Shooter")).toBeLessThan(0);
    const hidden = buildProfile([g(10, ["Roguelike"]), g(9, ["Roguelike"])], new Map([["Roguelike", 1]]));
    expect(hidden.get("genre:Roguelike")).toBeCloseTo(1 - GENRE_HIDE_PENALTY);
  });

  it("writes short why lines", () => {
    const profile = new Map([["genre:Role-playing (RPG)", 0.9], ["theme:Fantasy", 0.5], ["genre:Shooter", -1]]);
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
    expect(rowOf(state, "backlog")!.picks).toMatchObject([
      { key: `entry:${short}`, entryId: short, why: "About 5 hours to beat" },
      { key: `entry:${old}`, entryId: old, why: "In your backlog since Mar 2024" },
    ]);

    await discover.hide({ key: `entry:${short}` });
    expect(titles(await discover.state(), "backlog")).toEqual(["Old Long"]);
  });

  it("suggests nothing new until 5 games are rated, and never calls IGDB for it", async () => {
    const { db, discover, fake } = await setup();
    await addGame(db, "Hades", { igdbId: 101, status: "completed", rating: 10 });
    await discover.refreshIfStale();
    const state = await discover.state();
    expect(state.rated).toBe(1);
    expect(state.rows).toEqual([]);
    expect(fake.calls).toEqual([]);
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

  it("drops a pick once the game is added to the library", async () => {
    const { db, discover } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    await addGame(db, "Hades II", { igdbId: 205 });
    expect(titles(await discover.state(), "series")).not.toContain("Hades II");
  });

  it("keeps old picks and reports the error when a refresh fails", async () => {
    const { db, discover, fake } = await setup();
    await ratedLibrary(db);
    await discover.refresh();
    fake.provider.inSeries = async () => {
      throw new Error("IGDB is down");
    };
    await db.update(games).set({ discoverMetaAt: null }).run();
    await expect(discover.refresh()).rejects.toThrow("IGDB is down");
    const state = await discover.state();
    expect(state.error).toBe("IGDB is down");
    expect(titles(state, "series")).toContain("Hades II");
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
      companies: [{ id: 500, developed: [10, 30, 20] }],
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

    await igdb.popularIn({ genreIds: [1, 2], themeIds: [] });
    expect(bodies[2]!.body).toContain("where (genres = (1,2)) &");

    await igdb.inSeries([700]);
    expect(bodies[3]!.body).toContain("collections = (700)");

    await igdb.recentFromDevelopers([500], 1700000000);
    expect(bodies[4]).toMatchObject({ url: "https://api.igdb.com/v4/companies" });
    expect(bodies[5]!.body).toContain("where id = (30,20,10)");
    expect(bodies[5]!.body).toContain("first_release_date >= 1700000000 | first_release_date = null");

    expect(await igdb.popularIn({ genreIds: [], themeIds: [] })).toEqual([]);
    expect(bodies).toHaveLength(6);
  });
});
