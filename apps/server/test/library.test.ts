import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { addDays, entryKey, type LibraryEntry, localIsoDate } from "@zeta/shared";
import { discoverHidden, playSessions } from "../src/db/schema.ts";
import { deleteEntries, deleteEntry, normalizeSavedPlatforms, normalizeTitle, setCustomArt } from "../src/library.ts";
import { games, libraryEntries } from "../src/db/schema.ts";
import { eq } from "drizzle-orm";
import { ImageStore, sniffImage, writeAtomic } from "../src/images.ts";
import { PNG, testApp } from "./helpers.ts";

type App = Awaited<ReturnType<typeof testApp>>;

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function add(app: App["app"], body: Record<string, unknown>) {
  const res = await app.request("/api/library", json("POST", { source: "manual", ...body }));
  return { res, body: (await res.json()) as LibraryEntry & { error?: string; duplicate?: LibraryEntry } };
}

describe("library", () => {
  let t: App;
  beforeEach(async () => {
    t = await testApp();
  });

  it("adds a manual game and lists it", async () => {
    const { res, body } = await add(t.app, { title: "Outer Wilds", releaseYear: 2019, platform: "windows" });
    expect(res.status).toBe(201);
    expect(body).toMatchObject({
      status: "backlog",
      platforms: ["PC"],
      minutesPlayed: 0,
      game: { title: "Outer Wilds", source: "manual", releaseYear: 2019, coverUrl: null, timeToBeat: null },
    });
    const list = (await (await t.app.request("/api/library")).json()) as LibraryEntry[];
    expect(list.map((e) => e.game.title)).toEqual(["Outer Wilds"]);
  });

  it("saves the storefront given when adding", async () => {
    const { body } = await add(t.app, { title: "Tunic", storefront: "Steam" });
    expect(body.storefront).toBe("Steam");
  });

  it("rejects a bad body with a 400, saying what is wrong", async () => {
    const res = await t.app.request("/api/library", json("POST", { source: "manual", title: "  " }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "Title is required", issues: [{ path: "title" }] });
    // Zod's own wording isn't for people.
    const typed = await t.app.request("/api/library", json("POST", { source: "manual", title: 7 }));
    expect(await typed.json()).toMatchObject({ error: "Invalid request", issues: [{ path: "title" }] });
  });

  it("adds a game once when asked twice at the same time", async () => {
    const both = await Promise.all([add(t.app, { title: "Tunic" }), add(t.app, { title: "Tunic" })]);
    expect(both.map((r) => r.res.status).sort()).toEqual([201, 409]);
  });

  it("never dates a finish before the start, and still edits a game saved that way", async () => {
    const tomorrow = addDays(localIsoDate(), 1);
    const { body } = await add(t.app, { title: "Tunic" });
    const patch = (b: object) => t.app.request(`/api/library/${body.id}`, json("PATCH", b));
    // A browser ahead of the server's day can start a game "tomorrow".
    expect((await patch({ startedOn: tomorrow })).status).toBe(200);
    expect(await (await patch({ status: "completed" })).json()).toMatchObject({ startedOn: tomorrow, finishedOn: tomorrow });
    expect((await patch({ startedOn: addDays(tomorrow, 1) })).status).toBe(400);
    expect((await patch({ finishedOn: localIsoDate() })).status).toBe(400);
    // Saved by an older version.
    await t.database.db.update(libraryEntries).set({ startedOn: "2099-01-01", finishedOn: "2024-01-01" }).where(eq(libraryEntries.id, body.id)).run();
    expect((await patch({ rating: 8 })).status).toBe(200);
  });

  it("stores a cleared field as nothing", async () => {
    const { body } = await add(t.app, { title: "Tunic", storefront: "Steam" });
    const res = await t.app.request(`/api/library/${body.id}`, json("PATCH", { storefront: " ", notes: "" }));
    expect(await res.json()).toMatchObject({ storefront: null, notes: null });
  });

  it("warns about duplicates, ignoring case and punctuation, unless forced", async () => {
    await add(t.app, { title: "Hades II" });
    const dup = await add(t.app, { title: "hades ii!" });
    expect(dup.res.status).toBe(409);
    expect(dup.body.duplicate?.game.title).toBe("Hades II");
    const forced = await add(t.app, { title: "hades ii!", force: true });
    expect(forced.res.status).toBe(201);
  });

  it("standardizes platform names saved before normalization, once", async () => {
    const { body } = await add(t.app, { title: "Old entry" });
    // Saved the old way, straight into the database.
    await t.database.db
      .update(libraryEntries)
      .set({ platforms: ["PS5", "PlayStation 5", "Playdate"] })
      .run();
    expect(await normalizeSavedPlatforms(t.database.db)).toBe(1);
    const entry = (await (await t.app.request(`/api/library/${body.id}`)).json()) as LibraryEntry;
    expect(entry.platforms).toEqual(["PlayStation 5", "Playdate"]);
    expect(await normalizeSavedPlatforms(t.database.db)).toBe(0);
  });

  it("normalizes titles for matching", () => {
    expect(normalizeTitle("Pokémon: Legends – Arceus")).toBe(normalizeTitle("pokemon legends arceus"));
  });

  it("sets start and finish dates from status changes", async () => {
    const { body } = await add(t.app, { title: "Celeste", status: "playing" });
    expect(body.startedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const res = await t.app.request(`/api/library/${body.id}`, json("PATCH", { status: "completed", rating: 9 }));
    expect(await res.json()).toMatchObject({ status: "completed", rating: 9, finishedOn: expect.stringMatching(/^\d{4}/) });
  });

  it("edits manual game details, and refuses a finish before the start", async () => {
    const { body } = await add(t.app, { title: "Celest" });
    const ok = await t.app.request(`/api/library/${body.id}`, json("PATCH", { title: "Celeste", releaseYear: 2018, notes: "B-sides" }));
    expect(await ok.json()).toMatchObject({ notes: "B-sides", game: { title: "Celeste", releaseYear: 2018 } });
    const bad = await t.app.request(`/api/library/${body.id}`, json("PATCH", { startedOn: "2024-05-02", finishedOn: "2024-05-01" }));
    expect(bad.status).toBe(400);
  });

  it("sets a custom time to beat when the game has none", async () => {
    const { body } = await add(t.app, { title: "Homebrew game" });
    const res = await t.app.request(`/api/library/${body.id}`, json("PATCH", { customTtbMinutes: 600 }));
    expect(await res.json()).toMatchObject({ customTtbMinutes: 600 });
  });

  it("changes status in bulk", async () => {
    const a = (await add(t.app, { title: "A" })).body;
    const b = (await add(t.app, { title: "B" })).body;
    const res = await t.app.request("/api/library", json("PATCH", { ids: [a.id, b.id], status: "dropped" }));
    expect(await res.json()).toEqual({ updated: 2 });
    // Already dropped: nothing changes, and the count says so.
    const again = await t.app.request("/api/library", json("PATCH", { ids: [a.id, b.id], status: "dropped" }));
    expect(await again.json()).toEqual({ updated: 0 });
    const list = (await (await t.app.request("/api/library")).json()) as LibraryEntry[];
    expect(list.every((e) => e.status === "dropped")).toBe(true);
  });

  it("leaves a finish out of the yearly total", async () => {
    const a = (await add(t.app, { title: "A", status: "completed" })).body;
    expect(a.finishCounts).toBe(true);
    const one = await t.app.request(`/api/library/${a.id}`, json("PATCH", { finishCounts: false }));
    // Only the count changes: it stays completed, with its date.
    expect(await one.json()).toMatchObject({ status: "completed", finishedOn: a.finishedOn, finishCounts: false });
    // Or right when adding it as completed.
    const added = await add(t.app, { title: "C", status: "completed", finishCounts: false });
    expect(added.body).toMatchObject({ status: "completed", finishedOn: a.finishedOn, finishCounts: false });
    // Not completed yet: nothing to leave out, so a later finish counts.
    const later = await add(t.app, { title: "D", finishCounts: false });
    const done = await t.app.request(`/api/library/${later.body.id}`, json("PATCH", { status: "completed" }));
    expect(await done.json()).toMatchObject({ finishCounts: true });
  });

  it("leaves many finishes out of the yearly total at once, and brings them back", async () => {
    const a = (await add(t.app, { title: "A", status: "completed" })).body;
    const b = (await add(t.app, { title: "B", status: "completed", finishCounts: false })).body;
    const c = (await add(t.app, { title: "C", status: "backlog" })).body;
    const finishes = async (body: object) => await (await t.app.request("/api/library/finishes", json("PATCH", body))).json();
    // C has no finish to leave out.
    expect(await finishes({ exclude: [a.id, c.id], include: [b.id] })).toEqual({ updated: 2 });
    const list = (await (await t.app.request("/api/library")).json()) as LibraryEntry[];
    expect(list.map((e) => [e.game.title, e.status, e.finishCounts])).toEqual([
      ["C", "backlog", true],
      ["B", "completed", true],
      ["A", "completed", false],
    ]);
    expect(list.find((e) => e.id === a.id)?.finishedOn).toBe(a.finishedOn);
    expect(await finishes({ exclude: [a.id], include: [] })).toEqual({ updated: 0 });
    const done = await t.app.request(`/api/library/${c.id}`, json("PATCH", { status: "completed" }));
    expect(await done.json()).toMatchObject({ finishCounts: true });
  });

  it("counts a new finish again, unless told not to", async () => {
    const { body } = await add(t.app, { title: "A", status: "completed" });
    const patch = async (p: object) => (await (await t.app.request(`/api/library/${body.id}`, json("PATCH", p))).json()) as LibraryEntry;
    await patch({ finishCounts: false });
    // Same finish date: still the finish I left out.
    await patch({ status: "playing" });
    expect(await patch({ status: "completed" })).toMatchObject({ finishCounts: false });
    // No date left, so completing it is a new finish.
    await patch({ status: "playing", finishedOn: null });
    expect(await patch({ status: "completed" })).toMatchObject({ finishCounts: true });
    await patch({ status: "playing", finishedOn: null });
    expect(await patch({ status: "completed", finishCounts: false })).toMatchObject({ finishCounts: false });
    // Correcting the date keeps the choice; a new finish with its own date counts.
    expect(await patch({ startedOn: "2026-12-01", finishedOn: "2026-12-05" })).toMatchObject({ finishCounts: false });
    await patch({ status: "playing" });
    expect(await patch({ status: "completed", finishedOn: "2026-12-08" })).toMatchObject({ finishCounts: true });
  });

  it("totals play time and lists sessions", async () => {
    const { body } = await add(t.app, { title: "Balatro" });
    await t.database.db.insert(playSessions).values([
      { entryId: body.id, playedOn: "2026-12-01", minutes: 45 },
      { entryId: body.id, playedOn: "2026-12-02", minutes: 30, note: "Ante 8" },
    ]);
    const entry = (await (await t.app.request(`/api/library/${body.id}`)).json()) as LibraryEntry;
    expect(entry.minutesPlayed).toBe(75);
    const sessions = (await (await t.app.request(`/api/library/${body.id}/sessions`)).json()) as { note: string | null }[];
    expect(sessions.map((s) => s.note)).toEqual(["Ante 8", null]);
  });

  it("404s an unknown game", async () => {
    expect((await t.app.request("/api/library/999")).status).toBe(404);
    expect((await t.app.request("/api/library/abc")).status).toBe(404);
    expect((await t.app.request("/api/library/999", json("PATCH", { status: "dropped" }))).status).toBe(404);
  });

  it("uploads a cover, serves it, and cleans it up on delete", async () => {
    const { body } = await add(t.app, { title: "Tunic" });
    const form = new FormData();
    form.set("file", new File([PNG], "cover.png", { type: "image/png" }));
    const res = await t.app.request(`/api/library/${body.id}/cover`, { method: "PUT", body: form });
    expect(res.status).toBe(200);
    const { game } = (await res.json()) as LibraryEntry;
    expect(game.coverUrl).toMatch(/^\/api\/images\/[a-f0-9]{32}\.png$/);

    const img = await t.app.request(game.coverUrl!);
    expect(img.headers.get("content-type")).toBe("image/png");
    // Browser only: a reverse proxy must not serve art to someone who isn't logged in.
    expect(img.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(PNG);

    expect((await t.app.request(`/api/library/${body.id}`, { method: "DELETE" })).status).toBe(204);
    expect(readdirSync(t.imagesDir)).toEqual([]);
    expect((await t.app.request(`/api/library/${body.id}`)).status).toBe(404);
  });

  it("deletes many games at once with all that is theirs, and skips ones already gone", async () => {
    const [a, b, c] = [(await add(t.app, { title: "A" })).body, (await add(t.app, { title: "B" })).body, (await add(t.app, { title: "C" })).body];
    const cover = async (id: number, bytes: Uint8Array<ArrayBuffer>) => {
      const form = new FormData();
      form.set("file", new File([bytes], "cover.png", { type: "image/png" }));
      const res = await t.app.request(`/api/library/${id}/cover`, { method: "PUT", body: form });
      return ((await res.json()) as LibraryEntry).game.coverUrl!.split("/").pop();
    };
    await cover(a.id, Uint8Array.from([...PNG, 1]));
    // B's cover is C's too, so it stays.
    await cover(b.id, PNG);
    const shared = await cover(c.id, PNG);
    for (const { id } of [a, c]) {
      await t.app.request(`/api/library/${id}/sessions`, json("POST", { playedOn: localIsoDate(), minutes: 30 }));
      await t.app.request("/api/up-next", json("POST", { entryId: id }));
    }
    const { db } = t.database;
    await db
      .insert(discoverHidden)
      .values([a, c].map((e) => ({ key: entryKey(e.id), title: e.game.title })))
      .run();

    const remove = (ids: number[]) => t.app.request("/api/library/delete", json("POST", { ids }));
    expect(await (await remove([a.id, b.id, 999])).json()).toEqual({ deleted: 2 });
    const list = (await (await t.app.request("/api/library")).json()) as LibraryEntry[];
    expect(list.map((e) => e.id)).toEqual([c.id]);
    expect((await db.select().from(games).all()).map((g) => g.title)).toEqual(["C"]);
    expect((await db.select().from(playSessions).all()).map((s) => s.entryId)).toEqual([c.id]);
    expect((await db.select().from(discoverHidden).all()).map((h) => h.key)).toEqual([entryKey(c.id)]);
    expect(readdirSync(t.imagesDir)).toEqual([shared]);

    expect(await (await remove([a.id])).json()).toEqual({ deleted: 0 });
    expect((await remove([])).status).toBe(400);
  });

  for (const kind of ["cover", "hero"] as const) {
    it(`shows an uploaded ${kind} over the game database's, and brings that back on remove`, async () => {
      const { body } = await add(t.app, { title: "Tunic" });
      const upload = async (bytes: Uint8Array<ArrayBuffer>) => {
        const form = new FormData();
        form.set("file", new File([bytes], "art.png", { type: "image/png" }));
        const res = await t.app.request(`/api/library/${body.id}/${kind}`, { method: "PUT", body: form });
        expect(res.status).toBe(200);
        return ((await res.json()) as LibraryEntry).game;
      };
      const url = kind === "cover" ? "coverUrl" : "heroUrl";
      const custom = kind === "cover" ? "customCover" : "customHero";

      // Stand in for art from IGDB: an upload moved to the game database's column.
      const original = await upload(PNG);
      const moved = kind === "cover" ? { coverPath: games.customCoverPath, customCoverPath: null } : { heroPath: games.customHeroPath, customHeroPath: null };
      await t.database.db.update(games).set(moved).where(eq(games.id, body.game.id)).run();

      const mine = await upload(Uint8Array.from([...PNG, 1]));
      expect(mine[url]).not.toBe(original[url]);
      expect(mine[custom]).toBe(true);
      expect(readdirSync(t.imagesDir)).toHaveLength(2);

      const res = await t.app.request(`/api/library/${body.id}/${kind}`, { method: "DELETE" });
      const { game } = (await res.json()) as LibraryEntry;
      expect(game[url]).toBe(original[url]);
      expect(game[custom]).toBe(false);
      // The uploaded file is gone; the game database's stays.
      expect(readdirSync(t.imagesDir)).toEqual([original[url]!.split("/").pop()]);
    });
  }

  it("refuses files that are not images", async () => {
    const { body } = await add(t.app, { title: "Tunic" });
    const form = new FormData();
    form.set("file", new File(["<svg onload=alert(1)>"], "x.png", { type: "image/png" }));
    const res = await t.app.request(`/api/library/${body.id}/cover`, { method: "PUT", body: form });
    expect(res.status).toBe(400);
    expect(readdirSync(t.imagesDir)).toEqual([]);
  });

  it("answers a broken upload with a 400 in JSON", async () => {
    const { body } = await add(t.app, { title: "Tunic" });
    const headers = { "Content-Type": "multipart/form-data; boundary=x" };
    const res = await t.app.request(`/api/library/${body.id}/cover`, { method: "PUT", headers, body: "--x\r\nnot a form" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
  });

  it("still counts as deleted when an art file can't be removed", async () => {
    const { body } = await add(t.app, { title: "Tunic" });
    const images = new ImageStore(t.imagesDir);
    await setCustomArt(t.database.db, images, body.id, "cover", PNG);
    images.remove = () => Promise.reject(new Error("EACCES"));
    expect(await deleteEntries(t.database.db, images, [body.id])).toBe(1);
  });

  it("keeps no file when the game is deleted during the upload", async () => {
    const { body } = await add(t.app, { title: "Tunic" });
    const images = new ImageStore(t.imagesDir);
    const save = images.save.bind(images);
    images.save = async (bytes) => {
      const name = await save(bytes);
      await deleteEntry(t.database.db, images, body.id);
      return name;
    };
    await expect(setCustomArt(t.database.db, images, body.id, "cover", PNG)).rejects.toThrow("Game not found");
    expect(readdirSync(t.imagesDir)).toEqual([]);
  });

  it("leaves no temp file behind when a write fails", async () => {
    // A folder in the way: the rename fails.
    const file = join(t.imagesDir, "taken");
    mkdirSync(join(file, "x"), { recursive: true });
    await expect(writeAtomic(t.imagesDir, file, PNG)).rejects.toThrow();
    expect(readdirSync(t.imagesDir)).toEqual(["taken"]);
  });

  it("only serves stored image names", async () => {
    for (const name of ["..%2Fzeta.db", "x.svg", "abc.png"]) {
      expect((await t.app.request(`/api/images/${name}`)).status).toBe(404);
    }
    expect(existsSync(join(t.imagesDir))).toBe(true);
  });
});

describe("sniffImage", () => {
  it("knows image types by their bytes", () => {
    expect(sniffImage(PNG)).toBe("png");
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("jpg");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("webp");
    // AVIF with major brand mif1 and avif as a compatible brand.
    const avif = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypmif1\0\0\0\0mif1avif")]);
    expect(sniffImage(avif)).toBe("avif");
    expect(sniffImage(new TextEncoder().encode("<svg xmlns='x'></svg>"))).toBeNull();
  });
});
