import { createHmac } from "node:crypto";
import { Writable } from "node:stream";
import { eq } from "drizzle-orm";
import type { AuthStatus } from "@zeta/shared";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { MAX_AUTH_BYTES, MAX_JSON_BYTES } from "../src/app.ts";
import { games, libraryEntries } from "../src/db/schema.ts";
import { errorMessage } from "../src/errors.ts";
import { applyItems } from "../src/imports/apply.ts";
import { ImageStore } from "../src/images.ts";
import { logOptions } from "../src/log.ts";
import { IgdbProvider } from "../src/providers/igdb.ts";
import { ProviderError } from "../src/providers/types.ts";
import { getSetting, setSetting } from "../src/settings.ts";
import { testApp, testDatabase } from "./helpers.ts";

const json = (method: string, body: unknown, cookie = ""): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify(body),
});
const cookies = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

describe("request size", () => {
  it("refuses a huge body before login, with or without a declared length", async () => {
    const { app } = await testApp();
    await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk" }));
    const big = JSON.stringify({ password: "x".repeat(MAX_AUTH_BYTES) });
    const headers = { "Content-Type": "application/json" };
    const declared = await app.request("/api/auth/login", { method: "POST", headers: { ...headers, "Content-Length": String(big.length) }, body: big });
    const chunked = await app.request("/api/auth/login", { method: "POST", headers, body: big });
    for (const res of [declared, chunked]) {
      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({ error: "Request too large" });
    }
  });

  it("takes the longest passwords, with every character escaped", async () => {
    const { app } = await testApp();
    const longest = "\\u00e9".repeat(200);
    const body = `{"password":"${longest}","currentPassword":"${longest}"}`;
    const res = await app.request("/api/auth/password", { method: "PUT", headers: { "Content-Type": "application/json" }, body });
    // 400: read, and too easy to guess.
    expect(res.status).toBe(400);
  });

  it("answers 401 without reading a body, unless logged in", async () => {
    const { app } = await testApp();
    const cookie = cookies(await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk" })));
    const send = async (path: string, cookie: string) => {
      let read = 0;
      const chunk = new Uint8Array(64 * 1024);
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            read += chunk.length;
            controller.enqueue(chunk);
          },
        },
        { highWaterMark: 0 },
      );
      const headers = { "Content-Type": "application/json", Cookie: cookie };
      const res = await app.request(path, { method: "POST", headers, body, duplex: "half" } as RequestInit);
      return { status: res.status, read };
    };
    // Health is open to read, not to write.
    for (const path of ["/api/library", "/api/health", "/api/nothing"]) expect(await send(path, ""), path).toEqual({ status: 401, read: 0 });
    expect((await app.request("/api/health")).status).toBe(200);
    const loggedIn = await send("/api/library", cookie);
    expect(loggedIn.status).toBe(413);
    expect(loggedIn.read).toBeLessThanOrEqual(MAX_JSON_BYTES + 64 * 1024);
  });

  it("never reads a JSON route's body sent as a form", async () => {
    const { app } = await testApp();
    const form = new FormData();
    form.set("password", "x".repeat(MAX_JSON_BYTES + 1));
    expect((await app.request("/api/auth/login", { method: "POST", body: form })).status).toBe(400);
  });

  it("still takes a 5,000 game choice", async () => {
    const { app } = await testApp();
    const changes = Array.from({ length: 5000 }, (_, index) => ({ index, target: { type: "igdb", igdbId: 1_000_000 + index }, status: "completed" }));
    // 404: read and validated, there's just no such import.
    expect((await app.request("/api/imports/1", json("PATCH", { changes }))).status).toBe(404);
  });
});

describe("password change", () => {
  it("leaves no session behind from a login with the old password", async () => {
    const { app } = await testApp();
    let password = "violin ember dusk";
    let cookie = cookies(await app.request("/api/auth/password", json("PUT", { password })));
    // The login starts at different points of the change (checking, hashing, saving).
    for (const delay of [0, 40, 80, 120]) {
      const next = `violin ember dusk copper ${delay}`;
      const change = app.request("/api/auth/password", json("PUT", { password: next, currentPassword: password }, cookie));
      await new Promise((r) => setTimeout(r, delay));
      const login = await app.request("/api/auth/login", json("POST", { password }));
      cookie = cookies(await change);
      const status = (await (await app.request("/api/auth", { headers: { Cookie: cookies(login) } })).json()) as AuthStatus;
      expect(status.authenticated, `login ${delay} ms into the change`).toBe(false);
      password = next;
    }
  });

  /** Holds the database from just after `requests` start (they are hashing), so both queue behind it in order. */
  const overlap = async (database: Awaited<ReturnType<typeof testDatabase>>, requests: () => (Response | Promise<Response>)[]) => {
    const started = requests();
    await new Promise((r) => setTimeout(r, 15));
    await database.db.transaction(() => new Promise((r) => setTimeout(r, 600)));
    return Promise.all(started);
  };

  it("doesn't trust a device that logged in with the old password during the change", async () => {
    const { app, database } = await testApp();
    const password = "violin ember dusk";
    const cookie = cookies(await app.request("/api/auth/password", json("PUT", { password })));
    const [login] = await overlap(database, () => [
      app.request("/api/auth/login", json("POST", { password })),
      app.request("/api/auth/password", json("PUT", { password: "copper maple tide", currentPassword: password }, cookie)),
    ]);
    expect(login?.status).toBe(200);
    const [id = "", signature] = /zeta_device=([^;]+)/.exec(cookies(login!))?.[1]?.split(".") ?? [];
    const key = (await getSetting(database.db, "deviceKey"))?.key ?? "";
    expect(signature).toBeTruthy();
    expect(createHmac("sha256", key).update(id).digest("base64url")).not.toBe(signature);
  });

  it("isn't undone by turning login off with the old password meanwhile", async () => {
    const { app, database } = await testApp();
    const password = "violin ember dusk";
    const cookie = cookies(await app.request("/api/auth/password", json("PUT", { password })));
    const checked = await getSetting(database.db, "login");
    const off = app.request("/api/auth/password", json("DELETE", { password }, cookie));
    await new Promise((r) => setTimeout(r, 15));
    // The change lands while the old password is still being checked.
    await setSetting(database.db, "login", { hash: `${checked?.hash}changed` });
    expect((await off).status).toBe(403);
    expect(await getSetting(database.db, "login")).not.toBeNull();
  });

  it("lets only one of two first passwords win", async () => {
    const { app } = await testApp();
    const set = (password: string) => app.request("/api/auth/password", json("PUT", { password }));
    const results = await Promise.all([set("violin ember dusk"), set("copper maple tide")]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 403]);
  });
});

describe("failed queries", () => {
  const failure = async () => {
    const { db, sqlite } = await testDatabase();
    sqlite.exec("DROP TABLE settings");
    return setSetting(db, "igdb", { clientId: "id", clientSecret: "s3cret" }).then(
      () => expect.unreachable(),
      (err: unknown) => err,
    );
  };

  it("give a message without the query's values", async () => {
    expect(errorMessage(await failure())).toBe("no such table: settings");
  });

  it("are logged without the query's values", async () => {
    const lines: string[] = [];
    const out = new Writable({
      write(chunk, _enc, done) {
        lines.push(String(chunk));
        done();
      },
    });
    pino({ ...logOptions, level: "error" }, out).error({ err: await failure() }, "Unhandled error");
    expect(lines.join("")).toContain("no such table: settings");
    expect(lines.join("")).toContain("insert into");
    expect(lines.join("")).not.toContain("s3cret");
  });
});

describe("transactions", () => {
  it("nest: an inner failure undoes only the inner part, an outer one undoes both", async () => {
    const { db } = await testDatabase();
    const add = (title: string) => db.transaction((tx) => tx.insert(games).values({ title }).run());
    const titles = async () => (await db.select({ title: games.title }).from(games).all()).map((g) => g.title);
    await db.transaction(async () => {
      await add("outer");
      const inner = db.transaction(async () => {
        await add("inner");
        throw new Error("inner");
      });
      await expect(inner).rejects.toThrow("inner");
    });
    expect(await titles()).toEqual(["outer"]);
    await expect(
      db.transaction(async () => {
        await add("lost");
        throw new Error("outer");
      }),
    ).rejects.toThrow("outer");
    expect(await titles()).toEqual(["outer"]);
  });

  it("take turns when nested ones start together: only the failed one is undone", async () => {
    for (const failing of [0, 1]) {
      const { db } = await testDatabase();
      const part = (n: number) =>
        db.transaction(async (tx) => {
          await tx
            .insert(games)
            .values({ title: `part ${n}` })
            .run();
          await new Promise((r) => setTimeout(r, n === 0 ? 10 : 1));
          if (n === failing) throw new Error("part failed");
        });
      const results = await db.transaction(() => Promise.allSettled([part(0), part(1)]));
      expect(results.map((r) => r.status)).toEqual(failing ? ["fulfilled", "rejected"] : ["rejected", "fulfilled"]);
      expect((await db.select().from(games).all()).map((g) => g.title)).toEqual([`part ${1 - failing}`]);
    }
  });

  it("end only after every nested one has: a failure in Promise.all leaves nothing behind", async () => {
    const { db } = await testDatabase();
    const add = (title: string) =>
      db.transaction(async (tx) => {
        await tx.insert(games).values({ title }).run();
        await new Promise((r) => setTimeout(r, 5));
      });
    const fail = () =>
      db.transaction(async () => {
        throw new Error("part failed");
      });
    await expect(db.transaction(() => Promise.all([fail(), add("queued"), add("queued too")]))).rejects.toThrow("part failed");
    await new Promise((r) => setTimeout(r, 30));
    expect(await db.select().from(games).all()).toEqual([]);
  });

  it("keep the real error when SQLite rolls back by itself", async () => {
    const { db, sqlite } = await testDatabase();
    sqlite.exec("CREATE TRIGGER full BEFORE INSERT ON games BEGIN SELECT RAISE(ROLLBACK, 'disk is full'); END");
    const add = () => db.transaction((tx) => tx.insert(games).values({ title: "x" }).run());
    for (const attempt of [add, () => db.transaction(add)]) {
      expect(errorMessage(await attempt().catch((err: unknown) => err))).toBe("disk is full");
    }
  });

  it("an IGDB game whose imported details fail is reported as added, with a note", async () => {
    const { db, sqlite } = await testDatabase();
    const { imagesDir } = await testApp();
    sqlite.exec("CREATE TRIGGER no_steam BEFORE UPDATE OF steam_app_id ON library_entries BEGIN SELECT RAISE(ABORT, 'disk trouble'); END");
    const provider = new IgdbProvider(
      { clientId: "a", clientSecret: "b" },
      async (input) => {
        if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "t", expires_in: 5000 });
        return Response.json(String(input).endsWith("/games") ? [{ id: 1, name: "Hades" }] : []);
      },
      0,
    );
    const item = {
      index: 0,
      row: { title: "Hades", steamAppId: 1145360 },
      state: "auto" as const,
      reason: null,
      target: { type: "igdb" as const, igdbId: 1 },
      candidates: [],
    };
    const [added] = await applyItems(db, [item], { source: "csv", provider, images: new ImageStore(imagesDir) });
    expect(added?.result).toEqual({ outcome: "added", entryId: 1, note: "Added, but its details from the import weren't saved: disk trouble" });
  });

  it("an import that fails partway through a game saves none of it", async () => {
    const { db, sqlite } = await testDatabase();
    const { imagesDir } = await testApp();
    sqlite.exec("CREATE TRIGGER no_steam BEFORE UPDATE OF steam_app_id ON library_entries BEGIN SELECT RAISE(ABORT, 'disk trouble'); END");
    const row = { title: "Hades", rating: 9, steamAppId: 1145360 };
    const apply = (target: { type: "manual" } | { type: "entry"; entryId: number }) =>
      applyItems(db, [{ index: 0, row, state: "auto", reason: null, target, candidates: [] }], {
        source: "csv",
        provider: null,
        images: new ImageStore(imagesDir),
      });

    const [added] = await apply({ type: "manual" });
    expect(added?.result).toEqual({ outcome: "failed", error: "disk trouble" });
    expect(await db.select().from(games).all()).toEqual([]);

    const game = await db.insert(games).values({ title: "Hades" }).returning().get();
    const entry = await db.insert(libraryEntries).values({ gameId: game.id }).returning().get();
    const [merged] = await apply({ type: "entry", entryId: entry.id });
    expect(merged?.result).toEqual({ outcome: "failed", error: "disk trouble" });
    expect((await db.select().from(libraryEntries).where(eq(libraryEntries.id, entry.id)).get())?.rating).toBeNull();
  });
});

describe("IGDB connection", () => {
  const provider = (fetch: typeof globalThis.fetch) => new IgdbProvider({ clientId: "a", clientSecret: "b" }, fetch, 0);

  it("asks Twitch for one token when several calls start at once, and one more when it is refused", async () => {
    let tokens = 0;
    let refused = "";
    const p = provider(
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: `t${++tokens}`, expires_in: 5000 });
        const bearer = new Headers(init?.headers).get("authorization");
        return bearer === `Bearer ${refused}` ? new Response(null, { status: 401 }) : Response.json([]);
      }),
    );
    const three = () => Promise.all([p.search("a"), p.search("b"), p.game(1)]);
    await three();
    expect(tokens).toBe(1);
    refused = "t1";
    await three();
    expect(tokens).toBe(2);
  });

  it("says why IGDB can't be reached", async () => {
    const p = provider(async () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    });
    await expect(p.search("a")).rejects.toThrow("Can't reach IGDB: the connection was refused");
  });

  it("asks for Steam apps in sorted, smaller batches: an app can have several rows, and an answer holds 500", async () => {
    const bodies: string[] = [];
    const p = provider(async (input, init) => {
      if (String(input).startsWith("https://id.twitch.tv/")) return Response.json({ access_token: "t", expires_in: 5000 });
      bodies.push(String(init?.body));
      return Response.json([]);
    });
    await p.steamGames(Array.from({ length: 450 }, (_, i) => 450 - i));
    const ids = bodies.map((b) => [...b.matchAll(/"(\d+)"/g)].map((m) => Number(m[1])));
    expect(ids.map((b) => b.length)).toEqual([200, 200, 50]);
    expect(ids.flat()).toEqual(Array.from({ length: 450 }, (_, i) => i + 1));
    expect(bodies[0]).toContain("limit 500;");
  });

  it("reports an image cut off halfway as a provider problem, not a server error", async () => {
    const p = provider(async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("socket hang up")) })));
    await expect(p.image("abc", "cover")).rejects.toBeInstanceOf(ProviderError);
  });
});
