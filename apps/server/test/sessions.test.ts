import { beforeEach, describe, expect, it } from "vitest";
import { type LibraryEntry, localIsoDate, type PlaySession } from "@zeta/shared";
import { testApp } from "./helpers.ts";

type App = Awaited<ReturnType<typeof testApp>>["app"];

const send = (app: App, method: string, path: string, body?: unknown) =>
  app.request(path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function add(app: App, title: string, status = "backlog") {
  const res = await send(app, "POST", "/api/library", { source: "manual", title, status });
  return ((await res.json()) as LibraryEntry).id;
}
const entry = async (app: App, id: number) => (await (await app.request(`/api/library/${id}`)).json()) as LibraryEntry;
async function log(app: App, id: number, body: Record<string, unknown>) {
  const res = await send(app, "POST", `/api/library/${id}/sessions`, body);
  return { res, body: (await res.json()) as PlaySession };
}

describe("play log", () => {
  let app: App;
  let game: number;
  beforeEach(async () => {
    app = (await testApp()).app;
    game = await add(app, "Outer Wilds");
  });

  it("logs a session, adds up the time and starts the game", async () => {
    await send(app, "POST", "/api/up-next", { entryId: game });
    const { res, body } = await log(app, game, { playedOn: "2026-12-10", minutes: 90, note: "  Found the ship  " });
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ entryId: game, playedOn: "2026-12-10", minutes: 90, note: "Found the ship", finished: false, game: { title: "Outer Wilds" } });
    await log(app, game, { playedOn: "2026-12-08", minutes: 30 });
    await log(app, game, { playedOn: "2026-12-11" });
    expect(await entry(app, game)).toMatchObject({ status: "playing", startedOn: "2026-12-08", minutesPlayed: 120, upNextPosition: null });
  });

  it("marks the game completed when finished", async () => {
    await log(app, game, { playedOn: "2026-12-01", minutes: 60 });
    await log(app, game, { playedOn: "2026-12-12", minutes: 45, finished: true });
    expect(await entry(app, game)).toMatchObject({ status: "completed", startedOn: "2026-12-01", finishedOn: "2026-12-12" });
  });

  it("dates a replay's finish by its session", async () => {
    await log(app, game, { playedOn: "2026-01-05", finished: true });
    await log(app, game, { playedOn: "2026-12-12", finished: true });
    expect((await entry(app, game)).finishedOn).toBe("2026-12-12");
  });

  it("moves the finish date when the finishing session's date is edited", async () => {
    const { body: s } = await log(app, game, { playedOn: "2026-12-12", finished: true });
    await send(app, "PATCH", `/api/sessions/${s.id}`, { playedOn: "2026-12-11" });
    expect(await entry(app, game)).toMatchObject({ status: "completed", finishedOn: "2026-12-11" });
    // A finish date set by hand since is left alone.
    await send(app, "PATCH", `/api/library/${game}`, { finishedOn: "2026-12-14" });
    await send(app, "PATCH", `/api/sessions/${s.id}`, { playedOn: "2026-12-10" });
    expect((await entry(app, game)).finishedOn).toBe("2026-12-14");
  });

  it("leaves a start date set by hand alone when only a session's note or time is edited", async () => {
    const { body: s } = await log(app, game, { playedOn: "2026-12-10", minutes: 30 });
    await send(app, "PATCH", `/api/library/${game}`, { startedOn: "2026-12-12" });
    await send(app, "PATCH", `/api/sessions/${s.id}`, { playedOn: "2026-12-10", minutes: 45, note: "Typo fixed" });
    expect((await entry(app, game)).startedOn).toBe("2026-12-12");
    // Moving the session to another day does say when I had started.
    await send(app, "PATCH", `/api/sessions/${s.id}`, { playedOn: "2026-12-09" });
    expect((await entry(app, game)).startedOn).toBe("2026-12-09");
  });

  it("leaves a start date set by hand alone when an older session is ticked as finished too", async () => {
    const { body: older } = await log(app, game, { playedOn: "2026-12-10" });
    await log(app, game, { playedOn: "2026-12-14", finished: true });
    await send(app, "PATCH", `/api/library/${game}`, { startedOn: "2026-12-12" });
    await send(app, "PATCH", `/api/sessions/${older.id}`, { finished: true });
    expect(await entry(app, game)).toMatchObject({ startedOn: "2026-12-12", finishedOn: "2026-12-14" });
  });

  it("moves the start date when a session ticked as finished ends the game before it", async () => {
    const { body: s } = await log(app, game, { playedOn: "2026-12-10" });
    await send(app, "PATCH", `/api/library/${game}`, { startedOn: "2026-12-12" });
    await send(app, "PATCH", `/api/sessions/${s.id}`, { finished: true });
    expect(await entry(app, game)).toMatchObject({ status: "completed", startedOn: "2026-12-10", finishedOn: "2026-12-10" });
  });

  it("keeps the latest finish when a game has two finished sessions", async () => {
    await log(app, game, { playedOn: "2026-12-05", finished: true });
    const { body: later } = await log(app, game, { playedOn: "2026-12-10", finished: true });
    expect((await entry(app, game)).finishedOn).toBe("2026-12-10");
    // Moving the later one before the earlier: the earlier is now the latest finish.
    await send(app, "PATCH", `/api/sessions/${later.id}`, { playedOn: "2026-12-01" });
    expect((await entry(app, game)).finishedOn).toBe("2026-12-05");
    // Moving it back after the earlier one: it is the latest finish again.
    await send(app, "PATCH", `/api/sessions/${later.id}`, { playedOn: "2026-12-08" });
    expect((await entry(app, game)).finishedOn).toBe("2026-12-08");
  });

  it("counts a later finish again after one was left out", async () => {
    await log(app, game, { playedOn: "2026-12-05", finished: true });
    await send(app, "PATCH", `/api/library/${game}`, { finishCounts: false });
    // An older or same-day finish, or plain play, isn't a new one.
    await log(app, game, { playedOn: "2026-12-01", finished: true });
    await log(app, game, { playedOn: "2026-12-05", finished: true });
    await log(app, game, { playedOn: "2026-12-08" });
    expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: false });
    await log(app, game, { playedOn: "2026-12-10", finished: true });
    expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-10", finishCounts: true });
  });

  describe("a finish left out of the yearly total", () => {
    const finish = async (playedOn: string) => (await log(app, game, { playedOn, finished: true })).body;
    const leaveOut = () => send(app, "PATCH", `/api/library/${game}`, { finishCounts: false });
    const edit = (id: number, body: object) => send(app, "PATCH", `/api/sessions/${id}`, body);

    it("stays out after a later finish is undone", async () => {
      await finish("2026-12-05");
      await leaveOut();
      const mistake = await finish("2026-12-10");
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-10", finishCounts: true });
      await edit(mistake.id, { finished: false });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: false });
    });

    it("doesn't take an earlier, counted finish with it", async () => {
      await finish("2026-12-05");
      const later = await finish("2026-12-10");
      await leaveOut();
      await edit(later.id, { finished: false });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: true });
    });

    it("counts when another finish is moved past it", async () => {
      const older = await finish("2026-12-01");
      await finish("2026-12-05");
      await leaveOut();
      await edit(older.id, { playedOn: "2026-12-20" });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-20", finishCounts: true });
    });

    it("keeps the choice when its own date is corrected", async () => {
      const only = await finish("2026-12-05");
      await leaveOut();
      await edit(only.id, { playedOn: "2026-12-06" });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-06", finishCounts: false });
    });

    it("keeps the choice when it is corrected while a later finish is current", async () => {
      const first = await finish("2026-12-05");
      await leaveOut();
      const later = await finish("2026-12-10");
      await edit(first.id, { playedOn: "2026-12-04" });
      await edit(later.id, { finished: false });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-04", finishCounts: false });
    });

    it("keeps the choice when it moves behind another finish and back", async () => {
      await finish("2026-12-05");
      const later = await finish("2026-12-10");
      await leaveOut();
      await edit(later.id, { playedOn: "2026-12-01" });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: true });
      await edit(later.id, { playedOn: "2026-12-08" });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-08", finishCounts: false });
    });

    it("forgets the choice once the finish is undone", async () => {
      await finish("2026-12-05");
      const mistake = await finish("2026-12-10");
      await leaveOut();
      await edit(mistake.id, { finished: false });
      await finish("2026-12-10");
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-10", finishCounts: true });
    });

    it("forgets the choice of a deleted finish", async () => {
      const first = await finish("2026-12-05");
      await leaveOut();
      const later = await finish("2026-12-10");
      await send(app, "DELETE", `/api/sessions/${first.id}`);
      await finish("2026-12-05");
      await edit(later.id, { finished: false });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: true });
    });

    it("goes back to the finish before when the latest is deleted, as when it's unticked", async () => {
      await finish("2025-01-05");
      const mistake = await finish("2026-06-05");
      await send(app, "DELETE", `/api/sessions/${mistake.id}`);
      expect(await entry(app, game)).toMatchObject({ status: "completed", finishedOn: "2025-01-05" });
    });

    it("never moves the finish date back past a start date set by hand", async () => {
      await finish("2025-01-05");
      const later = await finish("2026-06-05");
      await send(app, "PATCH", `/api/library/${game}`, { startedOn: "2026-06-01" });
      await send(app, "DELETE", `/api/sessions/${later.id}`);
      expect(await entry(app, game)).toMatchObject({ startedOn: "2026-06-01", finishedOn: "2026-06-05" });
    });

    it("stays out when its only session is unticked or deleted", async () => {
      const only = await finish("2026-12-05");
      await leaveOut();
      await edit(only.id, { finished: false });
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: false });
      await send(app, "DELETE", `/api/sessions/${only.id}`);
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-05", finishCounts: false });
    });

    it("counts a replay dated before it", async () => {
      await finish("2026-12-10");
      await leaveOut();
      await send(app, "PATCH", `/api/library/${game}`, { status: "playing" });
      await finish("2026-12-08");
      expect(await entry(app, game)).toMatchObject({ finishedOn: "2026-12-08", finishCounts: true });
    });
  });

  it("falls back to the other finished session when one is unticked", async () => {
    await log(app, game, { playedOn: "2026-12-05", finished: true });
    const { body: later } = await log(app, game, { playedOn: "2026-12-10", finished: true });
    await send(app, "PATCH", `/api/sessions/${later.id}`, { finished: false });
    expect(await entry(app, game)).toMatchObject({ status: "completed", finishedOn: "2026-12-05" });
  });

  it("doesn't restart a dropped game", async () => {
    const dropped = await add(app, "Anthem", "dropped");
    await log(app, dropped, { playedOn: "2026-12-12", minutes: 20 });
    expect((await entry(app, dropped)).status).toBe("dropped");
  });

  it("rejects bad input", async () => {
    expect((await log(app, game, { playedOn: "2026-13-01" })).res.status).toBe(400);
    expect((await log(app, game, { playedOn: "2026-12-01", minutes: 0 })).res.status).toBe(400);
    expect((await log(app, game, { playedOn: "2026-12-01", minutes: 24 * 60 + 1 })).res.status).toBe(400);
    expect((await log(app, game, { playedOn: "2999-01-01" })).res.status).toBe(400);
    expect((await log(app, 9999, { playedOn: "2026-12-01" })).res.status).toBe(404);
  });

  it("lists a timeline across games, filtered by game and date, newest first", async () => {
    const other = await add(app, "Tunic");
    await log(app, game, { playedOn: "2026-12-01", minutes: 10 });
    await log(app, other, { playedOn: "2026-12-05", minutes: 20 });
    await log(app, game, { playedOn: "2026-12-09", minutes: 30 });
    const all = (await (await app.request("/api/sessions")).json()) as PlaySession[];
    expect(all.map((s) => [s.game.title, s.playedOn])).toEqual([
      ["Outer Wilds", "2026-12-09"],
      ["Tunic", "2026-12-05"],
      ["Outer Wilds", "2026-12-01"],
    ]);
    const mine = (await (await app.request(`/api/sessions?entryId=${game}&from=2026-12-02`)).json()) as PlaySession[];
    expect(mine.map((s) => s.minutes)).toEqual([30]);
    const paged = (await (await app.request("/api/sessions?limit=1&offset=1")).json()) as PlaySession[];
    expect(paged.map((s) => s.minutes)).toEqual([20]);
    expect((await app.request("/api/sessions?limit=nope")).status).toBe(400);
  });

  it("edits and deletes sessions", async () => {
    const { body: s } = await log(app, game, { playedOn: "2026-12-10", minutes: 60 });
    const res = await send(app, "PATCH", `/api/sessions/${s.id}`, { minutes: 75, note: "" });
    expect(await res.json()).toMatchObject({ minutes: 75, note: null });
    await send(app, "PATCH", `/api/sessions/${s.id}`, { finished: true });
    expect(await entry(app, game)).toMatchObject({ status: "completed", finishedOn: "2026-12-10", minutesPlayed: 75 });
    expect((await send(app, "DELETE", `/api/sessions/${s.id}`)).status).toBe(204);
    expect((await send(app, "DELETE", `/api/sessions/${s.id}`)).status).toBe(404);
    expect(await entry(app, game)).toMatchObject({ status: "completed", minutesPlayed: 0 });
  });
});

describe("earlier playtime", () => {
  let app: App;
  let game: number;
  beforeEach(async () => {
    app = (await testApp()).app;
    game = await add(app, "Grand Theft Auto V", "playing");
  });
  const put = (body: unknown) => send(app, "PUT", `/api/library/${game}/earlier`, body);

  it("counts toward Played without becoming a session", async () => {
    await log(app, game, { playedOn: "2026-12-19", minutes: 90 });
    const res = await put({ minutes: 108 * 60, until: "2026-12-18" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ minutesPlayed: 108 * 60 + 90, earlier: { minutes: 108 * 60, until: "2026-12-18" }, status: "playing" });
    const sessions = (await (await app.request(`/api/library/${game}/sessions`)).json()) as PlaySession[];
    expect(sessions.map((s) => s.minutes)).toEqual([90]);
    const timeline = (await (await app.request("/api/sessions")).json()) as PlaySession[];
    expect(timeline).toHaveLength(1);
  });

  it("sets the start date when asked, and checks the dates", async () => {
    expect((await (await put({ minutes: 60, until: "2026-12-18", startedOn: "2015-04-14" })).json()) as LibraryEntry).toMatchObject({
      startedOn: "2015-04-14",
    });
    expect((await put({ minutes: 60, until: "2026-12-18", startedOn: "2999-01-01" })).status).toBe(400);
    expect((await put({ minutes: 60, until: "2999-01-01" })).status).toBe(400);
    expect((await put({ minutes: 0, until: "2026-12-18" })).status).toBe(400);
    // Leaving startedOn out keeps it.
    expect((await (await put({ minutes: 90, until: "2026-12-18" })).json()) as LibraryEntry).toMatchObject({ startedOn: "2015-04-14" });
  });

  it("is removed with DELETE, and 404s for a missing game", async () => {
    await put({ minutes: 600, until: "2026-12-18" });
    const res = await send(app, "DELETE", `/api/library/${game}/earlier`);
    expect(await res.json()).toMatchObject({ earlier: null, minutesPlayed: 0 });
    expect((await send(app, "PUT", "/api/library/999/earlier", { minutes: 60, until: "2026-12-18" })).status).toBe(404);
  });

  it("can be given when adding a game", async () => {
    const res = await send(app, "POST", "/api/library", { source: "manual", title: "Hades", status: "playing", earlierMinutes: 1500 });
    expect(await res.json()).toMatchObject({ minutesPlayed: 1500, earlier: { minutes: 1500 } });
  });
});

describe("earlier playtime defaults and rules", () => {
  let app: App;
  beforeEach(async () => {
    app = (await testApp()).app;
  });

  it("counts up to the day before the first logged session, or today", async () => {
    const game = await add(app, "Hades", "playing");
    await log(app, game, { playedOn: "2026-12-10", minutes: 60 });
    await log(app, game, { playedOn: "2026-12-04", minutes: 60 });
    const res = await send(app, "PUT", `/api/library/${game}/earlier`, { minutes: 600 });
    expect(await res.json()).toMatchObject({ earlier: { minutes: 600, until: "2026-12-03" } });
    const fresh = await add(app, "Tunic", "playing");
    const body = (await (await send(app, "PUT", `/api/library/${fresh}/earlier`, { minutes: 600 })).json()) as LibraryEntry;
    expect(body.earlier?.until).toBe(localIsoDate());
  });

  it("refuses earlier playtime for a wishlist game", async () => {
    const wish = await add(app, "Silksong", "wishlist");
    expect((await send(app, "PUT", `/api/library/${wish}/earlier`, { minutes: 60 })).status).toBe(400);
    const res = await send(app, "POST", "/api/library", { source: "manual", title: "Hollow", status: "wishlist", earlierMinutes: 60 });
    expect(res.status).toBe(400);
  });

  it("still edits earlier playtime a game had before it moved to the wishlist", async () => {
    const game = await add(app, "Hades", "playing");
    await send(app, "PUT", `/api/library/${game}/earlier`, { minutes: 60 });
    await send(app, "PATCH", `/api/library/${game}`, { status: "wishlist" });
    const res = await send(app, "PUT", `/api/library/${game}/earlier`, { minutes: 120 });
    expect(await res.json()).toMatchObject({ status: "wishlist", earlier: { minutes: 120 } });
  });
});
