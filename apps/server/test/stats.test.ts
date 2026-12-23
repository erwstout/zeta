import { describe, expect, it } from "vitest";
import type { LibraryEntry, PlaytimeStats } from "@zeta/shared";
import { testApp } from "./helpers.ts";

type App = Awaited<ReturnType<typeof testApp>>["app"];

const send = (app: App, method: string, path: string, body: unknown) =>
  app.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const add = async (app: App, title: string) => ((await (await send(app, "POST", "/api/library", { source: "manual", title })).json()) as LibraryEntry).id;
const playtime = async (app: App) => (await (await app.request("/api/stats/playtime")).json()) as PlaytimeStats;

describe("stats", () => {
  it("is empty with no sessions", async () => {
    const { app } = await testApp();
    expect(await playtime(app)).toEqual({ months: [], days: [] });
  });

  it("adds up the play log per game and month, and days per year", async () => {
    const { app } = await testApp();
    const a = await add(app, "Outer Wilds");
    const b = await add(app, "Tunic");
    const log = (id: number, playedOn: string, minutes?: number) => send(app, "POST", `/api/library/${id}/sessions`, { playedOn, minutes });
    await log(a, "2025-12-31", 30);
    await log(a, "2026-03-01", 60);
    await log(a, "2026-03-02", 45);
    await log(a, "2026-03-02");
    // Same day as another game: still one day played.
    await log(b, "2026-03-02", 20);
    await log(b, "2026-04-05");
    expect(await playtime(app)).toEqual({
      months: [
        { entryId: a, month: "2025-12", minutes: 30, sessions: 1, untimed: 0 },
        { entryId: a, month: "2026-03", minutes: 105, sessions: 3, untimed: 1 },
        { entryId: b, month: "2026-03", minutes: 20, sessions: 1, untimed: 0 },
        { entryId: b, month: "2026-04", minutes: 0, sessions: 1, untimed: 1 },
      ],
      days: [
        { year: 2025, days: 1 },
        { year: 2026, days: 3 },
      ],
    });
  });

  it("leaves out earlier playtime, which has no date", async () => {
    const { app } = await testApp();
    const id = await add(app, "Celeste");
    await send(app, "PATCH", `/api/library/${id}`, { status: "playing" });
    expect((await send(app, "PUT", `/api/library/${id}/earlier`, { minutes: 600 })).status).toBe(200);
    expect(await playtime(app)).toEqual({ months: [], days: [] });
  });
});
