import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { GameSearchResult, LibraryEntry, LookupStatus } from "@zeta/shared";
import { eq } from "drizzle-orm";
import { games } from "../src/db/schema.ts";
import { IgdbProvider } from "../src/providers/igdb.ts";
import { LookupsOffError } from "../src/providers/types.ts";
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
  platforms: [
    { name: "PC (Microsoft Windows)", abbreviation: "PC" },
    { name: "Nintendo Switch", abbreviation: "Switch" },
  ],
  cover: { image_id: "co2i0p" },
  artworks: [{ image_id: "ar9xy" }],
  involved_companies: [
    { developer: true, company: { id: 500, name: "Supergiant Games" } },
    { developer: false, company: { id: 600, name: "Some Publisher" } },
  ],
  game_modes: [{ name: "Single player" }],
  release_dates: [
    { date: 1600300800, date_format: { id: 0, format: "YYYYMMMMDD" } },
    { date: 1640908800, date_format: { id: 2, format: "YYYY" } },
  ],
  aggregated_rating: 92.6,
  aggregated_rating_count: 61,
  rating: 88.2,
  rating_count: 1734,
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

describe("release day", () => {
  const DEC_31_2027 = Date.UTC(2027, 11, 31) / 1000;
  it.each([
    ["a day", [{ date: DEC_31_2027, date_format: { format: "YYYYMMMMDD" } }], "2027-12-31"],
    ["only a year", [{ date: DEC_31_2027, date_format: { format: "YYYY" } }], null],
    ["only a quarter", [{ date: DEC_31_2027, date_format: { format: "YYYYQ4" } }], null],
    ["a day for a later release only", [{ date: DEC_31_2027 + 86_400, date_format: { format: "YYYYMMMMDD" } }], null],
    ["no release dates", undefined, null],
  ])("is kept only when IGDB knows it: %s", async (_name, release_dates, expected) => {
    const fetch = (async (input: string | URL | Request) =>
      Response.json(
        String(input).startsWith("https://id.twitch.tv/")
          ? { access_token: "tok", expires_in: 5000 }
          : [{ id: 1, name: "Soon", first_release_date: DEC_31_2027, release_dates }],
      )) as typeof globalThis.fetch;
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    expect(await igdb.game(1)).toMatchObject({ releaseYear: 2027, releasedOn: expected });
    expect((await igdb.libraryGames([1]))[0]).toMatchObject({ releaseYear: 2027, releasedOn: expected });
  });
});

it.each([
  ["no ratings", {}, null],
  ["a score nobody is counted behind", { aggregated_rating: 80, aggregated_rating_count: 0 }, null],
  ["a score without a count", { aggregated_rating: 80 }, null],
  ["a score off the scale", { aggregated_rating: 800, aggregated_rating_count: 3 }, null],
  ["a score of 0", { aggregated_rating: 0, aggregated_rating_count: 1 }, { score: 0, count: 1 }],
])("reads critics' ratings: %s", async (_name, ratings, critics) => {
  const fetch = (async (input: string | URL | Request) =>
    Response.json(
      String(input).startsWith("https://id.twitch.tv/") ? { access_token: "tok", expires_in: 5000 } : [{ id: 1, name: "Game", ...ratings }],
    )) as typeof globalThis.fetch;
  const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
  expect(await igdb.game(1)).toMatchObject({ ratings: { critics, players: null } });
  expect((await igdb.libraryGames([1]))[0]).toMatchObject({ ratings: { critics, players: null } });
});

describe("an IGDB answer cut off halfway", () => {
  /** Answers the token, then a games answer whose body breaks when `cut` is called, or when the request is aborted. */
  function cutOff(off?: AbortSignal) {
    let cut!: (err: Error) => void;
    let reading!: () => void;
    const started = new Promise<void>((resolve) => {
      reading = resolve;
    });
    const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000 });
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('[{"id":1,'));
          cut = (err) => controller.error(err);
          init?.signal?.addEventListener("abort", () => cut(new Error("aborted")));
        },
        pull: () => reading(),
      });
      return new Response(body);
    }) as typeof globalThis.fetch;
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0, off);
    return { igdb, started, cut: (err: Error) => cut(err) };
  }

  it("says the connection was lost, not that the answer makes no sense", async () => {
    const { igdb, started, cut } = cutOff();
    const search = igdb.search("hades");
    void started.then(() => cut(Object.assign(new Error("terminated"), { code: "ECONNRESET" })));
    await expect(search).rejects.toThrow("Can't reach IGDB: the connection was dropped");
  });

  it("counts as lookups being off when they were turned off meanwhile", async () => {
    const off = new AbortController();
    const { igdb, started } = cutOff(off.signal);
    const search = igdb.search("hades");
    void started.then(() => off.abort());
    await expect(search).rejects.toBeInstanceOf(LookupsOffError);
  });
});

it("takes the next artwork when the first one has an id that can't be used", async () => {
  const rows = [{ id: 1, name: "Game", cover: { image_id: "../x" }, artworks: [{ image_id: "Bad/Id" }, { image_id: "ar2" }] }];
  const fetch = (async (input: string | URL | Request) =>
    Response.json(String(input).startsWith("https://id.twitch.tv/") ? { access_token: "tok", expires_in: 5000 } : rows)) as typeof globalThis.fetch;
  const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
  expect(await igdb.game(1)).toMatchObject({ coverImageId: null, heroImageId: "ar2" });
});

it("leaves out a date that can't be one, and keeps the game and the others", async () => {
  const day = { format: "YYYYMMMMDD" };
  const rows = [
    { id: 1, name: "Odd", first_release_date: 1e15, release_dates: [{ date: 1e15, date_format: day }] },
    {
      id: 2,
      name: "Hades",
      first_release_date: 1600300800,
      release_dates: [
        { date: 1e15, date_format: day },
        { date: 1600300800, date_format: day },
      ],
    },
  ];
  const fetch = (async (input: string | URL | Request) =>
    Response.json(String(input).startsWith("https://id.twitch.tv/") ? { access_token: "tok", expires_in: 5000 } : rows)) as typeof globalThis.fetch;
  const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
  expect(await igdb.libraryGames([1, 2])).toMatchObject([
    { title: "Odd", releaseYear: null, releasedOn: null },
    { title: "Hades", releaseYear: 2020, releasedOn: "2020-09-17" },
  ]);
  expect(await igdb.game(1)).toMatchObject({ title: "Odd", releaseYear: null, releasedOn: null });
});

it("matches times to beat to library games by id, in one request", async () => {
  const bodies: string[] = [];
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000 });
    if (!url.endsWith("/game_time_to_beats")) return Response.json([1, 2, 3].map((id) => ({ id, name: `Game ${id}` })));
    bodies.push(String(init?.body));
    return Response.json([
      { id: 9, game_id: 3, hastily: 0 },
      { id: 8, game_id: 2, hastily: 72000, normally: 554400 },
    ]);
  }) as typeof globalThis.fetch;
  const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
  expect((await igdb.libraryGames([3, 1, 2])).map((g) => g.timeToBeat)).toEqual([null, { rushed: 1200, normal: 9240, complete: null }, null]);
  expect(bodies).toEqual(["fields game_id,hastily,normally,completely; where game_id = (1,2,3); sort id asc; limit 500;"]);
});

describe("times to beat of library games", () => {
  const timesFor = async (rows: unknown[]) => {
    const fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000 });
      return Response.json(url.endsWith("/game_time_to_beats") ? rows : [1, 2].map((id) => ({ id, name: `Game ${id}` })));
    }) as typeof globalThis.fetch;
    const igdb = new IgdbProvider({ clientId: "id", clientSecret: "s" }, fetch, 0);
    return (await igdb.libraryGames([1, 2])).map((g) => g.timeToBeat);
  };
  const tenHours = { rushed: null, normal: 600, complete: null };

  it.each([
    ["no game_id", { normally: 7200 }],
    ["a game_id that isn't a number", { game_id: "2", normally: 7200 }],
    ["something that isn't a row", null],
  ])("are unknown, not none, for games without a row when one can't be read: %s", async (_name, odd) => {
    expect(await timesFor([{ game_id: 1, normally: 36_000 }, odd])).toEqual([tenHours, undefined]);
  });

  it("are unknown for games without a row when the answer may be cut off", async () => {
    expect(await timesFor(Array.from({ length: 500 }, () => ({ game_id: 1, normally: 36_000 })))).toEqual([tenHours, undefined]);
  });

  it("come from the first row of a game", async () => {
    expect(
      await timesFor([
        { game_id: 1, normally: 36_000 },
        { game_id: 1, normally: 7200 },
      ]),
    ).toEqual([tenHours, null]);
  });

  it("leave out a time that rounds to 0 minutes", async () => {
    expect(await timesFor([{ game_id: 1, hastily: 29, normally: 30, completely: 36_000 }])).toEqual([{ rushed: null, normal: 1, complete: 600 }, null]);
  });
});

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

  it("gives a game's details without saving it", async () => {
    const { app, imagesDir } = await setup();
    const res = await app.request("/api/lookups/game/113112");
    expect(await res.json()).toEqual({
      igdbId: 113112,
      title: "Hades",
      releaseYear: 2020,
      releasedOn: "2020-09-17",
      comingSoon: false,
      studios: ["Supergiant Games"],
      gameModes: ["Single player"],
      genres: ["Roguelike", "Action"],
      platforms: ["PC", "Nintendo Switch"],
      summary: "Defy the god of the dead.",
      coverUrl: "/api/lookups/cover/co2i0p",
      heroUrl: "/api/lookups/hero/ar9xy",
      timeToBeat: { rushed: 1200, normal: 1500, complete: 3600 },
      ratings: { critics: { score: 93, count: 61 }, players: { score: 88, count: 1734 } },
    });
    expect(await (await app.request("/api/library")).json()).toEqual([]);
    expect(readdirSync(imagesDir)).toEqual([]);
    expect((await app.request("/api/lookups/game/abc")).status).toBe(404);
  });

  it("knows a game that isn't out, and one IGDB doesn't have", async () => {
    let rows: object[] = [{ id: 1, name: "Soon", first_release_date: 4_000_000_000 }];
    const fetch = (async (input: string | URL | Request) =>
      Response.json(
        String(input).startsWith("https://id.twitch.tv/") ? { access_token: "tok", expires_in: 5000 } : String(input).endsWith("/games") ? rows : [],
      )) as typeof globalThis.fetch;
    const { app } = await setup({ fetch, calls: [] });
    expect(await (await app.request("/api/lookups/game/1")).json()).toMatchObject({ title: "Soon", comingSoon: true, timeToBeat: null });
    rows = [];
    expect((await app.request("/api/lookups/game/2")).status).toBe(404);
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

  it("turns lookups off (fully offline)", async () => {
    const { app } = await setup();
    const res = await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect(await res.json()).toEqual({ configured: true, enabled: false, available: false });
    expect((await app.request("/api/lookups/search?q=hades")).status).toBe(409);
    expect((await app.request("/api/lookups/game/113112")).status).toBe(409);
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
        releasedOn: "2020-09-17",
        studios: ["Supergiant Games"],
        gameModes: ["Single player"],
        genres: ["Roguelike", "Action"],
        summary: "Defy the god of the dead.",
        timeToBeat: { rushed: 1200, normal: 1500, complete: 3600 },
        ratings: { critics: { score: 93, count: 61 }, players: { score: 88, count: 1734 } },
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

  it("saves the large cover, or the small one when that fails", async () => {
    for (const fails of [false, true]) {
      const fake = fakeIgdb();
      const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const answer = await fake.fetch(input, init);
        return fails && String(input).includes("t_cover_big_2x") ? new Response("", { status: 404 }) : answer;
      }) as typeof globalThis.fetch;
      const { app } = await setup({ ...fake, fetch });
      const entry = (await (await app.request("/api/library", json("POST", { source: "igdb", igdbId: 113112 }))).json()) as LibraryEntry;
      expect(entry.game.coverUrl).toMatch(/^\/api\/images\//);
      const covers = fake.calls.map((c) => c.url).filter((url) => url.includes("cover"));
      const at = (size: string) => `https://images.igdb.com/igdb/image/upload/${size}/co2i0p.jpg`;
      expect(covers).toEqual(fails ? [at("t_cover_big_2x"), at("t_cover_big")] : [at("t_cover_big_2x")]);
    }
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
    await database.db
      .insert(games)
      .values({ source: "igdb", sourceId: "113112", title: "Hades", customCoverPath: `${"0".repeat(32)}.png` })
      .run();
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
