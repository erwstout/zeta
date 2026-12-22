import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GameSearchResult, LibraryEntry, LookupStatus, RelatedGame } from "@zeta/shared";
import { eq } from "drizzle-orm";
import { games } from "../src/db/schema.ts";
import { PNG, testApp } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const HADES = {
  id: 113112,
  name: "Hades",
  first_release_date: 1600300800, // 2020-09-17
  summary: "Defy the god of the dead.",
  genres: [{ name: "Roguelike" }, { name: "Action" }],
  platforms: [{ name: "PC (Microsoft Windows)", abbreviation: "PC" }, { name: "Nintendo Switch", abbreviation: "Switch" }],
  cover: { image_id: "co2i0p" },
  artworks: [{ image_id: "ar9xy" }],
};

const ADDONS = [
  { id: 900, name: "Hades: Extra Weapon", game_type: 1, first_release_date: 1600300800 },
  { id: 902, name: "Hades Original Soundtrack", game_type: 1, first_release_date: 1600300800 },
  { id: 903, name: "Hades: Zagreus Costume Pack", game_type: 1, first_release_date: 1600300800 },
  { id: 901, name: "Hades: Big Expansion", game_type: 2, first_release_date: 1700000000, cover: { image_id: "exp1" } },
];

/** A fake Twitch + IGDB. `ttb` is what game_time_to_beats returns. */
function fakeIgdb({ ttb = [{ hastily: 72000, normally: 90000, completely: 216000 }] as object[], badKey = false } = {}) {
  const calls: { url: string; body?: string; auth?: string | null }[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, body: typeof init?.body === "string" ? init.body : undefined, auth: headers.get("authorization") });
    if (url.startsWith("https://id.twitch.tv/")) {
      return badKey ? new Response("{}", { status: 400 }) : Response.json({ access_token: "tok", expires_in: 5000000 });
    }
    if (url === "https://api.igdb.com/v4/games") {
      const body = String(init?.body);
      if (body.includes("parent_game")) return Response.json(ADDONS);
      return Response.json(body.startsWith("search") ? [{ ...HADES, summary: undefined }] : [HADES]);
    }
    if (url === "https://api.igdb.com/v4/game_time_to_beats") return Response.json(ttb);
    if (url.startsWith("https://images.igdb.com/")) return new Response(PNG);
    return new Response("nope", { status: 404 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

async function setup(fake = fakeIgdb()) {
  const t = await testApp({ fetch: fake.fetch });
  const res = await t.app.request("/api/lookups/igdb", json("PUT", { clientId: "id", clientSecret: "secret" }));
  return { ...t, fake, saved: res };
}

describe("lookups", () => {
  it("starts unconfigured, so search is off", async () => {
    const { app } = await testApp({ fetch: fakeIgdb().fetch });
    expect(await (await app.request("/api/lookups")).json()).toEqual({ configured: false, enabled: true, available: false });
    expect((await app.request("/api/lookups/search?q=hades")).status).toBe(409);
  });

  it("checks the key with Twitch before saving it, and never returns the secret", async () => {
    const bad = await setup(fakeIgdb({ badKey: true }));
    expect(bad.saved.status).toBe(400);
    expect(((await (await bad.app.request("/api/lookups")).json()) as LookupStatus).configured).toBe(false);

    const good = await setup();
    const status = await good.saved.json();
    expect(status).toEqual({ configured: true, enabled: true, available: true });
    expect(JSON.stringify(status)).not.toContain("secret");
  });

  it("searches IGDB through the server, with proxied thumbnails", async () => {
    const { app, fake } = await setup();
    const res = await app.request("/api/lookups/search?q=hades%22%3B%20fields%20*");
    const results = (await res.json()) as GameSearchResult[];
    expect(results).toEqual([
      { igdbId: 113112, title: "Hades", releaseYear: 2020, platforms: ["PC", "Nintendo Switch"], coverUrl: "/api/lookups/thumb/co2i0p", inLibrary: null },
    ]);
    const search = fake.calls.find((c) => c.body?.startsWith("search"));
    // Quotes are stripped, so a query can't break out of the search string.
    expect(search?.body).toMatch(/^search "hades ; fields \*"; fields /);
    // Only real games: no DLC, bundles, mods or episodes.
    expect(search?.body).toContain("game_type = (0,4,8,9,10,11)");
    expect(search?.auth).toBe("Bearer tok");

    const thumb = await app.request(results[0]!.coverUrl!);
    expect(thumb.headers.get("content-type")).toBe("image/jpeg");
    expect(fake.calls.at(-1)?.url).toBe("https://images.igdb.com/igdb/image/upload/t_cover_small/co2i0p.jpg");
  });

  it("lists a game's expansions and DLC, expansions first, without soundtracks or cosmetics", async () => {
    const { app, fake } = await setup();
    const res = await app.request("/api/lookups/addons/113112");
    expect(await res.json()).toEqual([
      { igdbId: 901, title: "Hades: Big Expansion", kind: "expansion", releaseYear: 2023, coverUrl: "/api/lookups/thumb/exp1", inLibrary: null },
      { igdbId: 900, title: "Hades: Extra Weapon", kind: "dlc", releaseYear: 2020, coverUrl: null, inLibrary: null },
    ]);
    expect(fake.calls.at(-1)?.body).toContain("where parent_game = 113112 & game_type = (1,2)");
    expect((await app.request("/api/lookups/addons/abc")).status).toBe(404);
  });

  it("lists related games: the series first, then similar ones, marking what I own", async () => {
    const fake = fakeIgdb();
    const { app } = await setup(fake);
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    const real = vi.mocked(fake.fetch).getMockImplementation()!;
    const out = { first_release_date: 1600300800 };
    vi.mocked(fake.fetch).mockImplementation(async (input, init) => {
      const res = await real(input, init); // records the call
      const body = String(init?.body);
      if (String(input) !== "https://api.igdb.com/v4/games") return res;
      if (body.includes("collections = (77)")) {
        return Response.json([
          { id: 50, name: "Series sequel", first_release_date: 4_000_000_000 },
          { id: 5, name: "The game" },
          { id: 51, name: "Series hit", ...out, total_rating_count: 900, cover: { image_id: "co51" } },
        ]);
      }
      if (body.includes("where id = (5);")) {
        return Response.json([{ id: 5, name: "The game", collections: [{ id: 77, name: "Series" }], similar_games: [113112, 60, 51] }]);
      }
      // Similar games come back in id order, not IGDB's.
      return Response.json([{ id: 51, name: "Series hit", ...out }, { id: 60, name: "Alike", ...out }, { ...HADES, genres: [] }]);
    });
    const res = await app.request("/api/lookups/related/5");
    const related = (await res.json()) as RelatedGame[];
    expect(related.map((g) => [g.igdbId, g.relation, g.comingSoon, g.inLibrary])).toEqual([
      [51, "series", false, null],
      [50, "series", true, null],
      [113112, "similar", false, entry.id],
      [60, "similar", false, null],
    ]);
    expect(related[0]?.coverUrl).toBe("/api/lookups/cover/co51");
    // Suggestions are games in their own right, not DLC or editions.
    expect(fake.calls.find((c) => c.body?.includes("id = (113112,60,51)"))?.body).toContain("game_type = (0,4,8,9,10,11) & version_parent = null");

    expect((await app.request("/api/lookups/related/abc")).status).toBe(404);
    await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect((await app.request("/api/lookups/related/5")).status).toBe(409);
  });

  it("turns lookups off (fully offline)", async () => {
    const { app } = await setup();
    const res = await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect(await res.json()).toEqual({ configured: true, enabled: false, available: false });
    expect((await app.request("/api/lookups/search?q=hades")).status).toBe(409);
  });

  it("adds an IGDB game with art and time to beat stored locally", async () => {
    const { app, fake, imagesDir } = await setup();
    const res = await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112, status: "playing" }));
    expect(res.status).toBe(201);
    const entry = (await res.json()) as LibraryEntry;
    expect(entry).toMatchObject({
      status: "playing",
      platforms: [],
      game: {
        source: "igdb",
        sourceId: "113112",
        title: "Hades",
        releaseYear: 2020,
        genres: ["Roguelike", "Action"],
        summary: "Defy the god of the dead.",
        timeToBeat: { rushed: 1200, normal: 1500, complete: 3600 },
      },
    });
    expect(entry.game.coverUrl).toMatch(/^\/api\/images\//);
    expect(entry.game.heroUrl).toBe(entry.game.coverUrl); // same fake bytes, same stored file
    expect(readdirSync(imagesDir)).toHaveLength(1);
    expect(fake.calls.map((c) => c.url)).toContain("https://images.igdb.com/igdb/image/upload/t_1080p/ar9xy.jpg");

    // Search now marks it as in the library.
    const results = (await (await app.request("/api/lookups/search?q=hades")).json()) as GameSearchResult[];
    expect(results[0]?.inLibrary).toBe(entry.id);

    // The same IGDB game again is an exact duplicate, even when forced.
    const again = await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112, force: true }));
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ exact: true, duplicate: { id: entry.id } });
  });

  it("answers a second add of the same game racing the first with a duplicate, not a 500", async () => {
    const { app, imagesDir } = await setup();
    const body = json("POST", { source: "igdb", igdbId: 113112 });
    const [a, b] = await Promise.all([app.request("/api/library", body), app.request("/api/library", { ...body })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const list = (await (await app.request("/api/library")).json()) as LibraryEntry[];
    expect(list).toHaveLength(1);
    // The winner's art is still on disk and still used.
    expect(readdirSync(imagesDir)).toHaveLength(1);
    expect((await app.request(list[0]!.game.coverUrl!)).status).toBe(200);
  });

  it("refuses a custom time to beat when IGDB has one", async () => {
    const { app } = await setup();
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    const res = await app.request(`/api/library/${entry.id}`, json("PATCH", { customTtbMinutes: 60 }));
    expect(res.status).toBe(400);
    // Title comes from IGDB too.
    expect((await app.request(`/api/library/${entry.id}`, json("PATCH", { title: "Hadez" }))).status).toBe(400);
  });

  it("allows a custom time to beat when IGDB has none", async () => {
    const { app } = await setup(fakeIgdb({ ttb: [] }));
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    expect(entry.game.timeToBeat).toBeNull();
    const res = await app.request(`/api/library/${entry.id}`, json("PATCH", { customTtbMinutes: 600 }));
    expect(await res.json()).toMatchObject({ customTtbMinutes: 600 });
  });

  it("warns when a manual game has the same title", async () => {
    const { app } = await setup();
    await app.request("/api/library", json("POST", { source: "manual", title: "HADES" }));
    const res = await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ exact: false });
  });

  it("restores IGDB art over an old upload that replaced it", async () => {
    const { app, database, imagesDir } = await setup();
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    const igdbUrl = entry.game.coverUrl;
    // Before uploads were kept apart, an upload overwrote the IGDB cover and its file.
    const form = new FormData();
    form.set("file", new File([Uint8Array.from([...PNG, 1])], "mine.png", { type: "image/png" }));
    await app.request(`/api/library/${entry.id}/cover`, { method: "PUT", body: form });
    await database.db
      .update(games)
      .set({ coverPath: games.customCoverPath, heroPath: games.customCoverPath, customCoverPath: null })
      .where(eq(games.id, entry.game.id))
      .run();
    expect(readdirSync(imagesDir)).toHaveLength(2);

    const res = await app.request(`/api/library/${entry.id}/art/restore`, { method: "POST" });
    expect(res.status).toBe(200);
    const { game } = (await res.json()) as LibraryEntry;
    expect(game).toMatchObject({ coverUrl: igdbUrl, heroUrl: igdbUrl, customCover: false, customHero: false });
    expect(readdirSync(imagesDir)).toEqual([igdbUrl!.split("/").pop()]);
  });

  it("keeps uploads, and art IGDB no longer has, when restoring", async () => {
    const fake = fakeIgdb();
    const { app, database, imagesDir } = await setup(fake);
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    const form = new FormData();
    form.set("file", new File([Uint8Array.from([...PNG, 2])], "hero.png", { type: "image/png" }));
    const withHero = (await (await app.request(`/api/library/${entry.id}/hero`, { method: "PUT", body: form })).json()) as LibraryEntry;

    // IGDB has dropped the game's artwork (the hero source); the cover is still there.
    const real = vi.mocked(fake.fetch).getMockImplementation()!;
    vi.mocked(fake.fetch).mockImplementation(async (input, init) => {
      if (String(input) === "https://api.igdb.com/v4/games") return Response.json([{ ...HADES, artworks: undefined }]);
      return real(input, init);
    });
    const res = await app.request(`/api/library/${entry.id}/art/restore`, { method: "POST" });
    const { game } = (await res.json()) as LibraryEntry;
    expect(game).toMatchObject({ coverUrl: entry.game.coverUrl, heroUrl: withHero.game.heroUrl, customHero: true });
    const row = await database.db.select({ heroPath: games.heroPath }).from(games).where(eq(games.id, entry.game.id)).get();
    expect(row?.heroPath).not.toBeNull();
    expect(readdirSync(imagesDir)).toHaveLength(2);
  });

  it("only restores art for IGDB games, and needs lookups on", async () => {
    const { app } = await setup();
    const manual = (await (await app.request("/api/library", json("POST", { source: "manual", title: "Mine" }))).json()) as LibraryEntry;
    expect((await app.request(`/api/library/${manual.id}/art/restore`, { method: "POST" })).status).toBe(400);
    const igdb = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect((await app.request(`/api/library/${igdb.id}/art/restore`, { method: "POST" })).status).toBe(409);
  });

  it("drops a reused game row's old uploads", async () => {
    const { app, database } = await setup();
    await database.db.insert(games).values({ source: "igdb", sourceId: "113112", title: "Hades", customCoverPath: `${"0".repeat(32)}.png` }).run();
    const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
    expect(entry.game).toMatchObject({ customCover: false, customHero: false });
  });

  it("reports IGDB being down as a 502", async () => {
    const fake = fakeIgdb();
    const { app } = await setup(fake);
    vi.mocked(fake.fetch).mockImplementation(async () => {
      throw new TypeError("fetch failed");
    });
    const res = await app.request("/api/lookups/search?q=hades");
    expect(res.status).toBe(502);
  });
});
