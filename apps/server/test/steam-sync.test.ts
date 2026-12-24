import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addDays, type LibraryEntry, localIsoDate, type PlaySession, type PlaytimeStats, type SteamStatus } from "@zeta/shared";
import { log } from "../src/log.ts";
import { libraryEntries } from "../src/db/schema.ts";
import { Steam } from "../src/steam.ts";
import { HOUR } from "../src/time.ts";
import { testApp, testDatabase } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const KEY = { apiKey: "0123456789ABCDEF0123456789ABCDEF", steamId: "76561197960287930" };
const OTHER_ID = "76561197960287931";
const HADES = 1145360;

interface Owned {
  appid: number;
  name?: string;
  playtime_forever: number;
  rtime_last_played?: number;
}

/** An app with Steam import on and one game linked to Steam. */
async function setup(status: LibraryEntry["status"] = "backlog", minutes: number | null = 100) {
  const steamGames: Owned[] = [{ appid: HADES, name: "Hades", playtime_forever: minutes ?? 100 }];
  const answer: { status: number; before?: () => Promise<unknown> } = { status: 200 };
  const fetch = vi.fn(async (_url: string | URL | Request) => {
    await answer.before?.();
    if (answer.status !== 200) return new Response("no", { status: answer.status });
    return Response.json({ response: { game_count: steamGames.length, games: steamGames } });
  });
  const database = await testDatabase();
  const steam = new Steam(database.db, fetch as unknown as typeof globalThis.fetch);
  const { app } = await testApp({ database, steam });
  const call = async <T>(path: string, init?: RequestInit) => (await (await app.request(path, init)).json()) as T;
  const { id } = await call<LibraryEntry>("/api/library", json("POST", { source: "manual", title: "Hades", status }));
  await database.db.update(libraryEntries).set({ steamAppId: HADES, steamMinutes: minutes }).where(eq(libraryEntries.id, id)).run();
  await app.request("/api/steam/enabled", json("PUT", { enabled: true }));
  await app.request("/api/steam/key", json("PUT", KEY));
  fetch.mockClear();
  return {
    app,
    database,
    steam,
    fetch,
    answer,
    id,
    hades: steamGames[0]!,
    steamGames,
    call,
    entry: () => call<LibraryEntry>(`/api/library/${id}`),
    setSync: (enabled: boolean) => call<SteamStatus>("/api/steam/sync", json("PUT", { enabled })),
    syncNow: () => call<SteamStatus>("/api/steam/sync", { method: "POST" }),
  };
}

afterEach(() => void vi.useRealTimers());

const unix = (ms: number) => Math.floor(ms / 1000);

describe("Steam playtime sync", () => {
  it("is off by default, and needs Steam import, a key and its own switch", async () => {
    const t = await setup();
    expect((await t.call<SteamStatus>("/api/steam")).sync.enabled).toBe(false);
    expect((await t.app.request("/api/steam/sync", { method: "POST" })).status).toBe(409);
    await t.steam.syncIfDue();
    expect(t.fetch).not.toHaveBeenCalled();
    await t.app.request("/api/steam/enabled", json("PUT", { enabled: false }));
    expect((await t.app.request("/api/steam/sync", json("PUT", { enabled: true }))).status).toBe(409);
  });

  it("asks Steam for new and small games too", async () => {
    const t = await setup();
    await t.setSync(true);
    const [url] = t.fetch.mock.calls[0]!;
    expect(new URL(String(url)).searchParams.get("skip_unvetted_apps")).toBe("false");
  });

  it("catches up hours first, then moves a played game to Playing", async () => {
    const t = await setup();
    await t.app.request("/api/up-next", json("POST", { entryId: t.id }));
    // Played before sync was on: hours only.
    t.hades.playtime_forever = 300;
    const on = await t.setSync(true);
    expect(on.sync).toMatchObject({ enabled: true, error: null, moved: null });
    expect(on.sync.syncedAt).not.toBeNull();
    expect(await t.entry()).toMatchObject({ status: "backlog", upNextPosition: 1, steam: { minutes: 300 } });

    // No new hours: nothing changes.
    await t.syncNow();
    expect((await t.entry()).status).toBe("backlog");

    const played = Date.now() + 1000;
    Object.assign(t.hades, { playtime_forever: 360, rtime_last_played: unix(played) });
    expect((await t.syncNow()).sync.moved?.titles).toEqual(["Hades"]);
    expect(await t.entry()).toMatchObject({
      status: "playing",
      upNextPosition: null,
      startedOn: localIsoDate(new Date(played)),
      minutesPlayed: 360,
      steam: { minutes: 360, counted: true },
    });

    // The last move stays on show after a sync that moves nothing.
    expect((await t.syncNow()).sync.moved?.titles).toEqual(["Hades"]);
  });

  it.each([
    ["paused", "playing"],
    ["wishlist", "playing"],
    ["playing", "playing"],
    ["completed", "completed"],
    ["dropped", "dropped"],
  ] as const)("a %s game with new hours ends up %s", async (from, to) => {
    const t = await setup(from);
    await t.setSync(true);
    t.hades.playtime_forever += 60;
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ status: to, steam: { minutes: 160 } });
  });

  it("keeps a status picked after the last play, and moves the game on later play", async () => {
    // Midday: just after midnight, "an hour ago" is yesterday, and so is the start date.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00Z") });
    const t = await setup("playing");
    await t.setSync(true);
    Object.assign(t.hades, { playtime_forever: 160, rtime_last_played: unix(Date.now()) - 3600 });
    await t.app.request(`/api/library/${t.id}`, json("PATCH", { status: "paused" }));
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ status: "paused", steam: { minutes: 160 } });

    // Bulk edits count as my choice too.
    await t.app.request("/api/library", json("PATCH", { ids: [t.id], status: "backlog" }));
    t.hades.playtime_forever = 170;
    await t.syncNow();
    expect((await t.entry()).status).toBe("backlog");

    Object.assign(t.hades, { playtime_forever: 200, rtime_last_played: unix(Date.now()) + 5 });
    await t.syncNow();
    // A clock ahead of ours never dates the start in the future.
    expect(await t.entry()).toMatchObject({ status: "playing", startedOn: localIsoDate() });
  });

  it("doesn't take the first hours it sees for new play, and never lowers hours or adds games", async () => {
    const t = await setup("backlog", null);
    t.steamGames.push({ appid: 5, name: "Not in ZETA", playtime_forever: 10 });
    t.hades.playtime_forever = 100;
    await t.setSync(true);
    expect(await t.entry()).toMatchObject({ status: "backlog", steam: { minutes: 100 } });
    t.hades.playtime_forever = 50;
    await t.syncNow();
    expect((await t.entry()).steam?.minutes).toBe(100);
    expect(await t.call<LibraryEntry[]>("/api/library")).toHaveLength(1);
  });

  it("catches up again for another account, or after being off", async () => {
    const t = await setup();
    await t.setSync(true);
    t.hades.playtime_forever = 900;
    // Saving a key syncs at once.
    await t.app.request("/api/steam/key", json("PUT", { ...KEY, steamId: OTHER_ID }));
    expect(await t.entry()).toMatchObject({ status: "backlog", steam: { minutes: 900 } });

    expect((await t.setSync(false)).sync).toEqual({ enabled: false, syncedAt: null, error: null, moved: null });
    t.hades.playtime_forever = 1000;
    await t.setSync(true);
    expect(await t.entry()).toMatchObject({ status: "backlog", steam: { minutes: 1000 } });
  });

  it("drops a wrong account's hours when the right one is back, unless Steam has none at all", async () => {
    const t = await setup("playing");
    await t.setSync(true);
    t.hades.playtime_forever = 2000;
    await t.app.request("/api/steam/key", json("PUT", { ...KEY, steamId: OTHER_ID }));
    expect((await t.entry()).minutesPlayed).toBe(2000);
    t.hades.playtime_forever = 100;
    await t.app.request("/api/steam/key", json("PUT", KEY));
    expect(await t.entry()).toMatchObject({ minutesPlayed: 100, steam: { minutes: 100 } });
    // 0 for every game: more likely hidden than never played.
    t.hades.playtime_forever = 0;
    await t.setSync(false);
    await t.setSync(true);
    expect((await t.entry()).minutesPlayed).toBe(100);
    // Hours for another game: this one really has none.
    t.steamGames.push({ appid: 5, name: "Not in ZETA", playtime_forever: 10 });
    await t.setSync(false);
    await t.setSync(true);
    expect(await t.entry()).toMatchObject({ minutesPlayed: 0, steam: { minutes: 0 } });
  });

  it("counts Steam's hours as playtime while it's on, never on top of mine", async () => {
    const t = await setup("playing");
    expect(await t.entry()).toMatchObject({ minutesPlayed: 0, steam: { minutes: 100, counted: false } });
    await t.setSync(true);
    // Hours copied from Steam as earlier playtime, and a session: the same play.
    await t.app.request(`/api/library/${t.id}/earlier`, json("PUT", { minutes: 70 }));
    await t.app.request(`/api/library/${t.id}/sessions`, json("POST", { playedOn: localIsoDate(), minutes: 20 }));
    expect(await t.entry()).toMatchObject({ minutesPlayed: 100, minutesLogged: 20, earlier: { minutes: 70 } });
    // More than Steam has (played elsewhere too): mine wins.
    await t.app.request(`/api/library/${t.id}/earlier`, json("PUT", { minutes: 200 }));
    expect((await t.entry()).minutesPlayed).toBe(220);
    await t.app.request(`/api/library/${t.id}/earlier`, { method: "DELETE" });
    expect((await t.call<LibraryEntry[]>("/api/library"))[0]?.minutesPlayed).toBe(100);
    // Off: back to what I entered.
    await t.setSync(false);
    expect((await t.entry()).minutesPlayed).toBe(20);
  });

  it("logs new play on the day it was played, once", async () => {
    const t = await setup("completed");
    const sessions = () => t.call<PlaySession[]>("/api/sessions");
    await t.setSync(true);
    // Hours from before have no day.
    expect(await sessions()).toEqual([]);
    const today = localIsoDate();
    const yesterday = addDays(today, -1);
    const noonYesterday = unix(new Date(`${yesterday}T12:00:00`).getTime());
    Object.assign(t.hades, { playtime_forever: 130, rtime_last_played: noonYesterday });
    await t.syncNow();
    Object.assign(t.hades, { playtime_forever: 150, rtime_last_played: noonYesterday + HOUR / 1000 });
    await t.syncNow();
    await t.syncNow();
    Object.assign(t.hades, { playtime_forever: 160, rtime_last_played: unix(Date.now()) });
    await t.syncNow();
    expect(await sessions()).toMatchObject([
      { playedOn: today, minutes: 10, fromSteam: true },
      { playedOn: yesterday, minutes: 50, fromSteam: true },
    ]);
    // A finished game keeps its status, and the days are part of Steam's total.
    expect(await t.entry()).toMatchObject({ status: "completed", minutesPlayed: 160, minutesLogged: 60 });

    // The same play logged by hand counts once; a note without a time takes nothing away.
    await t.app.request(`/api/library/${t.id}/sessions`, json("POST", { playedOn: yesterday, minutes: 45 }));
    await t.app.request(`/api/library/${t.id}/sessions`, json("POST", { playedOn: today, note: "Got out" }));
    expect((await t.entry()).minutesLogged).toBe(60);
    const stats = await t.call<PlaytimeStats>("/api/stats/playtime");
    expect(stats.months.reduce((sum, m) => sum + m.minutes, 0)).toBe(60);
    expect(stats.months.reduce((sum, m) => sum + m.untimed, 0)).toBe(0);
    expect(stats.months.reduce((sum, m) => sum + m.sessions, 0)).toBe(2);

    // Off: what was played stays in the log, and in Played.
    await t.setSync(false);
    expect(await sessions()).toHaveLength(4);
    expect((await t.entry()).minutesPlayed).toBe(60);
  });

  it("takes no old hours for new play when Steam hid them at first", async () => {
    const t = await setup("completed", null);
    t.hades.playtime_forever = 0;
    await t.setSync(true);
    // Still hidden at the next sync.
    await t.syncNow();
    t.hades.playtime_forever = 5000;
    await t.syncNow();
    expect(await t.call<PlaySession[]>("/api/sessions")).toEqual([]);
    expect((await t.entry()).minutesPlayed).toBe(5000);
    t.hades.playtime_forever = 5030;
    await t.syncNow();
    expect(await t.call<PlaySession[]>("/api/sessions")).toMatchObject([{ minutes: 30 }]);
  });

  it("fills in a missing start date without moving the game", async () => {
    const t = await setup("playing");
    await t.app.request(`/api/library/${t.id}`, json("PATCH", { startedOn: null }));
    await t.setSync(true);
    t.hades.playtime_forever = 130;
    expect((await t.syncNow()).sync.moved).toBeNull();
    expect(await t.entry()).toMatchObject({ status: "playing", startedOn: localIsoDate() });
  });

  it("logs play even when a status picked later keeps the game where it is, and at most a day of it", async () => {
    const t = await setup("playing");
    await t.setSync(true);
    Object.assign(t.hades, { playtime_forever: 100 + 30 * 60, rtime_last_played: unix(Date.now()) - 60 });
    await t.app.request(`/api/library/${t.id}`, json("PATCH", { status: "paused" }));
    await t.syncNow();
    expect(await t.call<PlaySession[]>("/api/sessions")).toMatchObject([{ minutes: 24 * 60, fromSteam: true }]);
    expect(await t.entry()).toMatchObject({ status: "paused", minutesPlayed: 100 + 30 * 60 });
  });

  it("notices play that an import saw first", async () => {
    const t = await setup();
    await t.setSync(true);
    t.hades.playtime_forever = 400;
    // What an import does to a linked game.
    await t.database.db.update(libraryEntries).set({ steamMinutes: 400 }).where(eq(libraryEntries.id, t.id)).run();
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ status: "playing", steam: { minutes: 400 } });
  });

  it("catches up a game linked while sync is on, then watches it", async () => {
    const t = await setup();
    await t.setSync(true);
    const { id } = await t.call<LibraryEntry>("/api/library", json("POST", { source: "manual", title: "Celeste" }));
    await t.database.db.update(libraryEntries).set({ steamAppId: 504230, steamMinutes: 100 }).where(eq(libraryEntries.id, id)).run();
    const celeste: Owned = { appid: 504230, name: "Celeste", playtime_forever: 400 };
    t.steamGames.push(celeste);
    await t.syncNow();
    const get = () => t.call<LibraryEntry>(`/api/library/${id}`);
    expect(await get()).toMatchObject({ status: "backlog", startedOn: null, steam: { minutes: 400 } });
    celeste.playtime_forever = 430;
    await t.syncNow();
    expect((await get()).status).toBe("playing");
  });

  it("doesn't take the hours after one low answer for new play", async () => {
    const t = await setup();
    await t.setSync(true);
    t.hades.playtime_forever = 0;
    await t.syncNow();
    t.hades.playtime_forever = 100;
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ status: "backlog", startedOn: null, steam: { minutes: 100 } });
    t.hades.playtime_forever = 101;
    await t.syncNow();
    expect((await t.entry()).status).toBe("playing");
  });

  it.each(["one", "bulk"])("keeps a game with only a finish date editable when set to Playing by hand (%s)", async (how) => {
    const t = await setup();
    const path = `/api/library/${t.id}`;
    await t.app.request(path, json("PATCH", { finishedOn: "2020-05-01" }));
    if (how === "one") await t.app.request(path, json("PATCH", { status: "playing" }));
    else await t.app.request("/api/library", json("PATCH", { ids: [t.id], status: "playing" }));
    expect(await t.entry()).toMatchObject({ status: "playing", startedOn: null });
    expect((await t.app.request(path, json("PATCH", { rating: 8 }))).status).toBe(200);
  });

  it("leaves a game with only a finish date editable", async () => {
    const t = await setup();
    await t.app.request(`/api/library/${t.id}`, json("PATCH", { finishedOn: "2020-05-01" }));
    await t.setSync(true);
    t.hades.playtime_forever = 200;
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ status: "playing", startedOn: null, finishedOn: "2020-05-01" });
    expect((await t.app.request(`/api/library/${t.id}`, json("PATCH", { rating: 8 }))).status).toBe(200);
  });

  it("goes off when the key is removed, and catches up when it's back", async () => {
    const t = await setup();
    await t.setSync(true);
    const removed = await t.call<SteamStatus>("/api/steam/key", { method: "DELETE" });
    expect(removed).toMatchObject({ configured: false, sync: { enabled: false, syncedAt: null } });
    t.hades.playtime_forever = 700;
    await t.app.request("/api/steam/key", json("PUT", KEY));
    expect((await t.entry()).steam?.minutes).toBe(100);
    await t.setSync(true);
    expect(await t.entry()).toMatchObject({ status: "backlog", steam: { minutes: 700 } });
  });

  it("reads hours for a game Steam sends without a name, and hours alone don't count as an edit", async () => {
    const t = await setup("completed");
    // With a start date, there is none to fill in.
    await t.app.request(`/api/library/${t.id}`, json("PATCH", { startedOn: "2020-01-01" }));
    await t.setSync(true);
    const before = (await t.entry()).updatedAt;
    delete t.hades.name;
    t.hades.playtime_forever = 250;
    await new Promise((r) => setTimeout(r, 5));
    await t.syncNow();
    expect(await t.entry()).toMatchObject({ updatedAt: before, steam: { minutes: 250 } });
  });

  it("runs every 6 hours, and an hour after a failure", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T12:00:00Z") });
    const t = await setup();
    await t.setSync(true);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-22T17:59:00Z"));
    await t.steam.syncIfDue();
    expect(t.fetch).toHaveBeenCalledTimes(1);

    t.answer.status = 500;
    vi.setSystemTime(new Date("2026-12-22T18:00:00Z"));
    await t.steam.syncIfDue();
    expect((await t.call<SteamStatus>("/api/steam")).sync).toMatchObject({ syncedAt: "2026-12-22T12:00:00.000Z", error: "Steam request failed (500)" });
    await t.steam.syncIfDue();
    expect(t.fetch).toHaveBeenCalledTimes(2);

    // Play during the outage still counts once Steam is back.
    t.answer.status = 200;
    t.hades.playtime_forever = 200;
    vi.setSystemTime(new Date("2026-12-22T19:00:00Z"));
    await t.steam.syncIfDue();
    expect((await t.call<SteamStatus>("/api/steam")).sync).toMatchObject({ syncedAt: "2026-12-22T19:00:00.000Z", error: null, moved: { titles: ["Hades"] } });
  });

  it("forgets where a game missing from a catch-up was, so its hours aren't one day's play later", async () => {
    const t = await setup("playing");
    await t.setSync(true);
    await t.setSync(false);
    // Not in the answer when sync comes back on, then there again with many more hours.
    const [hades] = t.steamGames.splice(0, 1, { appid: 1, name: "Other", playtime_forever: 5 });
    await t.setSync(true);
    expect((await t.entry()).steam?.minutes).toBe(100);
    t.steamGames.push({ ...hades!, playtime_forever: 5000 });
    await t.syncNow();
    expect((await t.entry()).steam?.minutes).toBe(5000);
    expect(await t.call<PlaySession[]>("/api/sessions")).toEqual([]);
  });

  it("keeps no key when Steam is turned off while the key is checked, nor sync without a key", async () => {
    const t = await setup();
    t.answer.before = async () => t.app.request("/api/steam/enabled", json("PUT", { enabled: false }));
    expect((await t.app.request("/api/steam/key", json("PUT", KEY))).status).toBe(409);
    expect(await t.call<SteamStatus>("/api/steam")).toMatchObject({ enabled: false, configured: false });
  });

  it("tells a broken answer from a private profile", async () => {
    const t = await setup();
    t.fetch.mockImplementationOnce(async () => new Response("<html>busy</html>"));
    const page = await t.app.request("/api/steam/key", json("PUT", KEY));
    expect(((await page.json()) as { error: string }).error).toMatch(/can't read/);
    t.fetch.mockImplementationOnce(async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("terminated")) })));
    const cut = await t.app.request("/api/steam/key", json("PUT", KEY));
    expect(((await cut.json()) as { error: string }).error).toMatch(/Can't reach Steam/);
  });

  it("says so when Steam limits requests", async () => {
    const t = await setup();
    t.fetch.mockImplementationOnce(async () => new Response("", { status: 429 }));
    const res = await t.app.request("/api/steam/key", json("PUT", KEY));
    expect(((await res.json()) as { error: string }).error).toMatch(/limiting requests/);
  });

  it("logs a request that is stuck, and never the key", async () => {
    const t = await setup();
    const lines: string[] = [];
    const write = (...args: unknown[]) => void lines.push(JSON.stringify(args));
    for (const level of ["debug", "info", "warn", "error"] as const) vi.spyOn(log, level).mockImplementation(write);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      t.answer.before = async () => vi.advanceTimersByTime(10_000);
      await t.app.request("/api/steam/key", json("PUT", KEY));
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
    expect(lines.some((l) => l.includes("PUT /api/steam/key is still running after 10 seconds"))).toBe(true);
    expect(lines.some((l) => l.includes("PUT /api/steam/key ended with 200 after"))).toBe(true);
    expect(lines.some((l) => l.includes("Steam answered"))).toBe(true);
    expect(lines.join()).not.toContain(KEY.apiKey);
  });

  it("drops Steam's answer when sync is turned off meanwhile", async () => {
    const t = await setup();
    await t.setSync(true);
    t.hades.playtime_forever = 500;
    t.answer.before = async () => t.app.request("/api/steam/enabled", json("PUT", { enabled: false }));
    await t.steam.syncNow();
    expect(await t.entry()).toMatchObject({ status: "backlog", steam: { minutes: 100 } });
    expect(await t.call<SteamStatus>("/api/steam")).toMatchObject({ enabled: false, configured: false, sync: { enabled: false, syncedAt: null } });
  });
});
