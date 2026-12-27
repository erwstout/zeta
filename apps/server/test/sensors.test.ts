import { createServer, type Server, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import { Aedes } from "aedes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { daysAgoIso, type LibraryEntry, localIsoDate, type SensorsStatus } from "@zeta/shared";
import type { Database } from "../src/db/client.ts";
import { ImageStore } from "../src/images.ts";
import { log } from "../src/log.ts";
import { type BrokerConfig, Sensors, type SensorsState } from "../src/sensors.ts";
import { getSetting } from "../src/settings.ts";
import { PNG, testApp } from "./helpers.ts";

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const LOGIN = { username: "zeta", password: "s3cret" };

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

/** A real MQTT broker in this process. `kept` is what it holds for Home Assistant, `sent` every message in order. */
async function startBroker(port = 0) {
  const aedes = await Aedes.createBroker({
    authenticate: (_client, username, password, done) => {
      const ok = username === LOGIN.username && password?.toString() === LOGIN.password;
      done(ok ? null : Object.assign(new Error("no"), { returnCode: 5 as const }), ok);
    },
  });
  const kept = new Map<string, Buffer>();
  const sent: string[] = [];
  aedes.on("publish", (p) => {
    if (p.topic.startsWith("$SYS")) return;
    sent.push(p.topic);
    const payload = Buffer.from(p.payload);
    if (payload.length) kept.set(p.topic, payload);
    else kept.delete(p.topic);
  });
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    aedes.handle(socket);
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    for (const s of sockets) s.destroy();
    await new Promise<void>((done) => server.close(() => done()));
    await new Promise<void>((done) => aedes.close(() => done()));
  };
  cleanups.push(close);
  const at = (part: string) => [...kept].find(([topic]) => topic.includes(part))?.[1];
  return {
    kept,
    sent,
    close,
    port: (server.address() as AddressInfo).port,
    clients: () => sockets.size,
    /** Cuts every connection, as a network failure does. */
    drop: () => sockets.forEach((s) => void s.destroy()),
    state: () => JSON.parse(at("/state")?.toString() ?? "null") as SensorsState | null,
    status: () => at("/status")?.toString(),
    cover: () => at("/cover"),
    discovery: () => JSON.parse(at("homeassistant/device/")?.toString() ?? "null"),
  };
}

const configFor = (port: number): BrokerConfig => ({ url: `mqtt://127.0.0.1:${port}`, ...LOGIN });

async function setup(broker: BrokerConfig | null, existing?: { database: Database; imagesDir: string }) {
  const { database, imagesDir } = existing ?? (await testApp());
  const sensors = new Sensors({ database, images: new ImageStore(imagesDir), broker, version: "1.2.3", checkEveryMs: 20, retryMs: 50 });
  cleanups.push(() => sensors.stop());
  const { app } = await testApp({ database, imagesDir, sensors });
  const call = async <T>(path: string, init?: RequestInit) => (await (await app.request(path, init)).json()) as T;
  return {
    app,
    database,
    imagesDir,
    sensors,
    call,
    status: () => call<SensorsStatus>("/api/sensors"),
    turn: (enabled: boolean) => call<SensorsStatus>("/api/sensors/enabled", json("PUT", { enabled })),
    add: (title: string, more: object = {}) => call<LibraryEntry>("/api/library", json("POST", { source: "manual", title, ...more })),
  };
}

describe("Home Assistant sensors", () => {
  it("are off by default, connect to nothing, and need a broker", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.sensors.start();
    expect(await t.status()).toEqual({ enabled: false, available: true, homeAssistant: false, connection: "off", error: null });
    expect(broker.clients()).toBe(0);

    const none = await setup(null);
    expect((await none.status()).available).toBe(false);
    expect((await none.app.request("/api/sensors/enabled", json("PUT", { enabled: true }))).status).toBe(409);
    expect((await none.status()).enabled).toBe(false);
  });

  it("say nothing's going on in an empty library", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect(broker.state()).toEqual({
      playing: "Nothing",
      playing_details: {},
      cover: false,
      week_hours: 0,
      backlog: 0,
      finished: 0,
      up_next: "Nothing",
      up_next_details: {},
      last_played: null,
      last_played_details: {},
    });
    expect(broker.cover()).toBeUndefined();
    expect(await t.status()).toMatchObject({ enabled: true, connection: "connected", error: null });
  });

  it("show the library by Home's rules, and follow changes", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.add("Older", { status: "playing", startedOn: daysAgoIso(1) });
    const hades = await t.add("Hades", { status: "playing", startedOn: daysAgoIso(2) });
    const first = await t.add("First up");
    const second = await t.add("Second up");
    for (const { id } of [first, second]) await t.app.request("/api/up-next", json("POST", { entryId: id }));
    await t.add("Done", { status: "completed", finishedOn: localIsoDate() });
    const left = await t.add("Left out", { status: "completed", finishedOn: localIsoDate() });
    await t.app.request("/api/library/finishes", json("PATCH", { include: [], exclude: [left.id] }));
    const play = (daysAgo: number, minutes: number) =>
      t.app.request(`/api/library/${hades.id}/sessions`, json("POST", { playedOn: daysAgoIso(daysAgo), minutes, finished: false }));
    await play(7, 600); // A day too old for the last 7.
    await play(6, 60);
    await play(0, 90);
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect(broker.state()).toMatchObject({
      playing: "Older",
      week_hours: 2.5,
      backlog: 2,
      finished: 1,
      up_next: "First up",
      up_next_details: { games: ["First up", "Second up"] },
      last_played: localIsoDate(),
      last_played_details: { game: "Hades", minutes: 90 },
    });

    await t.app.request(`/api/library/${hades.id}`, json("PATCH", { startedOn: localIsoDate(), platforms: ["PC"], customTtbMinutes: 600 }));
    await vi.waitFor(() => expect(broker.state()?.playing).toBe("Hades"));
    expect(broker.state()?.playing_details).toEqual({ platforms: ["PC"], hours_played: 12.5, progress: 100, also_playing: ["Older"] });
  });

  it("send the cover as an image, and take it back when it goes", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    const { id } = await t.add("Hades", { status: "playing" });
    const form = new FormData();
    form.set("file", new File([PNG], "cover.png"));
    expect((await t.app.request(`/api/library/${id}/cover`, { method: "PUT", body: form })).ok).toBe(true);
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect(new Uint8Array(broker.cover()!)).toEqual(PNG);
    expect(broker.state()?.cover).toBe(true);
    expect(broker.discovery().components.cover.content_type).toBe("image/png");
    await t.app.request(`/api/library/${id}`, json("PATCH", { status: "paused" }));
    await vi.waitFor(() => expect(broker.state()?.playing).toBe("Nothing"));
    expect(broker.cover()).toBeUndefined();
    expect(broker.state()?.cover).toBe(false);
  });

  it("send only what changed", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    broker.sent.length = 0;
    // Changes the database, but nothing the sensors show.
    await t.app.request("/api/settings", json("PATCH", { libraryView: "list" }));
    await t.add("Hades");
    await vi.waitFor(() => expect(broker.state()?.backlog).toBe(1));
    expect(broker.sent.filter((topic) => !topic.endsWith("/state"))).toEqual([]);
    expect(broker.sent).toHaveLength(1);
  });

  it("leave nothing on the broker when turned off, and come back as the same sensors", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    const before = [...broker.kept.keys()].sort();
    expect(await t.turn(false)).toMatchObject({ enabled: false, connection: "off" });
    await vi.waitFor(() => expect(broker.clients()).toBe(0));
    expect([...broker.kept]).toEqual([]);
    expect(await getSetting(t.database.db, "sensors")).toMatchObject({ enabled: false, remove: false });
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect([...broker.kept.keys()].sort()).toEqual(before);
  });

  it("are removed after a restart when the broker was away while turning off", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    await t.sensors.stop();
    const offline = await setup({ ...configFor(broker.port), url: "mqtt://127.0.0.1:1" }, t);
    await offline.sensors.start();
    await offline.turn(false);
    await offline.sensors.stop();
    expect(broker.discovery()).not.toBeNull();
    const again = await setup(configFor(broker.port), t);
    await again.sensors.start();
    await vi.waitFor(() => expect([...broker.kept]).toEqual([]));
    await vi.waitFor(() => expect(broker.clients()).toBe(0));
  });

  it("are unavailable while ZETA is stopped or its connection is lost", async () => {
    const broker = await startBroker();
    const t = await setup(configFor(broker.port));
    await t.turn(true);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    broker.sent.length = 0;
    broker.drop();
    await vi.waitFor(() => expect(broker.sent[0]).toMatch(/\/status$/));
    // Back by itself, with everything sent again.
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect(broker.sent.some((topic) => topic.startsWith("homeassistant/"))).toBe(true);
    await t.sensors.stop();
    expect(broker.status()).toBe("offline");
    expect(broker.discovery()).not.toBeNull();
  });

  it("say why there's no connection, once in the log, and never the password", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    const broker = await startBroker();
    const t = await setup({ ...configFor(broker.port), password: "wrong-one" });
    await t.turn(true);
    await vi.waitFor(async () => expect((await t.status()).connection).toBe("failed"));
    expect((await t.status()).error).toMatch(/refused the login/);
    await new Promise((done) => setTimeout(done, 200));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("wrong-one");
    await broker.close();
    await vi.waitFor(async () => expect((await t.status()).error).toMatch(/Couldn't reach the MQTT broker at 127\.0\.0\.1:\d+ .*keeps trying/));
  });

  it("connect on their own once the broker is there", async () => {
    vi.spyOn(log, "warn").mockImplementation(() => {});
    const { port, close } = await startBroker();
    await close();
    const t = await setup(configFor(port));
    await t.turn(true);
    await vi.waitFor(async () => expect((await t.status()).connection).toBe("failed"));
    const broker = await startBroker(port);
    await vi.waitFor(() => expect(broker.status()).toBe("online"));
    expect((await t.status()).connection).toBe("connected");
  });
});
