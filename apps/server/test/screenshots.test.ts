import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { GameProvider } from "../src/providers/types.ts";
import { Screenshots } from "../src/screenshots.ts";
import { PNG, testApp } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function setup(games: object[] = [{ id: 5, screenshots: [{ image_id: "sc1" }, { image_id: "../x" }, { image_id: "sc2" }, { image_id: "sc1" }] }]) {
  const calls: string[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "tok", expires_in: 5_000_000 });
    calls.push(url.startsWith("https://images.igdb.com/") ? url : String(init?.body));
    return url.startsWith("https://images.igdb.com/") ? new Response(PNG) : Response.json(games);
  });
  const t = await testApp({ fetch: fetch as unknown as typeof globalThis.fetch });
  await t.app.request("/api/lookups/igdb", json("PUT", { clientId: "id", clientSecret: "secret" }));
  return { ...t, calls, dir: join(t.imagesDir, "..", "igdb-cache") };
}

describe("screenshots", () => {
  it("lists a game's screenshots in IGDB's order, asking IGDB once", async () => {
    const { app, calls } = await setup();
    const list = async () => (await app.request("/api/lookups/screenshots/5")).json();
    const expected = ["sc1", "sc2"].map((id) => ({ url: `/api/lookups/screenshot/${id}`, fullUrl: `/api/lookups/screenshot-full/${id}` }));
    expect(await list()).toEqual(expected);
    expect(await list()).toEqual(expected);
    expect(calls).toEqual(["fields screenshots.image_id; where id = 5; limit 1;"]);
  });

  it("has an empty list when IGDB has none, or doesn't know the game", async () => {
    for (const games of [[], [{ id: 5 }]]) {
      const { app } = await setup(games);
      expect(await (await app.request("/api/lookups/screenshots/5")).json()).toEqual([]);
    }
  });

  it("downloads each picture once, in both sizes", async () => {
    const { app, calls, dir } = await setup();
    for (const path of ["screenshot/sc1", "screenshot/sc1", "screenshot-full/sc1"]) {
      const res = await app.request(`/api/lookups/${path}`);
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
    }
    expect(calls).toEqual(["t_720p", "t_1080p"].map((size) => `https://images.igdb.com/igdb/image/upload/${size}/sc1.jpg`));
    expect(readdirSync(dir).sort()).toEqual(["screenshot-full-sc1.img", "screenshot-sc1.img"]);
    expect((await app.request("/api/lookups/screenshot/..%2Fzeta.db")).status).toBe(404);
  });

  it("gives nothing while lookups are off, not even what is kept", async () => {
    const { app } = await setup();
    await app.request("/api/lookups/screenshots/5");
    await app.request("/api/lookups/screenshot/sc1");
    await app.request("/api/lookups/enabled", json("PUT", { enabled: false }));
    expect((await app.request("/api/lookups/screenshots/5")).status).toBe(409);
    expect((await app.request("/api/lookups/screenshot/sc1")).status).toBe(409);
  });

  it("drops the oldest pictures past the limit, and nothing else in the folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zeta-shots-"));
    const provider = { image: vi.fn(async () => PNG) } as unknown as GameProvider;
    const shots = new Screenshots(dir, { maxBytes: PNG.length * 2 });

    writeFileSync(join(dir, "cover-co1.img"), PNG);
    for (const [i, id] of ["a", "b", "c"].entries()) {
      await shots.get(provider, "screenshot", id);
      if (i < 2) utimesSync(join(dir, `screenshot-${id}.img`), 1000 + i, 1000 + i);
    }
    // The clean-up doesn't hold up the picture.
    await vi.waitFor(() => expect(readdirSync(dir).sort()).toEqual(["cover-co1.img", "screenshot-b.img", "screenshot-c.img"]));
  });

  it("keeps to the limit when pictures arrive during a clean-up", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zeta-shots-"));
    const provider = { image: vi.fn(async () => PNG) } as unknown as GameProvider;
    // Enough files that the clean-up is still going through them when the second picture arrives.
    const limit = 1000;
    for (let i = 0; i < limit; i++) writeFileSync(join(dir, `screenshot-old${i}.img`), PNG);
    const shots = new Screenshots(dir, { maxBytes: PNG.length * limit });
    await shots.get(provider, "screenshot", "new1");
    await shots.get(provider, "screenshot", "new2");
    await vi.waitFor(() => expect(readdirSync(dir)).toHaveLength(limit), { timeout: 3000 });
  });
});
