import type { AuthStatus, LoggedInDevice } from "@zeta/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { authSessions } from "../src/db/schema.ts";
import { deviceName } from "../src/deviceName.ts";
import { log } from "../src/log.ts";
import { DAY } from "../src/time.ts";
import { Auth, hashPassword, LoginThrottle, resetLogin, resetLoginOnce, verifyPassword } from "../src/auth.ts";
import { Hono } from "hono";
import { fromTrustedProxy, isLocalHost, type NetworkOptions, type NodeEnv, throttleKey } from "../src/network.ts";
import { testApp, testDatabase } from "./helpers.ts";

type App = Awaited<ReturnType<typeof testApp>>["app"];

const json = (method: string, body?: unknown, cookie?: string): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});

/** The `name=value` part of the session cookie a response set. */
const cookieOf = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? "";

async function enableLogin(app: App, password = "correct horse") {
  const res = await app.request("/api/auth/password", json("PUT", { password }));
  expect(res.status).toBe(200);
  return cookieOf(res);
}

describe("passwords", () => {
  it("hashes with scrypt and a salt, and verifies", async () => {
    const a = await hashPassword("hunter22");
    const b = await hashPassword("hunter22");
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("hunter22", a)).toBe(true);
    expect(await verifyPassword("hunter23", a)).toBe(false);
    expect(await verifyPassword("hunter22", "garbage")).toBe(false);
  });
});

describe("login", () => {
  let app: App;
  beforeEach(async () => {
    ({ app } = await testApp());
  });

  it("is off by default: everything is open", async () => {
    expect(await (await app.request("/api/auth")).json()).toEqual({ enabled: false, authenticated: true, onboarded: false });
    expect((await app.request("/api/library")).status).toBe(200);
  });

  it("when on, the API needs a session; health and login stay open", async () => {
    const cookie = await enableLogin(app);
    expect(cookie).toMatch(/^zeta_session=/);

    expect((await app.request("/api/library")).status).toBe(401);
    expect((await app.request("/api/images/x.png")).status).toBe(401);
    expect((await app.request("/api/health")).status).toBe(200);
    expect(await (await app.request("/api/auth")).json()).toMatchObject({ enabled: true, authenticated: false });

    expect((await app.request("/api/library", { headers: { Cookie: cookie } })).status).toBe(200);
    expect(await (await app.request("/api/auth", { headers: { Cookie: cookie } })).json()).toMatchObject({ authenticated: true });
  });

  it("sets an httpOnly, SameSite=Lax cookie, Secure only over HTTPS", async () => {
    const res = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const header = res.headers.get("set-cookie")!;
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).not.toContain("Secure");
    const https = await app.request("https://zeta.lan/api/auth/login", {
      ...json("POST", { password: "correct horse" }),
      headers: { "Content-Type": "application/json", Host: "zeta.lan" },
    });
    expect(https.headers.get("set-cookie")).toContain("Secure");
  });

  it("logs in and out", async () => {
    await enableLogin(app);
    const bad = await app.request("/api/auth/login", json("POST", { password: "nope" }));
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: "Wrong password" });

    const ok = await app.request("/api/auth/login", json("POST", { password: "correct horse" }));
    expect(ok.status).toBe(200);
    expect(await ok.clone().json()).toEqual({ enabled: true, authenticated: true, onboarded: false });
    const cookie = cookieOf(ok);
    expect((await app.request("/api/library", { headers: { Cookie: cookie } })).status).toBe(200);

    const out = await app.request("/api/auth/logout", json("POST", undefined, cookie));
    expect(out.status).toBe(200);
    expect(await out.json()).toMatchObject({ enabled: true, authenticated: false });
    expect((await app.request("/api/library", { headers: { Cookie: cookie } })).status).toBe(401);
  });

  it("changing the password needs the current one and signs out other sessions", async () => {
    const first = await enableLogin(app);
    const other = cookieOf(await app.request("/api/auth/login", json("POST", { password: "correct horse" })));

    const wrong = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk", currentPassword: "nope" }, first));
    expect(wrong.status).toBe(403);
    const missing = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk" }, first));
    expect(missing.status).toBe(403);

    const changed = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk", currentPassword: "correct horse" }, first));
    expect(changed.status).toBe(200);
    const fresh = cookieOf(changed);
    expect((await app.request("/api/library", { headers: { Cookie: other } })).status).toBe(401);
    expect((await app.request("/api/library", { headers: { Cookie: fresh } })).status).toBe(200);
    expect((await app.request("/api/auth/login", json("POST", { password: "violin ember dusk" }))).status).toBe(200);
  });

  it("can't change the password without a session", async () => {
    await enableLogin(app);
    const res = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk", currentPassword: "correct horse" }));
    expect(res.status).toBe(401);
  });

  it("rejects short passwords", async () => {
    const res = await app.request("/api/auth/password", json("PUT", { password: "short" }));
    expect(res.status).toBe(400);
  });

  it("rejects passwords that are easy to guess, with a reason", async () => {
    const res = await app.request("/api/auth/password", json("PUT", { password: "password1" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/commonly used|heavily used/) });
    expect(((await (await app.request("/api/auth")).json()) as AuthStatus).enabled).toBe(false);
  });

  it("refuses a weak new password before checking the current one", async () => {
    const cookie = await enableLogin(app);
    // A wrong current password with a weak new one: refused as weak, and no wrong-password try is used.
    for (let i = 0; i < 6; i++) {
      const res = await app.request("/api/auth/password", json("PUT", { password: "zeta2024!", currentPassword: "nope" }, cookie));
      expect(res.status).toBe(400);
    }
    const ok = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk", currentPassword: "correct horse" }, cookie));
    expect(ok.status).toBe(200);
  });

  it("turns login off with the password", async () => {
    const cookie = await enableLogin(app);
    expect((await app.request("/api/auth/password", json("DELETE", { password: "nope" }, cookie))).status).toBe(403);
    const off = await app.request("/api/auth/password", json("DELETE", { password: "correct horse" }, cookie));
    expect(off.status).toBe(200);
    expect(await off.json()).toMatchObject({ enabled: false, authenticated: true });
    expect((await app.request("/api/library")).status).toBe(200);
  });

  it("throttles wrong passwords", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ max: 2 })) });
    await enableLogin(app);
    for (let i = 0; i < 2; i++) expect((await app.request("/api/auth/login", json("POST", { password: "nope" }))).status).toBe(401);
    const blocked = await app.request("/api/auth/login", json("POST", { password: "correct horse" }));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("counts guesses sent in parallel", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ max: 5 })) });
    await enableLogin(app);
    const statuses = await Promise.all(
      Array.from({ length: 20 }, async () => (await app.request("/api/auth/login", json("POST", { password: "nope" }))).status),
    );
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(15);
  });

  it("keys the throttle on X-Forwarded-For only when the proxy is trusted", async () => {
    const send = (app: App, ip: string) =>
      app.request("/api/auth/login", {
        ...json("POST", { password: "nope" }),
        headers: { "Content-Type": "application/json", "X-Forwarded-For": `1.1.1.1, ${ip}` },
      });
    for (const trustProxy of [false, true]) {
      const database = await testDatabase();
      const { app } = await testApp({ database, trustProxy, auth: new Auth(database.db, new LoginThrottle({ max: 1 }), { trustProxy }) });
      await enableLogin(app);
      expect((await send(app, "203.0.113.1")).status).toBe(401);
      // A different client behind the proxy: its own count only when trusted.
      expect((await send(app, "203.0.113.2")).status).toBe(trustProxy ? 401 : 429);
    }
  });

  it("reads an address with a port, and ignores one that isn't an address", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, trustProxy: true, auth: new Auth(database.db, new LoginThrottle({ max: 1 }), { trustProxy: true }) });
    await enableLogin(app);
    const send = async (forwarded: string) =>
      (
        await app.request("/api/auth/login", {
          ...json("POST", { password: "nope" }),
          headers: { "Content-Type": "application/json", "X-Forwarded-For": forwarded },
        })
      ).status;
    // A new port for each connection is still the same caller.
    expect([await send("203.0.113.1:50001"), await send("203.0.113.1:50002"), await send("203.0.113.1")]).toEqual([401, 429, 429]);
    expect([await send("[2001:db8::1]:50001"), await send("2001:db8::1")]).toEqual([401, 429]);
    expect([await send("unknown"), await send("made-up")]).toEqual([401, 429]);
  });

  it("lets a known device log in while the shared cap is reached", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ globalMax: 1 })) });
    const setup = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const device = setup.headers.getSetCookie().find((c) => c.startsWith("zeta_device="));
    expect(device).toMatch(/HttpOnly/);
    expect(device).toMatch(/Path=\/api\/auth/);
    const deviceCookie = device!.split(";")[0]!;

    // Someone else uses up the shared limit.
    expect((await app.request("/api/auth/login", json("POST", { password: "nope" }))).status).toBe(401);
    expect((await app.request("/api/auth/login", json("POST", { password: "correct horse" }))).status).toBe(429);
    // A forged device cookie counts as unknown.
    const forged = deviceCookie.replace(/\.[^.]+$/, ".forged");
    expect((await app.request("/api/auth/login", json("POST", { password: "correct horse" }, forged))).status).toBe(429);
    // The owner's device still gets in.
    expect((await app.request("/api/auth/login", json("POST", { password: "correct horse" }, deviceCookie))).status).toBe(200);
  });

  it("forgets known devices when login is reset", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ globalMax: 1 })) });
    const setup = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const deviceCookie = setup.headers
      .getSetCookie()
      .find((c) => c.startsWith("zeta_device="))!
      .split(";")[0]!;
    await resetLogin(database.db);
    await enableLogin(app);
    expect((await app.request("/api/auth/login", json("POST", { password: "nope" }))).status).toBe(401);
    // The old device key is gone, so the cookie no longer skips the shared limit.
    expect((await app.request("/api/auth/login", json("POST", { password: "correct horse" }, deviceCookie))).status).toBe(429);
  });

  it("ignores forwarded headers from addresses that aren't the proxy", async () => {
    const database = await testDatabase();
    const network = { trustProxy: true, trustedProxies: ["172.18.0.0/16"] };
    const { app } = await testApp({ database, ...network, auth: new Auth(database.db, new LoginThrottle({ max: 1 }), network) });
    await enableLogin(app);
    const from = (peer: string, ip: string) =>
      app.request(
        "/api/auth/login",
        { ...json("POST", { password: "nope" }), headers: { "Content-Type": "application/json", "X-Forwarded-For": ip } },
        { incoming: { socket: { remoteAddress: peer } } },
      );
    // Straight to the port, from the LAN or the internet: a faked X-Forwarded-For doesn't give a fresh count.
    expect((await from("192.168.1.50", "198.51.100.1")).status).toBe(401);
    expect((await from("192.168.1.50", "198.51.100.2")).status).toBe(429);
    // Through the listed proxy (also as an IPv4-mapped address), each client has its own count.
    expect((await from("::ffff:172.18.0.2", "198.51.100.3")).status).toBe(401);
    expect((await from("172.18.0.2", "198.51.100.4")).status).toBe(401);
  });

  it("reads the caller's address from the proxy's own header, behind more than one proxy", async () => {
    const database = await testDatabase();
    const network = { trustProxy: true, trustedProxies: ["10.0.0.0/8"], clientIpHeader: "CF-Connecting-IP" };
    const { app } = await testApp({ database, ...network, auth: new Auth(database.db, new LoginThrottle({ max: 1 }), network) });
    await enableLogin(app);
    // As on Render: visitor, Cloudflare, Render's balancer (a new one now and then).
    const from = async (peer: string, visitor: string | null, balancer = "10.226.90.65") => {
      const headers = { "Content-Type": "application/json", "X-Forwarded-For": `${visitor ?? "203.0.113.50"}, 172.71.195.123, ${balancer}` };
      const init = { ...json("POST", { password: "nope" }), headers: visitor ? { ...headers, "CF-Connecting-IP": visitor } : headers };
      return (await app.request("/api/auth/login", init, { incoming: { socket: { remoteAddress: peer } } })).status;
    };
    expect(await from("10.0.0.2", "203.0.113.1")).toBe(401);
    expect(await from("10.0.0.2", "203.0.113.1", "10.226.90.66")).toBe(429);
    expect(await from("10.0.0.2", "203.0.113.2")).toBe(401);
    // Without the header, or with junk in it: the last X-Forwarded-For hop, and one warning that names no address.
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    expect(await from("10.0.0.2", null)).toBe(401);
    expect(await from("10.0.0.2", "junk")).toBe(429);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/no address in CF-Connecting-IP(?!.*\d+\.\d+)/)]]);
    warn.mockRestore();
    // From anyone but the proxy it means nothing.
    expect(await from("192.168.1.50", "203.0.113.3")).toBe(401);
    expect(await from("192.168.1.50", "203.0.113.4")).toBe(429);
  });

  it("limits a known device on its own", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ max: 2 })) });
    const setup = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const deviceCookie = setup.headers
      .getSetCookie()
      .find((c) => c.startsWith("zeta_device="))!
      .split(";")[0]!;
    for (let i = 0; i < 2; i++) {
      expect((await app.request("/api/auth/login", json("POST", { password: "nope" }, deviceCookie))).status).toBe(401);
    }
    expect((await app.request("/api/auth/login", json("POST", { password: "correct horse" }, deviceCookie))).status).toBe(429);
  });

  it("forgets other devices when the password changes", async () => {
    const database = await testDatabase();
    const { app } = await testApp({ database, auth: new Auth(database.db, new LoginThrottle({ globalMax: 1 })) });
    const deviceOf = (res: Response) =>
      res.headers
        .getSetCookie()
        .find((c) => c.startsWith("zeta_device="))!
        .split(";")[0]!;
    const setup = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    const oldDevice = deviceOf(setup);
    const session = cookieOf(setup);
    const changed = await app.request(
      "/api/auth/password",
      json("PUT", { password: "violin ember dusk", currentPassword: "correct horse" }, `${session}; ${oldDevice}`),
    );
    expect(changed.status).toBe(200);
    const newDevice = deviceOf(changed);
    expect(newDevice).not.toBe(oldDevice);
    // Fill the shared limit: the old cookie no longer skips it, the fresh one does.
    expect((await app.request("/api/auth/login", json("POST", { password: "nope" }))).status).toBe(401);
    expect((await app.request("/api/auth/login", json("POST", { password: "violin ember dusk" }, oldDevice))).status).toBe(429);
    expect((await app.request("/api/auth/login", json("POST", { password: "violin ember dusk" }, newDevice))).status).toBe(200);
  });

  it("keeps a locked password from being changed or turned off", async () => {
    const { app, database } = await testApp({ lockLogin: true });
    const status = async (cookie = "") => (await app.request("/api/auth", { headers: { Cookie: cookie } })).json();
    // The first one can be set, and only then is it locked.
    expect(await status()).not.toHaveProperty("locked");
    const set = await app.request("/api/auth/password", json("PUT", { password: "correct horse" }));
    expect(await set.clone().json()).toMatchObject({ enabled: true, locked: true });
    const cookie = cookieOf(set);
    expect(await status(cookie)).toMatchObject({ enabled: true, authenticated: true, locked: true });

    // A guest who has the right password.
    const change = await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk", currentPassword: "correct horse" }, cookie));
    const off = await app.request("/api/auth/password", json("DELETE", { password: "correct horse" }, cookie));
    for (const res of [change, off]) {
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toContain("locked");
    }
    // Nothing changed: same password, and this session still works.
    expect(await status(cookie)).toMatchObject({ authenticated: true });
    const login = await app.request("/api/auth/login", json("POST", { password: "correct horse" }));
    expect(await login.json()).toEqual({ enabled: true, authenticated: true, onboarded: false, locked: true });

    // The owner's way back in still works.
    expect(await resetLogin(database.db)).toBe(true);
    expect((await app.request("/api/auth/password", json("PUT", { password: "violin ember dusk" }))).status).toBe(200);
  });

  it("can be reset at startup (ZETA_RESET_LOGIN)", async () => {
    const t = await testApp();
    const cookie = await enableLogin(t.app);
    expect(await resetLogin(t.database.db)).toBe(true);
    expect(await (await t.app.request("/api/auth", { headers: { Cookie: cookie } })).json()).toMatchObject({ enabled: false });
    expect(await resetLogin(t.database.db)).toBe(false);
  });

  it("resets only once while ZETA_RESET_LOGIN stays set", async () => {
    const t = await testApp();
    const marker = join(mkdtempSync(join(tmpdir(), "zeta-reset-")), ".login-reset");
    await enableLogin(t.app);
    expect(await resetLoginOnce(t.database.db, true, marker)).toBe("reset");
    await enableLogin(t.app, "violin ember dusk");
    // Restarted with the variable still set: the new password survives.
    expect(await resetLoginOnce(t.database.db, true, marker)).toBe("already-done");
    expect(await t.database.db.query.settings.findFirst()).toBeDefined();
    expect(await (await t.app.request("/api/auth")).json()).toMatchObject({ enabled: true });
    // Variable removed: the marker goes, ready for next time.
    expect(await resetLoginOnce(t.database.db, false, marker)).toBe("off");
    expect(existsSync(marker)).toBe(false);
  });

  it("marks the cookie Secure from X-Forwarded-Proto only behind a trusted proxy", async () => {
    for (const trustProxy of [false, true]) {
      const database = await testDatabase();
      const { app } = await testApp({ database, trustProxy, auth: new Auth(database.db, undefined, { trustProxy }) });
      const res = await app.request("/api/auth/password", {
        ...json("PUT", { password: "correct horse" }),
        headers: { "Content-Type": "application/json", "X-Forwarded-Proto": "https" },
      });
      expect(res.headers.get("set-cookie")?.includes("Secure")).toBe(trustProxy);
    }
  });

  it("ignores expired and forged sessions", async () => {
    await enableLogin(app);
    expect((await app.request("/api/library", { headers: { Cookie: "zeta_session=forged" } })).status).toBe(401);
  });

  it("marks setup done", async () => {
    const res = await app.request("/api/auth/onboarded", json("POST"));
    expect(await res.json()).toMatchObject({ onboarded: true });
    expect(await (await app.request("/api/auth")).json()).toMatchObject({ onboarded: true });
  });

  it("counts a library from before onboarding as set up", async () => {
    await app.request("/api/library", json("POST", { source: "manual", title: "Celeste" }));
    expect(await (await app.request("/api/auth")).json()).toMatchObject({ onboarded: true });
  });
});

const CHROME_ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36";
const SAFARI_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1";
const FIREFOX_WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0";

describe("device names", () => {
  it("names the browser and system", () => {
    expect(deviceName(CHROME_ANDROID)).toBe("Chrome on Android");
    expect(deviceName(SAFARI_IPHONE)).toBe("Safari on iOS");
    expect(deviceName(FIREFOX_WINDOWS)).toBe("Firefox on Windows");
  });

  it("doesn't name the system twice", () => {
    const samsung = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36";
    expect(deviceName(samsung)).toBe("Samsung Internet for Android");
  });

  it("names the model when the browser gives it", () => {
    expect(deviceName(CHROME_ANDROID, '"Pixel 10 Pro"')).toBe("Chrome on Pixel 10 Pro");
    const samsung = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36";
    expect(deviceName(samsung, '"SM-S938B"')).toBe("Samsung Internet on SM-S938B");
    // Computers send an empty model.
    expect(deviceName(FIREFOX_WINDOWS, '""')).toBe("Firefox on Windows");
    expect(deviceName(CHROME_ANDROID, "not quoted")).toBe("Chrome on Android");
    expect(deviceName(CHROME_ANDROID, `"${"x".repeat(500)}"`)!.length).toBeLessThanOrEqual(60);
  });

  it("copes with missing, odd and huge user agents", () => {
    expect(deviceName(undefined)).toBeNull();
    expect(deviceName("")).toBeNull();
    expect(deviceName("???")).toBeNull();
    expect((deviceName(`${"x".repeat(5000)}/1 `) ?? "").length).toBeLessThanOrEqual(60);
  });
});

describe("logged-in devices", () => {
  const cookies = (res: Response) =>
    res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  const start = async (throttle?: LoginThrottle, lockLogin = false) => {
    const database = await testDatabase();
    const auth = new Auth(database.db, throttle, {}, lockLogin);
    const { app } = await testApp({ database, auth });
    const as = (cookie: string, userAgent = CHROME_ANDROID) => ({ headers: { "Content-Type": "application/json", Cookie: cookie, "User-Agent": userAgent } });
    const login = async (userAgent: string, cookie = "", password = "correct horse") =>
      app.request("/api/auth/login", { method: "POST", ...as(cookie, userAgent), body: JSON.stringify({ password }) });
    const setup = await app.request("/api/auth/password", { method: "PUT", ...as(""), body: JSON.stringify({ password: "correct horse" }) });
    const list = async (cookie: string) => (await (await app.request("/api/auth/devices", as(cookie))).json()) as LoggedInDevice[];
    const status = async (cookie: string) => (await app.request("/api/library", as(cookie))).status;
    return { app, auth, db: database.db, as, login, list, status, phone: cookies(setup) };
  };
  afterEach(() => vi.useRealTimers());

  it("keeps a visitor of a shared ZETA from seeing or logging out other devices (ZETA_LOCK_LOGIN)", async () => {
    const { app, as, login, list, status, phone } = await start(undefined, true);
    const guest = cookies(await login(FIREFOX_WINDOWS));
    expect(await list(guest)).toMatchObject([{ name: "Firefox on Windows", current: true }]);
    const [owner] = await list(phone);
    for (const path of ["/api/auth/devices", `/api/auth/devices/${owner!.id}`]) {
      const res = await app.request(path, { method: "DELETE", ...as(guest) });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: string }).error).toContain("other devices");
    }
    expect(await status(phone)).toBe(200);
    // The guest can still log out this browser.
    expect((await app.request("/api/auth/logout", { method: "POST", ...as(guest) })).status).toBe(200);
    expect(await status(guest)).toBe(401);
  });

  it("lists them, this one first, and needs a session", async () => {
    const { app, login, list, phone } = await start();
    await login(FIREFOX_WINDOWS);
    expect(await list(phone)).toEqual([
      { id: expect.any(String), name: "Chrome on Android", loggedInAt: expect.any(String), lastSeenAt: expect.any(String), current: true },
      { id: expect.any(String), name: "Firefox on Windows", loggedInAt: expect.any(String), lastSeenAt: expect.any(String), current: false },
    ]);
    expect((await app.request("/api/auth/devices")).status).toBe(401);
    expect((await app.request("/api/auth/devices", { method: "DELETE" })).status).toBe(401);
    expect((await app.request("/api/auth/devices/x", { method: "DELETE" })).status).toBe(401);
  });

  it("lists nothing while login is off", async () => {
    const { app } = await testApp();
    expect(await (await app.request("/api/auth/devices")).json()).toEqual([]);
    expect((await app.request("/api/auth/devices", { method: "DELETE" })).status).toBe(200);
  });

  it("logs out one device and forgets it", async () => {
    const { app, as, login, list, status, phone } = await start(new LoginThrottle({ globalMax: 1 }));
    const laptop = cookies(await login(FIREFOX_WINDOWS));
    const tablet = cookies(await login(SAFARI_IPHONE));
    const id = (await list(phone)).find((d) => d.name === "Firefox on Windows")!.id;
    const res = await app.request(`/api/auth/devices/${id}`, { method: "DELETE", ...as(phone) });
    expect(((await res.json()) as LoggedInDevice[]).map((d) => d.name)).toEqual(["Chrome on Android", "Safari on iOS"]);
    expect(await status(laptop)).toBe(401);
    expect(await status(tablet)).toBe(200);
    expect((await app.request(`/api/auth/devices/${id}`, { method: "DELETE", ...as(phone) })).status).toBe(404);

    // Its device cookie no longer skips the shared limit; the others' still do.
    expect((await login(FIREFOX_WINDOWS, "", "nope")).status).toBe(401);
    expect((await login(FIREFOX_WINDOWS, laptop)).status).toBe(429);
    expect((await login(SAFARI_IPHONE, tablet)).status).toBe(200);
  });

  it("forgets a device from before device ids were kept, too", async () => {
    const { app, db, as, login, list, status, phone } = await start(new LoginThrottle({ globalMax: 1 }));
    const laptop = cookies(await login(FIREFOX_WINDOWS));
    const id = (await list(phone)).find((d) => d.name === "Firefox on Windows")!.id;
    await db.update(authSessions).set({ deviceId: null }).where(eq(authSessions.id, id));
    const res = await app.request(`/api/auth/devices/${id}`, { method: "DELETE", ...as(phone) });
    expect(res.status).toBe(200);
    expect(await status(laptop)).toBe(401);
    expect(await status(phone)).toBe(200);

    // With no id to forget, every device cookie but this one's (sent anew) stops skipping the shared limit.
    expect((await login(FIREFOX_WINDOWS, "", "nope")).status).toBe(401);
    expect((await login(FIREFOX_WINDOWS, laptop)).status).toBe(429);
    expect((await login(CHROME_ANDROID, cookies(res))).status).toBe(200);
  });

  it("won't log out this device that way", async () => {
    const { app, as, list, status, phone } = await start();
    const [me] = await list(phone);
    expect((await app.request(`/api/auth/devices/${me!.id}`, { method: "DELETE", ...as(phone) })).status).toBe(400);
    expect(await status(phone)).toBe(200);
  });

  it("logs out and forgets every other device", async () => {
    const { app, as, login, list, status, phone } = await start(new LoginThrottle({ globalMax: 1 }));
    const laptop = cookies(await login(FIREFOX_WINDOWS));
    const res = await app.request("/api/auth/devices", { method: "DELETE", ...as(phone) });
    expect(await res.json()).toEqual([expect.objectContaining({ name: "Chrome on Android", current: true })]);
    expect(await status(laptop)).toBe(401);
    expect(await status(phone)).toBe(200);

    expect((await login(FIREFOX_WINDOWS, "", "nope")).status).toBe(401);
    expect((await login(FIREFOX_WINDOWS, laptop)).status).toBe(429);
    // This device got a cookie signed with the new key, and logging in again replaces its session.
    expect((await login(CHROME_ANDROID, cookies(res))).status).toBe(200);
    expect(await status(phone)).toBe(401);
    expect(await list(phone)).toEqual({ error: "Log in first" });
  });

  it("keeps one session per device", async () => {
    const { login, list, phone } = await start();
    const again = cookies(await login(CHROME_ANDROID, phone));
    expect(await list(again)).toHaveLength(1);
  });

  it("fills in logins from before devices were kept", async () => {
    const { app, as, db, login, list, phone } = await start();
    await db.update(authSessions).set({ device: null, deviceId: null, lastSeenAt: null });
    await app.request("/api/auth", as(phone));
    expect(await list(phone)).toEqual([expect.objectContaining({ name: "Chrome on Android", lastSeenAt: expect.any(String) })]);
    // The device id is back too: logging in again replaces the session.
    expect(await list(cookies(await login(CHROME_ANDROID, phone)))).toHaveLength(1);
  });

  it("fills in the device id even when the first request didn't carry it", async () => {
    const { db, login, list, status, phone } = await start();
    await db.update(authSessions).set({ device: null, deviceId: null, lastSeenAt: null });
    // A page that was open during the upgrade: its next call has only the session cookie, and counts as a use.
    expect(await status(phone.split("; ").find((c) => c.startsWith("zeta_session="))!)).toBe(200);
    expect((await db.select().from(authSessions))[0]).toMatchObject({ deviceId: null, lastSeenAt: expect.any(String) });
    await list(phone);
    expect((await db.select().from(authSessions))[0]!.deviceId).toEqual(expect.any(String));
    expect(await list(cookies(await login(CHROME_ANDROID, phone)))).toHaveLength(1);
  });

  it("doesn't trust a session that comes without its device cookie", async () => {
    const { app, as, login, phone } = await start(new LoginThrottle({ globalMax: 1 }));
    const stolen = phone.split("; ").find((c) => c.startsWith("zeta_session="))!;
    const res = await app.request("/api/auth/devices", { method: "DELETE", ...as(stolen) });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
    // The key changed all the same: the old device cookie no longer counts.
    expect((await login(FIREFOX_WINDOWS, "", "nope")).status).toBe(401);
    expect((await login(CHROME_ANDROID, phone)).status).toBe(429);
  });

  it("a device being logged out can't log out the others", async () => {
    const { app, as, db, list, login, status, phone } = await start();
    const id = (await list(phone))[0]!.id;
    for (const path of ["/api/auth/devices", `/api/auth/devices/${id}`]) {
      const laptop = cookies(await login(FIREFOX_WINDOWS));
      const laptopId = (await list(phone)).find((d) => !d.current)!.id;
      // The phone logs the laptop out just after the laptop's request was let in, before its change starts.
      const transaction = db.transaction.bind(db);
      const spy = vi.spyOn(db, "transaction").mockImplementationOnce(async (...args) => {
        await db.delete(authSessions).where(eq(authSessions.id, laptopId));
        return transaction(...args);
      });
      const res = await app.request(path, { method: "DELETE", ...as(laptop) });
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
      expect(res.status).toBe(401);
      expect(res.headers.getSetCookie()).toEqual([]);
      expect(await status(phone)).toBe(200);
    }
  });

  it("refuses a session that ends right after it was let in", async () => {
    const { app, auth, as, db, list, login, status, phone } = await start();
    const id = (await list(phone))[0]!.id;
    for (const [method, path] of [
      ["GET", "/api/auth/devices"],
      ["DELETE", "/api/auth/devices"],
      ["DELETE", `/api/auth/devices/${id}`],
    ] as const) {
      const laptop = cookies(await login(FIREFOX_WINDOWS));
      const sessionId = auth.sessionId.bind(auth);
      const spy = vi.spyOn(auth, "sessionId").mockImplementationOnce(async (c) => {
        const current = await sessionId(c);
        await db.delete(authSessions).where(eq(authSessions.id, current!));
        return current;
      });
      const res = await app.request(path, { method, ...as(laptop) });
      spy.mockRestore();
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(await res.json()).toEqual({ error: "Log in first" });
      expect(await status(phone)).toBe(200);
    }
  });

  it("still answers when the last use can't be saved", async () => {
    const { db, status, phone } = await start();
    await db.update(authSessions).set({ lastSeenAt: null });
    const update = vi.spyOn(db, "update").mockImplementation(() => {
      throw new Error("disk full");
    });
    expect(await status(phone)).toBe(200);
    expect(update).toHaveBeenCalled();
    update.mockRestore();
  });

  it("takes the model at login", async () => {
    const { app, as, list } = await start();
    const res = await app.request("/api/auth/login", {
      method: "POST",
      headers: { ...as("").headers, "Sec-CH-UA-Model": '"Pixel 10 Pro"' },
      body: JSON.stringify({ password: "correct horse" }),
    });
    expect((await list(cookies(res)))[0]!.name).toBe("Chrome on Pixel 10 Pro");
  });

  it("adds the model to an earlier login at once, and keeps it when a later request leaves it out", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T12:00:00Z") });
    const { app, as, db, list, status, phone } = await start();
    expect((await list(phone))[0]!.name).toBe("Chrome on Android");
    const withModel = () => app.request("/api/library", { headers: { ...as(phone).headers, "Sec-CH-UA-Model": '"Pixel 10 Pro"' } });
    vi.setSystemTime(new Date("2027-01-01T12:01:00Z"));
    await withModel();
    expect((await list(phone))[0]!.name).toBe("Chrome on Pixel 10 Pro");

    // The same name again isn't written on every request.
    const update = vi.spyOn(db, "update");
    await withModel();
    expect(update).not.toHaveBeenCalled();
    update.mockRestore();

    vi.setSystemTime(new Date("2027-01-01T12:10:00Z"));
    await status(phone);
    expect((await list(phone))[0]).toMatchObject({ name: "Chrome on Pixel 10 Pro", lastSeenAt: "2027-01-01T12:10:00.000Z" });
  });

  it("keeps the last use, to within a few minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-01T12:00:00Z") });
    const { list, status, phone } = await start();
    vi.setSystemTime(new Date("2027-01-01T12:04:00Z"));
    await status(phone);
    expect((await list(phone))[0]!.lastSeenAt).toBe("2027-01-01T12:00:00.000Z");
    vi.setSystemTime(new Date("2027-01-01T12:05:00Z"));
    await status(phone);
    expect((await list(phone))[0]!.lastSeenAt).toBe("2027-01-01T12:05:00.000Z");
  });

  it("ends a session after 30 days without use", async () => {
    const begin = Date.parse("2027-01-01T12:00:00Z");
    vi.useFakeTimers({ toFake: ["Date"], now: begin });
    const { login, list, status, phone } = await start();
    vi.setSystemTime(begin + 31 * DAY);
    expect(await status(phone)).toBe(401);
    // Expired ones aren't listed.
    expect(await list(cookies(await login(FIREFOX_WINDOWS)))).toHaveLength(1);
  });

  it("ends a session 90 days after its login, however much it is used", async () => {
    const begin = Date.parse("2027-01-01T12:00:00Z");
    vi.useFakeTimers({ toFake: ["Date"], now: begin });
    const { app, as, db, status, phone } = await start();
    let maxAge = 0;
    for (let day = 1; day < 90; day++) {
      vi.setSystemTime(begin + day * DAY);
      const res = await app.request("/api/library", as(phone));
      expect(res.status, `day ${day}`).toBe(200);
      const renewed = res.headers.getSetCookie().find((c) => c.startsWith("zeta_session="));
      if (renewed) maxAge = Number(/Max-Age=(\d+)/.exec(renewed)![1]);
    }
    // The last renewal's cookie ends with the session, not 30 days on.
    expect(maxAge).toBeLessThan((30 * DAY) / 1000);
    const [row] = await db.select().from(authSessions);
    expect(row!.expiresAt).toBe(new Date(begin + 90 * DAY).toISOString());
    vi.setSystemTime(begin + 90 * DAY);
    expect(await status(phone)).toBe(401);
    // Also when an older version had already renewed it past that.
    await db
      .update(authSessions)
      .set({ expiresAt: new Date(begin + 110 * DAY).toISOString() })
      .where(eq(authSessions.id, row!.id));
    expect(await status(phone)).toBe(401);
  });
});

describe("network", () => {
  it("keys IPv6 by /64", () => {
    expect(throttleKey("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(throttleKey("::ffff:192.168.1.5")).toBe("192.168.1.5");
    expect(throttleKey("10.0.0.2")).toBe("10.0.0.2");
  });

  it("trusts forwarded headers only from the proxy's addresses", async () => {
    const check = async (options: NetworkOptions, remoteAddress?: string) => {
      const app = new Hono<NodeEnv>().get("/", (c) => c.text(String(fromTrustedProxy(c, options))));
      const res = await app.request("/", {}, remoteAddress ? { incoming: { socket: { remoteAddress } } } : undefined);
      return (await res.text()) === "true";
    };
    expect(await check({}, "127.0.0.1")).toBe(false);
    // Default: loopback only. Not the LAN: any device there could fake the headers.
    expect(await check({ trustProxy: true }, "127.0.0.1")).toBe(true);
    expect(await check({ trustProxy: true }, "::1")).toBe(true);
    expect(await check({ trustProxy: true }, "192.168.1.50")).toBe(false);
    expect(await check({ trustProxy: true }, "10.0.0.2")).toBe(false);
    expect(await check({ trustProxy: true }, "203.0.113.9")).toBe(false);
    expect(await check({ trustProxy: true, trustedProxies: ["10.0.0.3"] }, "10.0.0.2")).toBe(false);
    expect(await check({ trustProxy: true, trustedProxies: ["10.0.0.0/8"] }, "::ffff:10.0.0.1")).toBe(true);
    expect(await check({ trustProxy: true, trustedProxies: ["203.0.113.0/24"] }, "203.0.113.9")).toBe(true);
    // In-process calls (tests) have no Node request; a closed socket has no address and isn't trusted.
    expect(await check({ trustProxy: true })).toBe(true);
    const closed = new Hono<NodeEnv>().get("/", (c) => c.text(String(fromTrustedProxy(c, { trustProxy: true }))));
    expect(await (await closed.request("/", {}, { incoming: { socket: {} } })).text()).toBe("false");
  });

  it("knows local host names", () => {
    for (const h of ["localhost", "127.0.0.1", "::1", "192.168.1.20", "nas", "zeta.local", "zeta.lan", "zeta.home.arpa", "app.localhost"]) {
      expect(isLocalHost(h), h).toBe(true);
    }
    for (const h of ["evil.example", "zeta.example.com"]) expect(isLocalHost(h), h).toBe(false);
    expect(isLocalHost("zeta.example.com", ["zeta.example.com"])).toBe(true);
    expect(isLocalHost("anything.example", ["*"])).toBe(true);
  });
});

describe("host check (DNS rebinding)", () => {
  const put = (app: App, host: string, extra: Record<string, string> = {}) =>
    app.request(`http://${host}/api/auth/password`, {
      ...json("PUT", { password: "correct horse" }),
      headers: { "Content-Type": "application/json", Host: host, ...extra },
    });

  it("refuses public host names while login is off", async () => {
    const { app } = await testApp();
    const res = await put(app, "evil.example");
    expect(res.status).toBe(421);
    expect(((await res.json()) as { error: string }).error).toContain("ZETA_ALLOWED_HOSTS");
    expect((await app.request("http://evil.example/api/library", { headers: { Host: "evil.example" } })).status).toBe(421);
    expect((await put(app, "192.168.1.20:8080")).status).toBe(200);
  });

  it("names the app's option, not the variable, in Home Assistant", async () => {
    const { app } = await testApp({ homeAssistant: true });
    const { error } = (await (await put(app, "homeassistant.fritz.box")).json()) as { error: string };
    expect(error).toContain("Allowed host names");
    expect(error).not.toContain("ZETA_ALLOWED_HOSTS");
  });

  it("allows listed hosts, and any host once login is on", async () => {
    const { app } = await testApp({ allowedHosts: ["zeta.example.com"] });
    expect((await put(app, "zeta.example.com")).status).toBe(200);
    // Login is on now: the session cookie protects every host.
    expect((await app.request("http://other.example/api/auth", { headers: { Host: "other.example" } })).status).toBe(200);
  });

  it("reads X-Forwarded-Host only from a trusted proxy", async () => {
    const forwarded = { "X-Forwarded-Host": "zeta.lan" };
    expect((await put((await testApp()).app, "evil.example", forwarded)).status).toBe(421);
    expect((await put((await testApp({ trustProxy: true })).app, "evil.example", forwarded)).status).toBe(200);
  });

  it("uses the proxy's own (last) X-Forwarded-Host, not one the page sent", async () => {
    const { app } = await testApp({ trustProxy: true });
    // An appending proxy puts the real host last; the page's value comes first.
    expect((await put(app, "evil.example", { "X-Forwarded-Host": "localhost, evil.example" })).status).toBe(421);
    expect((await put(app, "evil.example", { "X-Forwarded-Host": "evil.example, zeta.lan" })).status).toBe(200);
  });
});

describe("throttle", () => {
  it("caps tries across all addresses", () => {
    const t = new LoginThrottle({ max: 5, windowMs: 1000, globalMax: 3, globalWindowMs: 2000, now: () => 0 });
    t.fail("a");
    t.fail("b");
    expect(t.retryAfter("c")).toBe(0);
    t.fail("c");
    expect(t.retryAfter("d")).toBe(2);
  });

  it("keeps known devices out of the shared cap", () => {
    const t = new LoginThrottle({ max: 2, windowMs: 1000, globalMax: 1, now: () => 0 });
    t.fail("attacker");
    expect(t.retryAfter("someone")).toBeGreaterThan(0);
    // The owner's device still gets in, with a count of its own.
    expect(t.retryAfter("device:me", true)).toBe(0);
    t.fail("device:me", true);
    t.fail("device:me", true);
    expect(t.retryAfter("device:me", true)).toBe(1);
  });

  it("opens again after the window", () => {
    let now = 0;
    const t = new LoginThrottle({ max: 2, windowMs: 1000, now: () => now });
    t.fail("a");
    expect(t.retryAfter("a")).toBe(0);
    t.fail("a");
    expect(t.retryAfter("a")).toBe(1);
    expect(t.retryAfter("b")).toBe(0);
    now = 1001;
    expect(t.retryAfter("a")).toBe(0);
  });
});

describe("cross-site writes", () => {
  it("are refused, same-origin and script calls are not", async () => {
    const { app } = await testApp();
    const send = (headers: Record<string, string>) =>
      app.request("http://zeta.local/api/data/backups", { method: "POST", headers: { Host: "zeta.local", ...headers } });
    expect((await send({ "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await send({ "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await send({ Origin: "http://evil.example" })).status).toBe(403);
    // Same host, other scheme or port: a different origin.
    expect((await send({ Origin: "https://zeta.local" })).status).toBe(403);
    expect((await send({ Origin: "http://zeta.local:9999" })).status).toBe(403);
    // Not refused (409: these tests have no database file to back up).
    expect((await send({ "Sec-Fetch-Site": "same-origin" })).status).toBe(409);
    expect((await send({ Origin: "http://zeta.local" })).status).toBe(409);
    expect((await send({ Origin: "http://zeta.local:80" })).status).toBe(409);
    expect((await send({})).status).toBe(409);
    // Reads are never refused.
    expect((await app.request("/api/library", { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(200);
  });
});
