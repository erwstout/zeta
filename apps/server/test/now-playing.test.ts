import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, type LibraryEntry, localIsoDate, playingOrder, type PlaySession } from "@zeta/shared";
import { libraryEntries } from "../src/db/schema.ts";
import { addSteamPlay } from "../src/sessions.ts";
import { HOUR, MINUTE } from "../src/time.ts";
import { testApp } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Games in the order they were last played, as Home and Home Assistant show them. */
describe("now playing", () => {
  // Midday, so a few minutes either way is the same day.
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  const today = localIsoDate(noon);
  const at = (minutes: number) => new Date(noon.getTime() + minutes * MINUTE);

  let t: Awaited<ReturnType<typeof testApp>>;
  let ids: Record<"hades" | "tunic", number>;
  const order = async () => playingOrder((await (await t.app.request("/api/library")).json()) as LibraryEntry[]).map((e) => e.game.title);
  const patch = (id: number, body: object) => t.app.request(`/api/library/${id}`, json("PATCH", body));
  const play = (id: number, playedOn = today) => t.app.request(`/api/library/${id}/sessions`, json("POST", { playedOn, minutes: 30, finished: false }));
  const add = async (title: string, startedOn: string) => {
    const res = await t.app.request("/api/library", json("POST", { source: "manual", title, status: "playing" }));
    const { id } = (await res.json()) as LibraryEntry;
    // As if added when it was started.
    const then = new Date(noon.getTime() - 24 * 30 * HOUR).toISOString();
    await t.database.db.update(libraryEntries).set({ startedOn, statusSetAt: then, createdAt: then }).where(eq(libraryEntries.id, id)).run();
    return id;
  };

  beforeEach(async () => {
    t = await testApp();
    ids = { hades: await add("Hades", addDays(today, -20)), tunic: await add("Tunic", addDays(today, -10)) };
  });

  it("is the last one started, until another is played", async () => {
    expect(await order()).toEqual(["Tunic", "Hades"]);
    await play(ids.hades, addDays(today, -1));
    expect(await order()).toEqual(["Hades", "Tunic"]);
    // Logged later, but played earlier.
    await play(ids.tunic, addDays(today, -2));
    expect(await order()).toEqual(["Hades", "Tunic"]);
  });

  it("follows the last session logged on the same day, and goes back when it's deleted", async () => {
    await play(ids.tunic);
    await new Promise((done) => setTimeout(done, 5));
    const session = (await (await play(ids.hades)).json()) as { id: number };
    expect(await order()).toEqual(["Hades", "Tunic"]);
    await t.app.request(`/api/sessions/${session.id}`, { method: "DELETE" });
    expect(await order()).toEqual(["Tunic", "Hades"]);
  });

  it("is a game just started, or picked up again, before its first session", async () => {
    await play(ids.hades);
    await new Promise((done) => setTimeout(done, 5));
    await t.app.request("/api/library", json("POST", { source: "manual", title: "Celeste", status: "playing" }));
    expect(await order()).toEqual(["Celeste", "Hades", "Tunic"]);
    await patch(ids.tunic, { status: "paused" });
    expect(await order()).toEqual(["Celeste", "Hades"]);
    await new Promise((done) => setTimeout(done, 5));
    await patch(ids.tunic, { status: "playing" });
    expect(await order()).toEqual(["Tunic", "Celeste", "Hades"]);
  });

  it("isn't a game moved out of Playing today that an older session brings back", async () => {
    await play(ids.hades, addDays(today, -1));
    for (const status of ["paused", "backlog"]) {
      await patch(ids.tunic, { status });
      await play(ids.tunic, addDays(today, -5));
      expect(await order()).toEqual(["Hades", "Tunic"]);
    }
  });

  it("goes by when Steam says a game was played, also when it adds to a session", async () => {
    const steam = (id: number, minutes: number) => addSteamPlay(t.database.db, id, today, 30, at(minutes));
    // One sync finds both, in another order than they were played.
    await steam(ids.hades, 20);
    await steam(ids.tunic, 10);
    expect(await order()).toEqual(["Hades", "Tunic"]);
    await steam(ids.tunic, 30);
    expect(await order()).toEqual(["Tunic", "Hades"]);
    // The play log agrees.
    const log = (await (await t.app.request("/api/sessions")).json()) as PlaySession[];
    expect(log.map((s) => s.game.title)).toEqual(["Tunic", "Hades"]);
  });

  it("doesn't take an import's added games for just played", async () => {
    // An import sets the start date itself, or clears it.
    const res = await t.app.request("/api/library", json("POST", { source: "manual", title: "Celeste", status: "playing" }));
    const { id } = (await res.json()) as LibraryEntry;
    await t.database.db.update(libraryEntries).set({ startedOn: null }).where(eq(libraryEntries.id, id)).run();
    expect(await order()).toEqual(["Tunic", "Hades", "Celeste"]);
  });
});
