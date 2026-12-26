import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import type { RelatedGame } from "@zeta/shared";
import { games, libraryEntries } from "../src/db/schema.ts";
import { testApp } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const OUT = 1_600_300_800;
const FUTURE = 4_000_000_000;
type Raw = Record<string, unknown> & { id: number };
const rated = (id: number, total_rating_count = 100): Raw => ({ id, name: `Game ${id}`, first_release_date: OUT, total_rating_count });
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

/** A fake IGDB that knows one game (id 5), its series and its similar games. */
async function setup({
  base = {},
  known = true,
  ratedInSeries = [] as Raw[],
  next = [] as Raw[],
  unrated = [] as Raw[],
  similar = [] as Raw[],
  versions = [] as Record<string, unknown>[],
  hideVersions = false,
  /** The game itself is in my library. */
  own = false,
} = {}) {
  const bodies: string[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5_000_000 });
    const body = String(init?.body);
    bodies.push(body);
    if (body.includes("version_parent; where")) return Response.json(versions);
    if (body.includes("total_rating_count > 0")) return Response.json(ratedInSeries);
    if (body.includes("sort first_release_date asc; limit 1;")) return Response.json(next);
    if (body.includes("total_rating_count = null")) return Response.json(unrated);
    if (body.includes("where id = (5);")) return Response.json(known ? [{ id: 5, name: "The game", ...base }] : []);
    return Response.json(similar);
  });
  const t = await testApp({ fetch: fetch as unknown as typeof globalThis.fetch });
  await t.app.request("/api/lookups/igdb", json("PUT", { clientId: "id", clientSecret: "secret" }));
  if (hideVersions) await t.app.request("/api/settings", json("PATCH", { hideVersions }));
  if (own) {
    const game = await t.database.db.insert(games).values({ source: "igdb", sourceId: "5", title: "The game" }).returning().get();
    await t.database.db.insert(libraryEntries).values({ gameId: game.id, status: "backlog" }).run();
  }
  const related = async () => (await (await t.app.request("/api/lookups/related/5")).json()) as RelatedGame[];
  return { ...t, bodies, related };
}

const series = {
  collections: [
    { id: 77, name: "Series" },
    { id: 78, name: "Universe" },
  ],
};

describe("related games", () => {
  it("lists the series first, then similar games in IGDB's order", async () => {
    const { bodies, related } = await setup({
      base: { ...series, similar_games: [61, 60, 51] },
      ratedInSeries: [rated(5, 999), { ...rated(51, 900), cover: { image_id: "co51" } }],
      next: [{ id: 50, name: "Sequel", first_release_date: FUTURE }],
      unrated: [{ id: 50, name: "Sequel", first_release_date: FUTURE }],
      similar: [{ ...rated(51), ...series }, rated(60), rated(61)],
    });
    const list = await related();
    expect(list.map((g) => [g.igdbId, g.relation, g.comingSoon])).toEqual([
      [51, "series", false],
      [50, "series", true],
      [61, "similar", false],
      [60, "similar", false],
    ]);
    expect(list[0]?.coverUrl).toBe("/api/lookups/cover/co51");
    // One query for both series, so a game in both comes back once. Best known first, with some to spare.
    expect(bodies.find((b) => b.includes("total_rating_count > 0"))).toMatch(/collections = \(77,78\) .*sort total_rating_count desc; limit 24;/);
    // Suggestions are games in their own right, not DLC or editions.
    expect(bodies.find((b) => b.includes("id = (51,60,61)"))).toContain("game_type = (0,4,8,9,10,11) & version_parent = null");
  });

  it("shows at most 8 from the series, with a place for the next one, and 18 in all", async () => {
    const { related } = await setup({
      base: { ...series, similar_games: range(200, 15) },
      ratedInSeries: range(100, 9).map((id) => rated(id)),
      unrated: [
        { id: 192, name: "No date" },
        { id: 191, name: "Later", first_release_date: FUTURE + 1 },
      ],
      // Early access: rated, but not out.
      next: [{ ...rated(190, 3), first_release_date: FUTURE }],
      similar: range(200, 15).map((id) => rated(id)),
    });
    const ids = (await related()).map((g) => g.igdbId);
    expect(ids).toEqual([...range(100, 7), 190, ...range(200, 10)]);
  });

  it("keeps the place for an announced game when none has a date", async () => {
    const { related } = await setup({ base: series, ratedInSeries: range(100, 9).map((id) => rated(id)), unrated: [{ id: 192, name: "Announced" }] });
    expect((await related()).map((g) => g.igdbId)).toEqual([...range(100, 7), 192]);
  });

  it("leaves out other versions of the game, unless they are in the library or the setting is off", async () => {
    const { app, database, related } = await setup({
      base: { similar_games: [60, 61, 62] },
      similar: [rated(60), rated(61), rated(62)],
      hideVersions: true,
      own: true,
      versions: [{ id: 60, remasters: [5, 61], remakes: [62] }],
    });
    const ids = async () => (await related()).map((g) => g.igdbId);
    expect(await ids()).toEqual([62]);

    const game = await database.db.insert(games).values({ source: "igdb", sourceId: "60", title: "Original" }).returning().get();
    await database.db.insert(libraryEntries).values({ gameId: game.id, status: "backlog" }).run();
    expect(await ids()).toEqual([60, 62]);

    await app.request("/api/settings", json("PATCH", { hideVersions: false }));
    expect(await ids()).toEqual([60, 61, 62]);
  });

  it("keeps other versions of a game that isn't in the library, and doesn't ask for them", async () => {
    const { bodies, related } = await setup({
      base: { similar_games: [60] },
      similar: [rated(60)],
      hideVersions: true,
      versions: [{ id: 5, remasters: [60] }],
    });
    expect((await related()).map((g) => g.igdbId)).toEqual([60]);
    expect(bodies.some((b) => b.includes("version_parent; where"))).toBe(false);
  });

  it("leaves out versions of other games in the library", async () => {
    const { database, related } = await setup({ hideVersions: true, base: { similar_games: [60, 61] }, similar: [rated(60), rated(61)] });
    const meta = { genres: [], themes: [], developers: [], series: [], similar: [], versions: [60] };
    const game = await database.db.insert(games).values({ source: "igdb", sourceId: "900", title: "Remaster", discoverMeta: meta }).returning().get();
    await database.db.insert(libraryEntries).values({ gameId: game.id, status: "backlog" }).run();
    expect((await related()).map((g) => g.igdbId)).toEqual([61]);
  });

  it("fills the places hidden versions leave in the series", async () => {
    const { related } = await setup({
      base: series,
      ratedInSeries: range(100, 20).map((id) => rated(id)),
      next: [{ ...rated(190, 3), first_release_date: FUTURE }],
      hideVersions: true,
      own: true,
      versions: [{ id: 100, remasters: [5, 101, 102, 103] }],
    });
    expect((await related()).map((g) => g.igdbId)).toEqual([...range(104, 7), 190]);
  });

  it("gives the next game's place to a later one when the next is a hidden version", async () => {
    const { related } = await setup({
      base: series,
      ratedInSeries: range(100, 12).map((id) => rated(id)),
      next: [{ id: 190, name: "Remaster", first_release_date: FUTURE }],
      unrated: [
        { id: 192, name: "Announced" },
        { id: 191, name: "Sequel", first_release_date: FUTURE + 1 },
        { id: 190, name: "Remaster", first_release_date: FUTURE },
      ],
      hideVersions: true,
      own: true,
      versions: [{ id: 5, remasters: [190] }],
    });
    expect((await related()).map((g) => g.igdbId)).toEqual([...range(100, 7), 191]);
  });

  it("asks for versions only while they are hidden, and at once when that is turned on", async () => {
    const { app, bodies, related } = await setup({
      base: { similar_games: [60, 61] },
      similar: [rated(60), rated(61)],
      own: true,
      versions: [{ id: 60, remasters: [5] }],
    });
    expect((await related()).map((g) => g.igdbId)).toEqual([60, 61]);
    expect(bodies.some((b) => b.includes("version_parent; where"))).toBe(false);
    await app.request("/api/settings", json("PATCH", { hideVersions: true }));
    expect((await related()).map((g) => g.igdbId)).toEqual([61]);
  });

  it("keeps the answer for a while instead of asking IGDB on every visit", async () => {
    const { bodies, related } = await setup({ base: { similar_games: [60] }, similar: [rated(60)] });
    const first = await related();
    const asked = bodies.length;
    expect(await related()).toEqual(first);
    expect(bodies).toHaveLength(asked);
  });

  it("uses what Discover already knows about the game, until it is old", async () => {
    const meta = { genres: [], themes: [], developers: [], series: [], similar: [60] };
    for (const [at, asks] of [
      [new Date().toISOString(), false],
      ["2020-01-01T00:00:00.000Z", true],
    ] as const) {
      const { database, bodies, related } = await setup({ base: { similar_games: [60] }, similar: [rated(60)] });
      await database.db.insert(games).values({ source: "igdb", sourceId: "5", title: "The game" }).run();
      await database.db.update(games).set({ discoverMeta: meta, discoverMetaAt: at }).where(eq(games.sourceId, "5")).run();
      expect((await related()).map((g) => g.igdbId)).toEqual([60]);
      expect(bodies.some((b) => b.includes("where id = (5);"))).toBe(asks);
    }
  });

  it("answers with nothing for a game IGDB doesn't know, and refuses while lookups are off", async () => {
    const { app, related } = await setup({ known: false });
    expect(await related()).toEqual([]);
    expect((await app.request("/api/lookups/related/abc")).status).toBe(404);
    await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect((await app.request("/api/lookups/related/5")).status).toBe(409);
  });
});
