import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ImportItem, ImportJob, ImportJobSummary, LibraryEntry, SteamStatus } from "@zeta/shared";
import { parseCsv, parseDate, rowsFromCsv } from "../src/imports/csv.ts";
import { rowsFromPlayniteJson } from "../src/imports/playnite.ts";
import { cleanUpImports, removeOldImports } from "../src/imports/index.ts";
import { importJobs, playSessions } from "../src/db/schema.ts";
import { Steam } from "../src/steam.ts";
import { HOUR } from "../src/time.ts";
import { PNG, testApp, testDatabase } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const KEY = { apiKey: "0123456789ABCDEF0123456789ABCDEF", steamId: "76561197960287930" };

/** IGDB games the fake knows, by id. */
const IGDB: Record<number, { id: number; name: string; first_release_date?: number; platforms?: { name: string }[] }> = {
  1: { id: 1, name: "Hades", first_release_date: 1600300800, platforms: [{ name: "PC (Microsoft Windows)" }] },
  2: { id: 2, name: "Celeste", first_release_date: 1516838400 },
  3: { id: 3, name: "Doom", first_release_date: 757382400 },
  4: { id: 4, name: "Doom", first_release_date: 1463097600 },
  5: { id: 5, name: "Outer Wilds", first_release_date: 1559001600 },
};
/** Steam app id → IGDB id. */
const STEAM_TO_IGDB: Record<number, number> = { 1145360: 1, 504230: 2, 753640: 5, 1145361: 1, 77: 77, 78: 78 };

/** Fake Twitch, IGDB and Steam. `owned` is what Steam says I own. */
function fakeServices({
  owned = [] as { appid: number; name?: string; playtime_forever: number | null }[],
  /** Owned games Steam only sends when asked for unvetted ones. */
  unvetted = [] as typeof owned,
  steamPrivate = false,
  /** IGDB searches wait for this. */
  gate = Promise.resolve(),
  /** Called for each IGDB search. Return a status to fail it. */
  onSearch = (_title: string): number | undefined | Promise<number | undefined> => undefined,
  /** Called for each IGDB game asked for by id. */
  onGame = (_id: number): void | Promise<void> => undefined,
} = {}) {
  const calls: string[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push(url.startsWith("https://api.steampowered.com/") ? "steam" : `${url} ${body}`);
    if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5000000 });
    if (url.startsWith("https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/")) {
      const q = new URL(url).searchParams;
      if (q.get("key") !== KEY.apiKey) return new Response("Forbidden", { status: 403 });
      const games = q.get("skip_unvetted_apps") === "false" ? [...owned, ...unvetted] : owned;
      return Response.json(steamPrivate ? { response: {} } : { response: { game_count: games.length, games } });
    }
    if (url === "https://api.igdb.com/v4/external_games") {
      const uids = [...body.matchAll(/"(\d+)"/g)].map((m) => Number(m[1]));
      return Response.json(uids.filter((u) => STEAM_TO_IGDB[u]).map((u) => ({ game: STEAM_TO_IGDB[u], uid: String(u) })));
    }
    if (url === "https://api.igdb.com/v4/games") {
      const search = body.match(/^search "([^"]*)"/);
      if (search) {
        await gate;
        const failed = await onSearch(search[1] ?? "");
        // As the real fetch does when the request is called off.
        init?.signal?.throwIfAborted();
        if (failed) return new Response("", { status: failed });
        const q = search[1]!.toLowerCase();
        return Response.json(Object.values(IGDB).filter((g) => g.name.toLowerCase().includes(q)));
      }
      const id = Number(body.match(/where id = (\d+)/)?.[1]);
      await onGame(id);
      init?.signal?.throwIfAborted();
      return Response.json(IGDB[id] ? [IGDB[id]] : []);
    }
    if (url === "https://api.igdb.com/v4/game_time_to_beats") return Response.json([]);
    if (url.startsWith("https://images.igdb.com/")) return new Response(PNG);
    return new Response("nope", { status: 404 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

async function setup({ igdb = true, ...fake }: Parameters<typeof fakeServices>[0] & { igdb?: boolean } = {}) {
  const services = fakeServices(fake);
  const t = await testApp({ fetch: services.fetch });
  if (igdb) expect((await t.app.request("/api/lookups/igdb", json("PUT", { clientId: "id", clientSecret: "s" }))).status).toBe(200);
  return { ...t, services };
}

type App = Awaited<ReturnType<typeof setup>>["app"];

/** Waits until the import has finished its current step. */
async function settled(app: App, id: number): Promise<ImportJob> {
  for (let i = 0; i < 200; i++) {
    const job = (await (await app.request(`/api/imports/${id}`)).json()) as ImportJob;
    if (job.status !== "running" && job.status !== "applying") return job;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("import never settled");
}

async function addGame(app: App, body: object): Promise<LibraryEntry> {
  const res = await app.request("/api/library", json("POST", { status: "backlog", ...body }));
  expect(res.status).toBe(201);
  return (await res.json()) as LibraryEntry;
}

async function enableSteam(app: App) {
  await app.request("/api/steam/enabled", json("PUT", { enabled: true }));
  const res = await app.request("/api/steam/key", json("PUT", KEY));
  expect(res.status).toBe(200);
}

async function uploadCsv(app: App, csv: string, source = "csv") {
  const form = new FormData();
  form.set("file", new File([csv], "games.csv", { type: "text/csv" }));
  form.set("source", source);
  return app.request("/api/imports/file", { method: "POST", body: form });
}

const library = async (app: App) => (await (await app.request("/api/library")).json()) as LibraryEntry[];

describe("CSV parsing", () => {
  it("reads quotes, escaped quotes, line breaks and other delimiters", () => {
    expect(parseCsv('Title,Notes\r\n"Doom, 1993","said ""hi""\nthen left"\n\n')).toEqual([
      ["Title", "Notes"],
      ["Doom, 1993", 'said "hi"\nthen left'],
    ]);
    expect(parseCsv("\uFEFFTitle;Rating\nHades;4.5")).toEqual([
      ["Title", "Rating"],
      ["Hades", "4.5"],
    ]);
    expect(() => parseCsv('Title\n"open')).toThrow(/never closes/);
    // Spaces before a quote (Excel style), and a stray quote after an empty quoted field.
    expect(parseCsv('a, "b,c" ,d\n"" x",e')).toEqual([
      ["a", "b,c", "d"],
      ['x"', "e"],
    ]);
  });

  it("maps Backloggd-style columns, statuses, star ratings and dates", () => {
    const { rows, notice } = rowsFromCsv(
      "Game,Year Released,Rating,Status,Date Played,Platform\n" +
        "Hades,2020,4.5,Completed,2024-03-05,PC\n" +
        "Celeste,,3,Shelved,2024-01-02,Switch\n" +
        ",2021,4,Played,,\n" +
        "Doom,1993,,Abandoned,,\n" +
        "Quake,1996,,Played,2023-07-01,\n",
    );
    expect(notice).toMatch(/1 row had no title/);
    expect(rows).toEqual([
      { title: "Hades", releaseYear: 2020, rating: 9, status: "completed", finishedOn: "2024-03-05", platform: "PC" },
      { title: "Celeste", rating: 6, status: "paused", startedOn: "2024-01-02", platform: "Nintendo Switch" },
      { title: "Doom", releaseYear: 1993, status: "dropped" },
      // "Played" (tried, not finished) imports as Dropped.
      { title: "Quake", releaseYear: 1996, status: "dropped", finishedOn: "2023-07-01" },
    ]);
  });

  it("picks the rating scale from the file", () => {
    const ten = rowsFromCsv("Title,Score\nA,8\nB,3").rows.map((r) => r.rating);
    const hundred = rowsFromCsv("Title,Score\nA,85\nB,30").rows.map((r) => r.rating);
    expect(ten).toEqual([8, 3]);
    expect(hundred).toEqual([9, 3]);
  });

  it("reads decimal commas, and leaves out dates that are still to come", () => {
    const { rows } = rowsFromCsv("Title;Rating;Hours Played;Started;Finished\nHades;4,5;12,5;2024-01-02;2099-01-01\nCeleste;3;1,234;;\n");
    expect(rows).toEqual([
      { title: "Hades", rating: 9, minutesPlayed: 750, startedOn: "2024-01-02" },
      { title: "Celeste", rating: 6 },
    ]);
  });

  it("needs a title column and reads only unambiguous dates", () => {
    expect(() => rowsFromCsv("Name of thing,Rating\nX,1")).toThrow(/title column/i);
    expect(parseDate("2024-02-30")).toBeUndefined();
    expect(parseDate("Feb 30, 2024")).toBeUndefined();
    expect(parseDate("31 June 2024")).toBeUndefined();
    expect(parseDate("Mar 3rd, 2024")).toBe("2024-03-03");
    expect(parseDate("03/04/2024")).toBeUndefined();
    expect(parseDate("2024-03-04T10:00:00Z")).toBe("2024-03-04");
    expect(parseDate("Dec 5, 2024")).toBe("2024-12-05");
    expect(parseDate("5 December 2024")).toBe("2024-12-05");
    expect(parseDate("Q1 2024")).toBeUndefined();
    expect(parseDate("Season 2 2021")).toBeUndefined();
  });

  it("reads a Last Played column as the start or finish date outside Playnite", () => {
    const { rows } = rowsFromCsv("Title,Status,Last Played\nHades,Completed,2024-03-05\nCeleste,Playing,2024-04-01\n");
    expect(rows[0]).toMatchObject({ finishedOn: "2024-03-05" });
    expect(rows[1]).toMatchObject({ startedOn: "2024-04-01" });
  });

  it("caps years, reads yes/no completed columns and says how it read the file", () => {
    const { rows, notice } = rowsFromCsv("Title,Year,Completed,Rating\nA,2999,yes,3\nB,2020,no,\n,2001,,\n");
    expect(rows).toEqual([
      { title: "A", status: "completed", rating: 6 },
      { title: "B", releaseYear: 2020 },
    ]);
    expect(notice).toBe("Ratings read as 0–5 stars. 1 row had no title and was skipped.");
  });
});

describe("Steam settings", () => {
  it("is off by default and needs to be turned on before a key is saved", async () => {
    const { app, services } = await setup();
    expect(await (await app.request("/api/steam")).json()).toEqual({
      enabled: false,
      configured: false,
      steamId: null,
      sync: { enabled: false, syncedAt: null, error: null, moved: null },
      autoImport: { enabled: false, checkedAt: null, error: null, added: null, review: null },
    } satisfies SteamStatus);
    expect((await app.request("/api/steam/key", json("PUT", KEY))).status).toBe(409);
    expect((await app.request("/api/imports/steam", { method: "POST" })).status).toBe(409);
    expect(services.calls).not.toContain("steam");
  });

  it("checks the key with Steam and never returns it", async () => {
    const { app } = await setup();
    await app.request("/api/steam/enabled", json("PUT", { enabled: true }));
    const bad = await app.request("/api/steam/key", json("PUT", { ...KEY, apiKey: "F".repeat(32) }));
    expect(bad.status).toBe(400);
    expect((await app.request("/api/steam/key", json("PUT", { ...KEY, steamId: "123" }))).status).toBe(400);
    const res = await app.request("/api/steam/key", json("PUT", KEY));
    const status = (await res.json()) as SteamStatus;
    expect(status).toMatchObject({ enabled: true, configured: true, steamId: KEY.steamId });
    expect(JSON.stringify(status)).not.toContain(KEY.apiKey);
    const exported = await (await app.request("/api/data/export")).text();
    expect(exported).not.toContain(KEY.apiKey);
  });

  it("explains a private Steam profile", async () => {
    const { app } = await setup({ steamPrivate: true });
    await app.request("/api/steam/enabled", json("PUT", { enabled: true }));
    const res = await app.request("/api/steam/key", json("PUT", KEY));
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toMatch(/same Steam account.*Game details to Public/);
  });

  it("gives the same help when an import finds no games", async () => {
    const { app } = await setup({ owned: [] });
    await app.request("/api/steam/enabled", json("PUT", { enabled: true }));
    await app.request("/api/steam/key", json("PUT", KEY));
    const res = await app.request("/api/imports/steam", { method: "POST" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/no games to import.*same Steam account.*Game details to Public/);
  });
});

describe("Steam import", () => {
  const owned = [
    { appid: 1145360, name: "Hades", playtime_forever: 1500 },
    { appid: 504230, name: "Celeste", playtime_forever: 0 },
    { appid: 753640, name: "Outer Wilds", playtime_forever: 600 },
    { appid: 999, name: "Obscure Thing", playtime_forever: 30 },
  ];

  it("merges by IGDB id and title, adds new games, and never makes duplicates", async () => {
    const { app } = await setup({ owned });
    // Hades from IGDB, played and noted; Celeste added by hand.
    const hades = await addGame(app, { source: "igdb", igdbId: 1, status: "playing" });
    await app.request(`/api/library/${hades.id}`, json("PATCH", { notes: "Escaped once", rating: 10 }));
    await app.request(`/api/library/${hades.id}/sessions`, json("POST", { playedOn: "2026-12-01", minutes: 60, note: null, finished: false }));
    const celeste = await addGame(app, { source: "manual", title: "Celeste", platform: "PC" });
    await enableSteam(app);

    const start = await app.request("/api/imports/steam", { method: "POST" });
    expect(start.status).toBe(202);
    const job = await settled(app, ((await start.json()) as ImportJobSummary).id);
    expect(job.status).toBe("review");
    expect(job.counts).toEqual({ auto: 3, review: 0, notFound: 1 });
    const byTitle = Object.fromEntries(job.items.map((i) => [i.row.title, i]));
    expect(byTitle.Hades!.target).toEqual({ type: "entry", entryId: hades.id });
    expect(byTitle.Celeste!.target).toEqual({ type: "entry", entryId: celeste.id });
    expect(byTitle["Outer Wilds"]!.target).toEqual({ type: "igdb", igdbId: 5 });
    expect(byTitle["Obscure Thing"]).toMatchObject({ state: "notFound", target: { type: "manual" } });

    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    const done = await settled(app, job.id);
    expect(done.status).toBe("done");
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["merged", "merged", "added", "added"]);

    const games = await library(app);
    expect(games).toHaveLength(4);
    const h = games.find((g) => g.id === hades.id)!;
    // Kept: status, notes, rating, play log. Gained: Steam link and playtime.
    expect(h).toMatchObject({ status: "playing", notes: "Escaped once", rating: 10, minutesPlayed: 60, steam: { appId: 1145360, minutes: 1500 } });
    const ow = games.find((g) => g.game.title === "Outer Wilds")!;
    expect(ow).toMatchObject({ status: "backlog", storefront: "Steam", platforms: ["PC"], game: { source: "igdb" }, startedOn: null });

    // Again: everything is linked now, so it all merges and playtime updates.
    owned[0]!.playtime_forever = 1600;
    const again = await settled(app, ((await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary).id);
    expect(again.counts).toEqual({ auto: 4, review: 0, notFound: 0 });
    await app.request(`/api/imports/${again.id}/apply`, { method: "POST" });
    await settled(app, again.id);
    const after = await library(app);
    expect(after).toHaveLength(4);
    expect(after.find((g) => g.id === hades.id)!.steam).toEqual({ appId: 1145360, minutes: 1600, counted: false });
    owned[0]!.playtime_forever = 1500;
  });

  it("never replaces an existing Steam link, and says so", async () => {
    const { app } = await setup({
      owned: [
        { appid: 1145360, name: "Hades", playtime_forever: 100 },
        { appid: 1145361, name: "Hades (Re-release)", playtime_forever: 5 },
      ],
    });
    const hades = await addGame(app, { source: "igdb", igdbId: 1 });
    await enableSteam(app);
    const job = await settled(app, ((await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary).id);
    expect(job.items.map((i) => i.target)).toEqual([
      { type: "entry", entryId: hades.id },
      { type: "entry", entryId: hades.id },
    ]);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    const done = await settled(app, job.id);
    expect(done.items[1]!.result).toMatchObject({ outcome: "merged", note: expect.stringMatching(/link wasn't changed. Its Steam playtime wasn't added/) });
    expect((await library(app))[0]!.steam).toEqual({ appId: 1145360, minutes: 100, counted: false });
  });

  it("imports new and small games Steam leaves out unless asked", async () => {
    const { app } = await setup({
      owned: [{ appid: 1145360, name: "Hades", playtime_forever: 0 }],
      unvetted: [{ appid: 5124540, name: "Too Much Baggage", playtime_forever: 30 }],
    });
    await enableSteam(app);
    const job = await settled(app, ((await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary).id);
    expect(job.items.map((it) => it.row.title)).toEqual(["Hades", "Too Much Baggage"]);
    expect(job.notice).toBeNull();
  });

  const HADES_OWNED = { appid: 1145360, name: "Hades", playtime_forever: 0 };
  const nameless = (n: number) => Array.from({ length: n }, (_, i) => ({ appid: i + 1, playtime_forever: 0 }));
  const LOOK_UP = "Look up these app ids on Steam to add them by hand:";

  it.each([
    [
      "with the app id when it can be read",
      [
        { appid: 42, playtime_forever: 0 },
        { appid: 77, name: "Odd", playtime_forever: null },
        { appid: -1, name: "Bad id", playtime_forever: 0 },
      ],
      `3 games were left out because Steam didn't send enough about them. ${LOOK_UP} 42, 77.`,
    ],
    [
      "without offering to add one that has no app id",
      [{ appid: -1, name: "Bad id", playtime_forever: 0 }],
      "1 game was left out because Steam didn't send enough about it.",
    ],
    [
      "listing at most 10 app ids",
      nameless(12),
      `12 games were left out because Steam didn't send enough about them. ${LOOK_UP} 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 and 2 more.`,
    ],
  ])("says when Steam sends games that can't be imported, %s", async (_, leftOut, notice) => {
    const { app } = await setup({ owned: [HADES_OWNED, ...leftOut] });
    await enableSteam(app);
    const job = await settled(app, ((await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary).id);
    expect(job.items.map((it) => it.row.title)).toEqual(["Hades"]);
    expect(job.notice).toBe(notice);
  });

  it("doesn't blame the key or privacy settings when every game was left out", async () => {
    const { app } = await setup({ owned: nameless(1) });
    await enableSteam(app);
    const res = await app.request("/api/imports/steam", { method: "POST" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe(`1 game was left out because Steam didn't send enough about it. ${LOOK_UP} 1.`);
  });

  it("says both that a big library was cut and that games were left out", async () => {
    const big = Array.from({ length: 5001 }, (_, i) => ({ appid: 10_000 + i, name: `Game ${i}`, playtime_forever: i }));
    const { app } = await setup({ igdb: false, owned: [...big, ...nameless(1)] });
    await enableSteam(app);
    const start = (await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary;
    expect(start.notice).toMatch(/^Your Steam library has 5,001 games\. .* you played most\. 1 game was left out/);
    await settled(app, start.id);
  });

  it("turning Steam import off removes the saved key", async () => {
    const { app } = await setup();
    await enableSteam(app);
    const off = (await (await app.request("/api/steam/enabled", json("PUT", { enabled: false }))).json()) as SteamStatus;
    expect(off).toMatchObject({ enabled: false, configured: false, steamId: null });
  });

  it("takes the 5,000 most played games of a bigger library, and says so", async () => {
    const big = Array.from({ length: 5001 }, (_, i) => ({ appid: 10_000 + i, name: `Game ${i}`, playtime_forever: i }));
    const { app } = await setup({ igdb: false, owned: big });
    await enableSteam(app);
    const start = await app.request("/api/imports/steam", { method: "POST" });
    expect(start.status).toBe(202);
    const job = await settled(app, ((await start.json()) as ImportJobSummary).id);
    expect(job.notice).toBe("Your Steam library has 5,001 games. This import has the 5,000 you played most.");
    expect(job.items).toHaveLength(5000);
    expect(job.items.some((i) => i.row.title === "Game 0")).toBe(false);
  });

  it("sends a same-title game on another platform to review", async () => {
    const { app } = await setup({ owned: [{ appid: 504230, name: "Celeste", playtime_forever: 0 }] });
    const sw = await addGame(app, { source: "manual", title: "Celeste", platform: "Nintendo Switch" });
    await enableSteam(app);
    const job = await settled(app, ((await (await app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary).id);
    expect(job.items[0]).toMatchObject({ state: "review", target: { type: "igdb", igdbId: 2 } });
    expect(job.items[0]!.candidates.map((c) => c.type)).toEqual(["igdb", "entry"]);

    // I say it's the same game: merge.
    const res = await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, target: { type: "entry", entryId: sw.id } }] }));
    expect(res.status).toBe(200);
    // Only the changed item comes back.
    expect(((await res.json()) as { items: ImportItem[] }).items.map((i) => i.index)).toEqual([0]);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    await settled(app, job.id);
    const games = await library(app);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ platforms: ["Nintendo Switch"], steam: { appId: 504230, minutes: 0 } });
  });
});

describe("Steam auto-import", () => {
  const HADES = { appid: 1145360, name: "Hades", playtime_forever: 100 };
  const CELESTE = { appid: 504230, name: "Celeste", playtime_forever: 0 };
  const OUTER = { appid: 753640, name: "Outer Wilds", playtime_forever: 0 };
  const OBSCURE = { appid: 999, name: "Obscure Thing", playtime_forever: 0 };

  /** Auto-import turned on while I own Hades. Push to `owned` to buy a game. */
  async function autoSetup(fake: Parameters<typeof fakeServices>[0] = {}) {
    const owned: { appid: number; name?: string; playtime_forever: number | null }[] = [HADES];
    const services = fakeServices({ owned, ...fake });
    const database = await testDatabase();
    // Kept, to run what the schedule runs.
    const schedule = new Steam(database.db, services.fetch);
    const t = await testApp({ database, fetch: services.fetch, steam: schedule });
    await t.app.request("/api/lookups/igdb", json("PUT", { clientId: "id", clientSecret: "s" }));
    await enableSteam(t.app);
    const steam = async (path: string, init: RequestInit) => (await (await t.app.request(`/api/steam${path}`, init)).json()) as SteamStatus;
    const setAuto = (enabled: boolean) => steam("/auto-import", json("PUT", { enabled }));
    const check = () => steam("/sync", { method: "POST" });
    const jobs = async () => (await (await t.app.request("/api/imports")).json()) as ImportJobSummary[];
    const titles = async () => (await library(t.app)).map((e) => e.game.title).sort();
    const on = await setAuto(true);
    return { ...t, services, schedule, owned, steam, setAuto, check, jobs, titles, on };
  }

  it("is off by default, and needs Steam import and a key", async () => {
    const { app } = await setup();
    expect((await app.request("/api/steam/auto-import", json("PUT", { enabled: true }))).status).toBe(409);
  });

  it("adds only games bought after it was turned on, to the backlog", async () => {
    const t = await autoSetup();
    expect(t.on.autoImport).toMatchObject({ enabled: true, error: null, added: null, review: null });
    expect(t.on.sync.enabled).toBe(false);
    expect((await t.check()).autoImport.added).toBeNull();
    expect(await t.titles()).toEqual([]);

    t.owned.push(CELESTE);
    const s = await t.check();
    expect(s.autoImport).toMatchObject({ error: null, added: { titles: ["Celeste"] }, review: null });
    expect(await library(t.app)).toMatchObject([{ status: "backlog", storefront: "Steam", game: { title: "Celeste" }, steam: { appId: 504230 } }]);
    expect(await t.jobs()).toMatchObject([{ source: "steam", label: "New games", status: "done", progress: { done: 1, total: 1 } }]);

    // Nothing new: nothing happens, and IGDB isn't asked.
    t.services.calls.length = 0;
    await t.check();
    expect(t.services.calls).toEqual(["steam"]);
    expect(await t.jobs()).toHaveLength(1);
  });

  it("never brings back a deleted game, also when Steam leaves it out for a while", async () => {
    const t = await autoSetup();
    t.owned.push(CELESTE);
    await t.check();
    const [celeste] = await library(t.app);
    await t.app.request(`/api/library/${celeste!.id}`, { method: "DELETE" });
    await t.check();
    t.owned.pop();
    await t.check();
    t.owned.push(CELESTE);
    await t.check();
    expect(await t.titles()).toEqual([]);
  });

  it("puts unsure matches up for review, and never again once discarded", async () => {
    const t = await autoSetup();
    t.owned.push(CELESTE, OBSCURE);
    const s = await t.check();
    expect(await t.titles()).toEqual(["Celeste"]);
    expect(s.autoImport.added?.titles).toEqual(["Celeste"]);
    const review = s.autoImport.review!;
    expect(review.games).toBe(1);
    const job = await settled(t.app, review.jobId!);
    expect(job).toMatchObject({ status: "review", items: [{ index: 0, state: "notFound", row: { title: "Obscure Thing" } }] });

    await t.app.request(`/api/imports/${job.id}`, { method: "DELETE" });
    expect((await t.check()).autoImport.review).toBeNull();
    expect(await t.titles()).toEqual(["Celeste"]);
  });

  it("adds a reviewed game as any import does", async () => {
    const t = await autoSetup();
    t.owned.push(OBSCURE);
    const { jobId } = (await t.check()).autoImport.review!;
    await t.app.request(`/api/imports/${jobId}/apply`, { method: "POST" });
    expect((await settled(t.app, jobId!)).status).toBe("done");
    expect(await t.titles()).toEqual(["Obscure Thing"]);
    expect((await t.check()).autoImport.review).toBeNull();
  });

  it("merges into a game I already have and keeps its status", async () => {
    const t = await autoSetup();
    const mine = await addGame(t.app, { source: "igdb", igdbId: 2, status: "wishlist" });
    t.owned.push(CELESTE);
    expect((await t.check()).autoImport.added).toBeNull();
    expect(await library(t.app)).toMatchObject([{ id: mine.id, status: "wishlist", steam: { appId: 504230 } }]);
  });

  it("leaves games of a Steam import I'm reviewing to me", async () => {
    const t = await autoSetup();
    t.owned.push(CELESTE);
    const { id } = (await (await t.app.request("/api/imports/steam", { method: "POST" })).json()) as ImportJobSummary;
    await settled(t.app, id);
    await t.check();
    await t.app.request(`/api/imports/${id}`, { method: "DELETE" });
    await t.check();
    expect(await t.titles()).toEqual([]);
  });

  it("tries again after IGDB fails, and leaves nothing behind meanwhile", async () => {
    let failing = true;
    const t = await autoSetup({ onSearch: () => (failing ? 500 : undefined) });
    // Matched by title: Steam's id isn't known to IGDB.
    t.owned.push({ appid: 42, name: "Outer Wilds", playtime_forever: 0 });
    const s = await t.check();
    expect(s.autoImport.error).toMatch(/IGDB/);
    expect(await t.jobs()).toEqual([]);
    failing = false;
    // By title only, so it isn't sure.
    expect((await t.check()).autoImport).toMatchObject({ error: null, added: null, review: { games: 1 } });
  });

  it("keeps the others when one game can't be added, and tries that one again", async () => {
    let failing = true;
    const t = await autoSetup({
      onGame: (id) => {
        if (failing && id === 5) throw new TypeError("fetch failed");
      },
    });
    t.owned.push(CELESTE, OUTER);
    const s = await t.check();
    expect(s.autoImport.error).toMatch(/^IGDB didn't answer about Outer Wilds\./);
    expect(await t.titles()).toEqual(["Celeste"]);
    failing = false;
    expect((await t.check()).autoImport).toMatchObject({ error: null, added: { titles: ["Outer Wilds"] } });
    expect(await t.titles()).toEqual(["Celeste", "Outer Wilds"]);
  });

  it("asks before merging or adding by title alone", async () => {
    const t = await autoSetup();
    const doom = await addGame(t.app, { source: "igdb", igdbId: 3, status: "paused", platform: "PC" });
    // IGDB doesn't know these apps yet.
    t.owned.push({ appid: 379720, name: "DOOM", playtime_forever: 0 }, { appid: 42, name: "Outer Wilds", playtime_forever: 0 });
    const s = await t.check();
    expect(s.autoImport).toMatchObject({ added: null, review: { games: 2 } });
    expect(await library(t.app)).toMatchObject([{ id: doom.id, steam: null }]);
    const { items } = await settled(t.app, s.autoImport.review!.jobId!);
    expect(items.map((it) => it.reason)).toEqual(["Same title already in your library", "Found on IGDB by its title only"]);
  });

  it("isn't held up by a title IGDB can't answer for, nor asks Steam more often for it", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T12:00:00Z") });
    try {
      const t = await autoSetup({ onSearch: () => 400 });
      t.owned.push({ appid: 42, name: "Odd / Title", playtime_forever: 0 }, CELESTE);
      const s = await t.check();
      expect(await t.titles()).toEqual(["Celeste"]);
      expect(s.autoImport.error).toMatch(/^IGDB didn't answer about Odd \/ Title\./);
      t.services.calls.length = 0;
      vi.setSystemTime(Date.now() + 2 * HOUR);
      await t.schedule.syncIfDue();
      expect(t.services.calls).toEqual([]);
      vi.setSystemTime(Date.now() + 4 * HOUR);
      await t.schedule.syncIfDue();
      expect(t.services.calls).toContain("steam");
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts a game IGDB no longer has up for review", async () => {
    const t = await autoSetup();
    t.owned.push({ appid: 77, name: "Gone Game", playtime_forever: 0 });
    const s = await t.check();
    expect(s.autoImport).toMatchObject({ error: null, review: { games: 1 } });
    const { items } = await settled(t.app, s.autoImport.review!.jobId!);
    expect(items[0]).toMatchObject({ target: { type: "manual" }, reason: "Couldn't be added: IGDB has no game with that id" });
  });

  it.each(["auto-import", "lookups"] as const)("stops adding when %s goes off halfway", async (what) => {
    let turnOff = async () => {};
    const t = await autoSetup({ onGame: (id) => (id === 2 ? turnOff() : undefined) });
    turnOff = async () => {
      await t.app.request(what === "lookups" ? "/api/lookups/enabled" : "/api/steam/auto-import", json("PUT", { enabled: false }));
    };
    t.owned.push(CELESTE, OUTER);
    await t.check();
    if (what === "lookups") {
      // Not added by hand without asking: the next check asks.
      expect(await t.titles()).toEqual([]);
      expect((await t.check()).autoImport.review).toMatchObject({ games: 2 });
    } else {
      expect(await t.titles()).toEqual(["Celeste"]);
      expect(await t.jobs()).toMatchObject([{ label: "New games", status: "done", progress: { total: 1 } }]);
    }
  });

  it("keeps a review through a restart and past the 30 days", async () => {
    const t = await autoSetup();
    t.owned.push(OBSCURE);
    const { jobId } = (await t.check()).autoImport.review!;
    const { db } = t.database;
    await db.update(importJobs).set({ status: "applying", progressDone: 0, createdAt: "2026-01-01T00:00:00.000Z" }).run();
    expect(await cleanUpImports(db)).toEqual({ interrupted: 0, removed: 0 });
    expect(await settled(t.app, jobId!)).toMatchObject({ status: "review", items: [{ row: { title: "Obscure Thing" } }] });
    // Once imported it goes like any other.
    await t.app.request(`/api/imports/${jobId}/apply`, { method: "POST" });
    await settled(t.app, jobId!);
    expect(await removeOldImports(db)).toBe(1);
  });

  it("adds a reviewed game once when a restart cuts off its import after it was added", async () => {
    const t = await autoSetup();
    t.owned.push(OBSCURE);
    const { jobId } = (await t.check()).autoImport.review!;
    const { db } = t.database;
    const before = await db.select().from(importJobs).get();
    const apply = async () => {
      await t.app.request(`/api/imports/${jobId}/apply`, { method: "POST" });
      return settled(t.app, jobId!);
    };
    await apply();
    // As it was before the result was saved.
    await db
      .update(importJobs)
      .set({ ...before, status: "applying" })
      .run();
    await cleanUpImports(db);
    expect((await apply()).items[0]!.result).toMatchObject({ outcome: "merged" });
    expect(await library(t.app)).toMatchObject([{ game: { title: "Obscure Thing" }, steam: { appId: 999 } }]);
  });

  it("stops asking IGDB after a few failures in a row", async () => {
    const asked: number[] = [];
    const t = await autoSetup({
      onGame: (id) => {
        asked.push(id);
        throw new TypeError("fetch failed");
      },
    });
    t.owned.push(CELESTE, OUTER, { appid: 77, name: "Gone Game", playtime_forever: 0 }, { appid: 78, name: "Fourth", playtime_forever: 0 });
    expect((await t.check()).autoImport.error).toMatch(/^IGDB didn't answer about Celeste and 3 more\./);
    expect(new Set(asked)).toEqual(new Set([2, 5, 77]));
  });

  it("waits for another import without calling it an error", async () => {
    let open = () => {};
    const gate = new Promise<void>((r) => {
      open = r;
    });
    const t = await autoSetup({ gate });
    const { id } = (await (await uploadCsv(t.app, "Title\nSomething")).json()) as ImportJobSummary;
    t.owned.push(CELESTE);
    const s = await t.check();
    expect(s.autoImport).toEqual(t.on.autoImport);
    open();
    await settled(t.app, id);
    expect((await t.check()).autoImport.added?.titles).toEqual(["Celeste"]);
  });

  it("says why another import can't start while it adds games", async () => {
    let during: Response | undefined;
    let start = async () => {};
    const t = await autoSetup({ onGame: () => start() });
    start = async () => {
      during ??= await uploadCsv(t.app, "Title\nSomething");
    };
    t.owned.push(CELESTE);
    await t.check();
    expect(during?.status).toBe(409);
    expect(await during?.json()).toMatchObject({ error: expect.stringMatching(/adding new Steam games/) });
  });

  it("leaves a Steam game skipped in a file import to me", async () => {
    const t = await autoSetup();
    const { id } = (await (await uploadCsv(t.app, "Title,Steam App ID\nCeleste,504230")).json()) as ImportJobSummary;
    expect((await settled(t.app, id)).items[0]!.row.steamAppId).toBe(504230);
    await t.app.request(`/api/imports/${id}`, { method: "DELETE" });
    t.owned.push(CELESTE);
    await t.check();
    expect(await t.titles()).toEqual([]);
  });

  it("doesn't take an empty answer for my library when turned on", async () => {
    const hidden: { appid: number; name?: string; playtime_forever: number | null }[] = [];
    const t = await autoSetup({ owned: hidden });
    expect(t.on.autoImport).toMatchObject({ enabled: true, checkedAt: null, error: expect.stringMatching(/^Steam sent no games/) });
    hidden.push(HADES, CELESTE);
    expect((await t.check()).autoImport).toMatchObject({ error: null, added: null });
    hidden.push(OUTER);
    await t.check();
    expect(await t.titles()).toEqual(["Outer Wilds"]);
  });

  it("waits for a game Steam sends without a name", async () => {
    const t = await autoSetup();
    t.owned.push({ appid: 504230, playtime_forever: 0 });
    expect((await t.check()).autoImport.error).toBeNull();
    t.owned[1]!.name = "Celeste";
    await t.check();
    expect(await t.titles()).toEqual(["Celeste"]);
  });

  it("starts over when turned off and on, and stops with the key", async () => {
    const t = await autoSetup();
    await t.setAuto(false);
    t.owned.push(CELESTE);
    await t.setAuto(true);
    await t.check();
    expect(await t.titles()).toEqual([]);
    expect((await t.steam("/key", { method: "DELETE" })).autoImport.enabled).toBe(false);
  });

  it("adds nothing when turned off while matching", async () => {
    let open = () => {};
    const searching = Promise.withResolvers<void>();
    const gate = new Promise<void>((r) => {
      open = r;
    });
    const t = await autoSetup({
      onSearch: () => {
        searching.resolve();
        return gate.then(() => undefined);
      },
    });
    t.owned.push({ appid: 42, name: "Outer Wilds", playtime_forever: 0 });
    const checking = t.check();
    await searching.promise;
    await t.setAuto(false);
    open();
    expect((await checking).autoImport).toMatchObject({ enabled: false, checkedAt: null, error: null });
    expect(await t.titles()).toEqual([]);
  });

  it("with sync on too, counts play after the game was added as new play, from one request", async () => {
    const t = await autoSetup();
    await t.steam("/sync", json("PUT", { enabled: true }));
    t.owned.push({ ...CELESTE });
    t.services.calls.length = 0;
    await t.check();
    expect(t.services.calls.filter((c) => c === "steam")).toHaveLength(1);
    t.owned[1]!.playtime_forever = 30;
    await t.check();
    expect(await library(t.app)).toMatchObject([{ status: "playing", minutesLogged: 30 }]);
  });
});

describe("file import", () => {
  it("doesn't merge a same-title game from another year (a remake) on its own", async () => {
    const { app } = await setup({ igdb: false });
    const remake = await addGame(app, { source: "manual", title: "Doom", releaseYear: 2016 });
    const job = await settled(app, ((await (await uploadCsv(app, "Title,Year\nDoom,1993\nDoom,2016\n")).json()) as ImportJobSummary).id);
    expect(job.items[0]).toMatchObject({ state: "review", reason: "Same title, different year (1993 vs 2016)" });
    expect(job.items[1]).toMatchObject({ state: "auto", target: { type: "entry", entryId: remake.id } });
  });

  it("matches titles on IGDB, asks about unsure ones, and keeps the file's details", async () => {
    const { app } = await setup();
    const res = await uploadCsv(
      app,
      "Game,Year Released,Rating,Status,Date Played\nHades,2020,4.5,Completed,2024-03-05\nDoom,,2,Abandoned,\nNot A Real Game,,,Backlog,\n",
      "backloggd",
    );
    expect(res.status).toBe(202);
    const job = await settled(app, ((await res.json()) as ImportJobSummary).id);
    expect(job).toMatchObject({ source: "backloggd", label: "games.csv", counts: { auto: 1, review: 1, notFound: 1 } });
    const doom = job.items[1]!;
    expect(doom.reason).toMatch(/Several IGDB games/);
    expect(doom.candidates.map((c) => c.type === "igdb" && c.igdbId)).toEqual([3, 4]);

    // Pick the 2016 Doom and set it to Playing, skip the unknown one.
    const res2 = await app.request(
      `/api/imports/${job.id}`,
      json("PATCH", {
        changes: [
          { index: 1, target: { type: "igdb", igdbId: 4 }, status: "playing" },
          { index: 2, target: { type: "skip" } },
        ],
      }),
    );
    expect(res2.status).toBe(200);
    expect((await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0 }] }))).status).toBe(400);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    const done = await settled(app, job.id);
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["added", "added", "skipped"]);
    const games = await library(app);
    expect(games).toHaveLength(2);
    // Finished games keep their own finish date, not today.
    expect(games.find((g) => g.game.title === "Hades")).toMatchObject({ status: "completed", rating: 9, finishedOn: "2024-03-05" });
    expect(games.find((g) => g.game.title === "Doom")).toMatchObject({ status: "playing", rating: 4, game: { releaseYear: 2016 } });
  });

  it("leaves out a finish date that no longer fits a status changed on review", async () => {
    const { app } = await setup({ igdb: false });
    const job = await settled(
      app,
      ((await (await uploadCsv(app, "Title,Status,Started,Finished\nHades,Completed,2024-01-02,2024-03-05\n")).json()) as ImportJobSummary).id,
    );
    await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, status: "paused" }] }));
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    await settled(app, job.id);
    expect((await library(app))[0]).toMatchObject({ status: "paused", startedOn: "2024-01-02", finishedOn: null });
  });

  it("works fully offline: everything not in the library is added by hand", async () => {
    const { app, services } = await setup({ igdb: false });
    await addGame(app, { source: "manual", title: "Celeste", status: "completed" });
    const job = await settled(app, ((await (await uploadCsv(app, "Title,Notes\nCeleste,great\nHades,\nHades,dup row\n")).json()) as ImportJobSummary).id);
    expect(job.items.map((i) => i.state)).toEqual(["auto", "notFound", "notFound"]);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    const done = await settled(app, job.id);
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["merged", "added", "merged"]);
    const games = await library(app);
    expect(games).toHaveLength(2);
    expect(games.find((g) => g.game.title === "Celeste")).toMatchObject({ status: "completed", notes: "great" });
    expect(games.find((g) => g.game.title === "Hades")).toMatchObject({ notes: "dup row", game: { source: "manual" } });
    expect(services.calls.filter((c) => !c.startsWith("https://id.twitch"))).toEqual([]);
  });

  it("rejects bad files with a clear message", async () => {
    const { app } = await setup({ igdb: false });
    expect(((await (await uploadCsv(app, "Foo,Bar\n1,2")).json()) as { error: string }).error).toMatch(/title column/);
    expect((await uploadCsv(app, "Title\nA", "goodreads")).status).toBe(400);
    const form = new FormData();
    form.set("file", new File([new Uint8Array([0x54, 0xff, 0xfe])], "x.csv"));
    form.set("source", "csv");
    expect(((await (await app.request("/api/imports/file", { method: "POST", body: form })).json()) as { error: string }).error).toMatch(/UTF-8/);
  });

  it("only changes an import while it waits for review, and can discard it", async () => {
    const { app } = await setup({ igdb: false });
    const job = await settled(app, ((await (await uploadCsv(app, "Title,Notes\nA,secret\nB,\n")).json()) as ImportJobSummary).id);
    // Two quick choices: neither is lost.
    await Promise.all([
      app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, target: { type: "skip" } }] })),
      app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 1, target: { type: "skip" } }] })),
    ]);
    expect((await settled(app, job.id)).items.map((i) => i.target.type)).toEqual(["skip", "skip"]);
    await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, target: { type: "manual" } }] }));
    const bad = await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 5, target: { type: "skip" } }] }));
    expect(bad.status).toBe(400);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    const done = await settled(app, job.id);
    // Once done, only titles and outcomes are kept.
    expect(JSON.stringify(done.items)).not.toContain("secret");
    expect(done.items.map((i) => [i.row.title, i.result?.outcome])).toEqual([
      ["A", "added"],
      ["B", "skipped"],
    ]);
    const summary = (await (await app.request(`/api/imports/${job.id}/status`)).json()) as ImportJobSummary;
    expect(summary).toMatchObject({ status: "done", counts: { auto: 0, review: 0, notFound: 2 } });
    expect(summary).not.toHaveProperty("items");
    expect((await app.request(`/api/imports/${job.id}/apply`, { method: "POST" })).status).toBe(409);
    expect((await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, target: { type: "skip" } }] }))).status).toBe(409);
    const list = (await (await app.request("/api/imports")).json()) as ImportJobSummary[];
    expect(list.map((j) => j.id)).toEqual([job.id]);
    expect((await app.request(`/api/imports/${job.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await app.request(`/api/imports/${job.id}`)).status).toBe(404);
  });

  it("keeps going when IGDB doesn't answer for a title, and retries it once", async () => {
    const asked: string[] = [];
    let blips = 1;
    const { app } = await setup({
      onSearch: (t) => {
        asked.push(t);
        if (t === "Hades" && blips-- > 0) return 503;
        return t === "Celeste" ? 503 : undefined;
      },
    });
    const { id } = (await (await uploadCsv(app, "Title\nHades\nCeleste\nOuter Wilds\n")).json()) as ImportJobSummary;
    const job = await settled(app, id);
    expect(job.status).toBe("review");
    expect(job.items.map((i) => [i.row.title, i.state, i.target.type])).toEqual([
      ["Hades", "auto", "igdb"],
      ["Celeste", "review", "manual"],
      ["Outer Wilds", "auto", "igdb"],
    ]);
    expect(job.items[1]?.reason).toMatch(/IGDB didn't answer/);
    expect(asked).toEqual(["Hades", "Hades", "Celeste", "Celeste", "Outer Wilds"]);
  });

  it("stops asking once IGDB is down, keeping what was matched; fails when it never answered", async () => {
    let asked = 0;
    let down = false;
    const { app } = await setup({
      onSearch: (t) => {
        asked++;
        return down || t !== "Hades" ? 503 : undefined;
      },
    });
    const csv = `Title\nHades\n${Array.from({ length: 20 }, (_, i) => `Game ${i}`).join("\n")}\n`;
    const job = await settled(app, ((await (await uploadCsv(app, csv)).json()) as ImportJobSummary).id);
    expect(job).toMatchObject({ status: "review", counts: { auto: 1, review: 20, notFound: 0 } });
    expect(asked).toBe(1 + 3 * 2);
    down = true;
    expect(await settled(app, ((await (await uploadCsv(app, csv)).json()) as ImportJobSummary).id)).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/503/),
    });
  });

  it("sends nothing more to IGDB once lookups are turned off or the key is deleted", async () => {
    for (const off of [json("PUT", { enabled: false }), { method: "DELETE" }]) {
      let asked = 0;
      const { app, services } = await setup({
        onSearch: async () => {
          if (++asked === 2) await app.request(off.method === "PUT" ? "/api/lookups/enabled" : "/api/lookups/igdb", off);
          return undefined;
        },
      });
      const job = await settled(app, ((await (await uploadCsv(app, "Title\nHades\nCeleste\nOuter Wilds\nDoom\n")).json()) as ImportJobSummary).id);
      expect(job.status).toBe("review");
      expect(job.items.map((i) => i.reason)).toEqual([null, "Game lookups are off", "Game lookups are off", "Game lookups are off"]);
      expect(asked).toBe(2);
      const before = services.calls.length;
      // Hades was matched on IGDB before that, so nothing is imported yet and the matches are kept.
      expect((await app.request(`/api/imports/${job.id}/apply`, { method: "POST" })).status).toBe(409);
      expect((await settled(app, job.id)).status).toBe("review");
      await app.request(`/api/imports/${job.id}`, json("PATCH", { changes: [{ index: 0, target: { type: "manual" } }] }));
      await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
      expect((await settled(app, job.id)).items.map((i) => i.result?.outcome)).toEqual(["added", "added", "added", "added"]);
      expect(services.calls).toHaveLength(before);
    }
  });

  it("adds the rest by hand, with their details, when lookups are turned off while importing", async () => {
    let asked = 0;
    const { app } = await setup({
      onGame: async () => {
        if (++asked === 2) await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
      },
    });
    const csv = "Title,Rating,Notes\nHades,5,one\nCeleste,4,two\nOuter Wilds,3,three\n";
    const { id } = (await (await uploadCsv(app, csv)).json()) as ImportJobSummary;
    const { items } = await settled(app, id);
    expect(items.map((i) => i.target.type)).toEqual(["igdb", "igdb", "igdb"]);
    await app.request(`/api/imports/${id}/apply`, { method: "POST" });
    const done = await settled(app, id);
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["added", "added", "added"]);
    expect(done.items[2]?.result).toMatchObject({ note: expect.stringMatching(/^Game lookups were turned off, so it was added by hand/) });
    expect(done.items[0]?.result).not.toHaveProperty("note");
    expect((await library(app)).map((e) => [e.game.title, e.game.source, e.rating, e.notes]).sort()).toEqual([
      ["Celeste", "manual", 8, "two"],
      ["Hades", "igdb", 10, "one"],
      ["Outer Wilds", "manual", 6, "three"],
    ]);
    expect(asked).toBe(2);
  });

  it("adds a game listed twice only once when lookups are turned off while importing", async () => {
    let off = false;
    const { app } = await setup({
      // Hades is added from IGDB first; lookups go off at the next game.
      onGame: async (id) => {
        if (id !== 1 && !off) {
          off = true;
          await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
        }
      },
    });
    const { id } = (await (
      await uploadCsv(app, "Title,Platform\nHades,PC\nCeleste,PC\nHades,Switch\nCeleste,Switch\nCeleste: Farewell,PS5\n")
    ).json()) as ImportJobSummary;
    const { items } = await settled(app, id);
    // The last row has another title, but I say it's the same IGDB game.
    const target = items[1]?.target;
    expect(target?.type).toBe("igdb");
    await app.request(`/api/imports/${id}`, json("PATCH", { changes: [{ index: 4, target }] }));
    await app.request(`/api/imports/${id}/apply`, { method: "POST" });
    const done = await settled(app, id);
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["added", "added", "merged", "merged", "merged"]);
    expect(done.items[1]?.result).toMatchObject({ note: expect.stringMatching(/it was added by hand/) });
    // Merged, not added by hand.
    for (const i of [3, 4]) expect(done.items[i]?.result).not.toHaveProperty("note");
    expect((await library(app)).map((e) => [e.game.title, e.game.source]).sort()).toEqual([
      ["Celeste", "manual"],
      ["Hades", "igdb"],
    ]);
  });

  it("keeps two IGDB games with one title apart when lookups are turned off while importing", async () => {
    const { app } = await setup({ onGame: async () => void (await app.request("/api/lookups/enabled", json("PUT", { enabled: false }))) });
    const { id } = (await (await uploadCsv(app, "Title,Rating,Notes\nCeleste,5,first\nCeleste,2,second\n")).json()) as ImportJobSummary;
    await settled(app, id);
    const changes = [1, 2].map((igdbId, index) => ({ index, target: { type: "igdb", igdbId } }));
    await app.request(`/api/imports/${id}`, json("PATCH", { changes }));
    await app.request(`/api/imports/${id}/apply`, { method: "POST" });
    expect((await settled(app, id)).items.map((i) => i.result?.outcome)).toEqual(["added", "added"]);
    expect((await library(app)).map((e) => [e.game.title, e.rating, e.notes]).sort()).toEqual([
      ["Celeste", 10, "first"],
      ["Celeste", 4, "second"],
    ]);
  });

  it("adds same-title games from different years apart, and titles with no letters or numbers too", async () => {
    const { app } = await setup({ igdb: false });
    const csv = "Title,Year,Rating\nResident Evil 4,2005,5\nResident Evil 4,2023,4\nResident Evil 4,2005,5\n!!!,,3\n???,,2\n";
    const { id } = (await (await uploadCsv(app, csv)).json()) as ImportJobSummary;
    await settled(app, id);
    await app.request(`/api/imports/${id}/apply`, { method: "POST" });
    expect((await settled(app, id)).items.map((i) => i.result?.outcome)).toEqual(["added", "added", "merged", "added", "added"]);
    expect((await library(app)).map((e) => [e.game.title, e.game.releaseYear, e.rating]).sort()).toEqual(
      [
        ["Resident Evil 4", 2005, 10],
        ["Resident Evil 4", 2023, 8],
        ["!!!", null, 6],
        ["???", null, 4],
      ].sort(),
    );
  });

  it("can't be deleted while it is being applied, however close together the two come", async () => {
    for (let i = 0; i < 20; i++) {
      const { app } = await setup({ igdb: false });
      const { id } = (await (await uploadCsv(app, "Title\nHades\n")).json()) as ImportJobSummary;
      await settled(app, id);
      const apply = app.request(`/api/imports/${id}/apply`, { method: "POST" });
      for (let tick = 0; tick < i; tick++) await Promise.resolve();
      const [applied, removed] = await Promise.all([apply, app.request(`/api/imports/${id}`, { method: "DELETE" })]);
      expect([applied.status, removed.status]).not.toEqual([202, 204]);
      if (applied.status === 202) await settled(app, id);
    }
  });

  it("runs one import at a time", async () => {
    let open!: () => void;
    const { app } = await setup({ gate: new Promise<void>((r) => (open = r)) });
    const first = await uploadCsv(app, "Title\nHades\n");
    expect(first.status).toBe(202);
    expect((await uploadCsv(app, "Title\nB\n")).status).toBe(409);
    open();
    const job = await settled(app, ((await first.json()) as ImportJobSummary).id);
    expect(job.status).toBe("review");
    expect((await uploadCsv(app, "Title\nB\n")).status).toBe(202);
  });
});

it("at startup, fails imports cut off by a restart and deletes ones older than 30 days", async () => {
  const { database } = await testApp();
  const full: ImportItem[] = [{ index: 0, row: { title: "Hades", notes: "private" }, state: "auto", reason: null, target: { type: "manual" }, candidates: [] }];
  await database.db
    .insert(importJobs)
    .values([
      { source: "csv", status: "applying", results: full },
      { source: "csv", status: "review" },
      { source: "csv", status: "done", createdAt: "2026-10-01T00:00:00.000Z" },
    ])
    .run();
  expect(await cleanUpImports(database.db, new Date("2026-12-19T00:00:00Z"))).toEqual({ interrupted: 1, removed: 1 });
  const rows = await database.db.select().from(importJobs).all();
  expect(rows.map((r) => r.status)).toEqual(["failed", "review"]);
  expect(JSON.stringify(rows[0]!.results)).not.toContain("private");
});

it("nightly, deletes old imports but never one still working", async () => {
  const { database } = await testApp();
  const old = "2026-10-01T00:00:00.000Z";
  await database.db
    .insert(importJobs)
    .values([
      { source: "csv", status: "running", createdAt: old },
      { source: "csv", status: "done", createdAt: old },
      { source: "csv", status: "done" },
    ])
    .run();
  expect(await removeOldImports(database.db, new Date("2026-12-19T00:00:00Z"))).toBe(1);
  expect((await database.db.select().from(importJobs).all()).map((r) => r.status)).toEqual(["running", "done"]);
});

it("spaces IGDB calls to stay under its rate limit", async () => {
  const { IgdbProvider } = await import("../src/providers/igdb.ts");
  const times: number[] = [];
  const fetch = vi.fn(async (input: string | URL | Request) => {
    if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "t", expires_in: 3600 });
    times.push(Date.now());
    return Response.json([]);
  });
  const provider = new IgdbProvider({ clientId: "a", clientSecret: "b" }, fetch as unknown as typeof globalThis.fetch, 40);
  await Promise.all([provider.search("a"), provider.search("b"), provider.search("c")]);
  expect(times).toHaveLength(3);
  expect(times[2]! - times[0]!).toBeGreaterThanOrEqual(75);
});

describe("Playnite import", () => {
  // Shaped like real exports: column names and value formats from the add-ons' code.
  const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
  const csv = fixture("playnite-lea-en-us.csv");

  it("reads Library Exporter Advanced CSVs: seconds, stores, Steam ids, local dates and 0–100 scores", () => {
    const { rows, notice } = rowsFromCsv(csv, "playnite");
    expect(rows).toEqual([
      {
        title: "Hades",
        platform: "PC",
        storefront: "Steam",
        status: "completed",
        steamAppId: 1145360,
        steamMinutes: 1500,
        lastPlayedOn: "2024-12-05",
        releaseYear: 2020,
        rating: 9,
      },
      {
        title: "Celeste",
        platform: "PC",
        storefront: "Epic",
        status: "paused",
        notes: "Summit, finally",
        minutesPlayed: 120,
        lastPlayedOn: "2024-01-03",
        releaseYear: 2018,
      },
      { title: "Quake", platform: "PC", storefront: "GOG", status: "backlog", releaseYear: 1996 },
      // Playnite's "Played" only means started: Backlog. A score of 8 is out of 100.
      { title: "Hollow Knight", platform: "PC", status: "backlog", releaseYear: 2017, rating: 1 },
    ]);
    expect(notice).toBe("Ratings read as out of 100.");
  });

  it("reads day/month dates for the whole file, and dotted dates as day.month", () => {
    expect(rowsFromCsv(fixture("playnite-lea-en-gb.csv"), "playnite").rows.map((r) => r.lastPlayedOn)).toEqual(["2024-04-03", "2024-01-25"]);
    expect(rowsFromCsv(fixture("playnite-lea-de-de.csv"), "playnite").rows[0]!.lastPlayedOn).toBe("2024-12-05");
    // Release dates count too: here only they show the file is day/month.
    const uk = "Name,Release Date,Last Played\nHades,17/09/2020,03/04/2024 15:12:00\nCeleste,25/01/2018,\n";
    expect(rowsFromCsv(uk, "playnite").rows[0]!.lastPlayedOn).toBe("2024-04-03");
  });

  it("reads Source and Library columns as the store only for Playnite", () => {
    expect(rowsFromCsv("Title,Source\nHades,Physical\n").rows[0]!.storefront).toBeUndefined();
    expect(rowsFromCsv("Title,Store\nHades,GOG\n").rows[0]!.storefront).toBe("GOG");
  });

  it("reads playnite-json exports", () => {
    const { rows, notice } = rowsFromPlayniteJson(fixture("playnite-json.json"));
    expect(rows).toEqual([
      { title: "Hades", platform: "PC", storefront: "Steam", steamAppId: 1145360, steamMinutes: 60, lastPlayedOn: "2024-12-05", releaseYear: 2020, rating: 9 },
      { title: "Outer Wilds", storefront: "Epic", minutesPlayed: 10 },
    ]);
    expect(notice).toBe("1 game had no name and was skipped.");
    // Only plain numbers are Steam app ids.
    for (const SteamId of [true, [123], " 12 ", "12a"]) {
      expect(rowsFromPlayniteJson(JSON.stringify([{ Name: "X", SteamId }])).rows[0]!.steamAppId).toBeUndefined();
    }
    expect(() => rowsFromPlayniteJson("{nope")).toThrow(/valid JSON/);
    expect(() => rowsFromPlayniteJson('{"a":1}')).toThrow(/list of games/);
  });

  it("imports with the same merge rules, keeps stores, and keeps other playtime as earlier playtime once", async () => {
    const { app } = await setup({ igdb: false });
    const celeste = await addGame(app, { source: "manual", title: "Celeste", platform: "PC" });
    const up = async () => {
      const form = new FormData();
      form.set("file", new File([csv], "playnite.csv", { type: "text/csv" }));
      form.set("source", "playnite");
      const res = await app.request("/api/imports/file", { method: "POST", body: form });
      expect(res.status).toBe(202);
      const job = await settled(app, ((await res.json()) as ImportJobSummary).id);
      await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
      return settled(app, job.id);
    };
    const done = await up();
    expect(done.items.map((i) => i.result?.outcome)).toEqual(["added", "merged", "added", "added"]);
    const games = await library(app);
    expect(games.find((g) => g.game.title === "Hades")).toMatchObject({ storefront: "Steam", steam: { appId: 1145360, minutes: 1500 }, minutesPlayed: 0 });
    // Merged: status kept, store filled, playtime kept as earlier playtime, not a session.
    expect(games.find((g) => g.id === celeste.id)).toMatchObject({
      status: "backlog",
      storefront: "Epic",
      minutesPlayed: 120,
      earlier: { minutes: 120, until: "2024-01-03" },
    });
    expect(await (await app.request(`/api/library/${celeste.id}/sessions`)).json()).toEqual([]);

    // Importing again doesn't add the playtime twice, and matches everything.
    await up();
    expect((await library(app)).find((g) => g.id === celeste.id)!.minutesPlayed).toBe(120);
    expect(await library(app)).toHaveLength(4);
  });

  const uploadPlaynite = async (app: App, text: string, changes: object[] = []) => {
    const form = new FormData();
    form.set("file", new File([text], "playnite.csv", { type: "text/csv" }));
    form.set("source", "playnite");
    const job = await settled(app, ((await (await app.request("/api/imports/file", { method: "POST", body: form })).json()) as ImportJobSummary).id);
    if (changes.length) expect((await app.request(`/api/imports/${job.id}`, json("PATCH", { changes }))).status).toBe(200);
    await app.request(`/api/imports/${job.id}/apply`, { method: "POST" });
    return settled(app, job.id);
  };

  it("never wipes or lowers Steam playtime from a Steam import", async () => {
    const { app } = await setup({ igdb: false });
    const hades = await addGame(app, { source: "manual", title: "Hades", platform: "PC" });
    await uploadPlaynite(app, "Name,Platforms,Sources,Game Id,Time Played\nHades,PC (Windows),Steam,1145360,90000\n");
    // No playtime column, then an older export with less: both keep 1,500 minutes.
    await uploadPlaynite(app, "Name,Platforms,Sources,Game Id\nHades,PC (Windows),Steam,1145360\n");
    await uploadPlaynite(app, "Name,Platforms,Sources,Game Id,Time Played\nHades,PC (Windows),Steam,1145360,600\n");
    expect((await library(app)).find((g) => g.id === hades.id)).toMatchObject({ steam: { appId: 1145360, minutes: 1500 } });
  });

  it("adds another store's hours to a game with only Steam's sessions", async () => {
    const { app, database } = await setup({ igdb: false });
    const { id } = await addGame(app, { source: "manual", title: "Hades", platform: "PC" });
    await database.db.insert(playSessions).values({ entryId: id, playedOn: "2026-12-01", minutes: 60, fromSteam: true }).run();
    const csv = "Name,Platforms,Sources,Time Played\nHades,PC (Windows),Epic,180000\n";
    await uploadPlaynite(app, csv);
    expect((await library(app)).find((g) => g.id === id)).toMatchObject({ earlier: { minutes: 3000 }, minutesPlayed: 3060 });
  });

  it("keeps Steam playtime as earlier playtime when the Steam link is refused, capped", async () => {
    const { app } = await setup({ igdb: false });
    const hades = await addGame(app, { source: "manual", title: "Hades", platform: "PC" });
    // Linked to one Steam app; the file has another (a re-release) for the same game.
    await uploadPlaynite(app, "Name,Platforms,Sources,Game Id\nHades,PC (Windows),Steam,999\n");
    // Picked by hand on review: matching alone never pairs a game with a second Steam app.
    const done = await uploadPlaynite(app, "Name,Platforms,Sources,Game Id,Time Played\nHades,PC (Windows),Steam,1145360,99999999\n", [
      { index: 0, target: { type: "entry", entryId: hades.id } },
    ]);
    expect(done.items[0]!.result).toMatchObject({
      outcome: "merged",
      note: "Already linked to another Steam app, so the link wasn't changed. Its playtime was added as earlier playtime instead. Its playtime was over 10,000h, so 10,000h was kept",
    });
    expect((await library(app)).find((g) => g.id === hades.id)).toMatchObject({ earlier: { minutes: 600_000 }, minutesPlayed: 600_000 });
  });

  it("reads a JSON upload when Playnite is picked", async () => {
    const { app } = await setup({ igdb: false });
    const form = new FormData();
    form.set("file", new File([JSON.stringify([{ Name: "Hades" }])], "games_export.json"));
    form.set("source", "playnite");
    const job = await settled(app, ((await (await app.request("/api/imports/file", { method: "POST", body: form })).json()) as ImportJobSummary).id);
    expect(job).toMatchObject({ source: "playnite", items: [{ row: { title: "Hades" } }] });
  });
});
