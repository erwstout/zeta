import { beforeEach, describe, expect, it } from "vitest";
import type { LibraryEntry } from "@zeta/shared";
import { testApp } from "./helpers.ts";

type App = Awaited<ReturnType<typeof testApp>>["app"];

const send = (app: App, method: string, path: string, body?: unknown) =>
  app.request(path, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function add(app: App, title: string, status = "backlog") {
  const res = await send(app, "POST", "/api/library", { source: "manual", title, status });
  return ((await res.json()) as LibraryEntry).id;
}

const queue = async (app: App) => ((await (await app.request("/api/up-next")).json()) as { ids: number[] }).ids;

describe("up next", () => {
  let app: App;
  let a: number;
  let b: number;
  let c: number;
  beforeEach(async () => {
    app = (await testApp()).app;
    a = await add(app, "Alpha");
    b = await add(app, "Beta");
    c = await add(app, "Gamma");
  });

  it("adds to the end or the top, without duplicates", async () => {
    await send(app, "POST", "/api/up-next", { entryId: a });
    await send(app, "POST", "/api/up-next", { entryId: b });
    await send(app, "POST", "/api/up-next", { entryId: a });
    expect(await queue(app)).toEqual([a, b]);
    const res = await send(app, "POST", "/api/up-next", { entryId: c, top: true });
    expect(await res.json()).toEqual({ ids: [c, a, b] });
    await send(app, "POST", "/api/up-next", { entryId: b, top: true });
    expect(await queue(app)).toEqual([b, c, a]);
  });

  it("shows each game's place in the library", async () => {
    await send(app, "POST", "/api/up-next", { entryId: b });
    await send(app, "POST", "/api/up-next", { entryId: a });
    const list = (await (await app.request("/api/library")).json()) as LibraryEntry[];
    expect(Object.fromEntries(list.map((e) => [e.game.title, e.upNextPosition]))).toEqual({ Alpha: 2, Beta: 1, Gamma: null });
  });

  it("reorders, and refuses an order that doesn't match the queue", async () => {
    for (const id of [a, b, c]) await send(app, "POST", "/api/up-next", { entryId: id });
    expect(await (await send(app, "PUT", "/api/up-next", { ids: [c, a, b] })).json()).toEqual({ ids: [c, a, b] });
    expect((await send(app, "PUT", "/api/up-next", { ids: [c, a] })).status).toBe(409);
    expect((await send(app, "PUT", "/api/up-next", { ids: [c, a, a] })).status).toBe(409);
    expect(await queue(app)).toEqual([c, a, b]);
  });

  it("removes a game", async () => {
    for (const id of [a, b]) await send(app, "POST", "/api/up-next", { entryId: id });
    expect(await (await send(app, "DELETE", `/api/up-next/${a}`)).json()).toEqual({ ids: [b] });
  });

  it("drops games that start, finish or are dropped, but keeps paused ones", async () => {
    for (const id of [a, b, c]) await send(app, "POST", "/api/up-next", { entryId: id });
    await send(app, "PATCH", `/api/library/${a}`, { status: "playing" });
    await send(app, "PATCH", `/api/library/${b}`, { status: "paused" });
    expect(await queue(app)).toEqual([b, c]);
    await send(app, "PATCH", "/api/library", { ids: [b, c], status: "completed" });
    expect(await queue(app)).toEqual([]);
  });

  it("won't queue a game you're playing, finished, dropped, or one that doesn't exist", async () => {
    for (const status of ["playing", "completed", "dropped"]) {
      const id = await add(app, `Delta ${status}`, status);
      expect((await send(app, "POST", "/api/up-next", { entryId: id })).status).toBe(400);
    }
    expect((await send(app, "POST", "/api/up-next", { entryId: 9999 })).status).toBe(404);
  });

  it("forgets a deleted game", async () => {
    await send(app, "POST", "/api/up-next", { entryId: a });
    await send(app, "DELETE", `/api/library/${a}`);
    expect(await queue(app)).toEqual([]);
  });
});
