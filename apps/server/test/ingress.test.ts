import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { authSessions } from "../src/db/schema.ts";
import type { AppOptions } from "../src/app.ts";
import { testApp } from "./helpers.ts";

const SUPERVISOR = "172.30.32.2";
const PATH = "/api/hassio_ingress/aB3_x-9";
const PASSWORD = "violin ember dusk";

const INDEX = `<!doctype html><meta name="zeta-base" content="/" /><link href="/favicon.svg"><script src="/assets/index-1.js"></script>`;

function webDir() {
  const dir = mkdtempSync(join(tmpdir(), "zeta-web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), INDEX);
  writeFileSync(join(dir, "assets/index-1.js"), "1");
  return dir;
}

/** The one cookie an answer sets, as the browser sends it back. */
function cookieOf(res: Response) {
  const cookies = res.headers.getSetCookie();
  expect(cookies).toHaveLength(1);
  return cookies[0]!.split(";")[0]!;
}

interface Sender {
  address?: string;
  headers?: Record<string, string>;
  method?: string;
  body?: unknown;
}

/** An app with a `send` that says which address a request comes from. */
async function setup(options: Partial<AppOptions> = {}) {
  const { app, database } = await testApp({ homeAssistant: true, webDir: webDir(), ...options });
  const send = async (path: string, { address = SUPERVISOR, headers = {}, method = "GET", body }: Sender = {}) =>
    app.request(
      path,
      {
        method,
        headers: { "X-Ingress-Path": PATH, ...(body !== undefined && { "Content-Type": "application/json" }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      { incoming: { socket: { remoteAddress: address } } },
    );
  /** At ZETA's own port. */
  const direct = (path: string, sender: Sender = {}) =>
    send(path, { address: "192.168.1.20", ...sender, headers: { "X-Ingress-Path": "", ...sender.headers } });
  /** Turns login on from another browser, and returns its session cookie. */
  const login = async () => {
    const res = await direct("/api/auth/password", { method: "PUT", body: { password: PASSWORD } });
    return res.headers
      .getSetCookie()
      .find((c) => c.startsWith("zeta_session="))!
      .split(";")[0]!;
  };
  /** Logs in through Home Assistant, as `user`. */
  const enter = (password = PASSWORD, user = "ann") => send("/api/auth/login", { method: "POST", body: { password }, headers: { "X-Remote-User-Id": user } });
  /** Lets Home Assistant's login be enough there. */
  const skip = async (Cookie: string) => send("/api/auth/home-assistant", { method: "PUT", body: { skipPassword: true }, headers: { Cookie } });
  return { app, database, send, direct, login, enter, skip };
}

describe("through Home Assistant", () => {
  it("asks for ZETA's password", async () => {
    const { send, login, enter } = await setup();
    await login();
    expect((await send("/api/library")).status).toBe(401);
    expect(await (await send("/api/auth")).json()).toMatchObject({ enabled: true, authenticated: false, homeAssistant: true });
    expect((await enter("wrong")).status).toBe(401);
    const res = await enter();
    // Kept to ZETA's path: the rest of that address is Home Assistant's and its other apps'.
    expect(res.headers.getSetCookie()[0]).toMatch(new RegExp(`^zeta_ha_session=[\\w-]+; Max-Age=\\d+; Path=${PATH}; HttpOnly; SameSite=Lax$`));
    const headers = { Cookie: cookieOf(res) };
    expect((await send("/api/library", { headers })).status).toBe(200);
    expect(cookieOf(await send("/api/auth/logout", { method: "POST", headers }))).toBe("zeta_ha_session=");
    expect((await send("/api/library", { headers })).status).toBe(401);
  });

  it("marks the cookie Secure when Home Assistant was opened over HTTPS", async () => {
    const { send, login } = await setup();
    await login();
    const headers = { "X-Forwarded-Host": "ha.example.com", "X-Forwarded-Proto": "https" };
    expect((await send("/api/auth/login", { method: "POST", body: { password: PASSWORD }, headers })).headers.getSetCookie()[0]).toContain("Secure");
  });

  it("keeps the login there and the one at ZETA's port apart", async () => {
    const { send, direct, login, enter } = await setup();
    const port = await login();
    const inside = cookieOf(await enter());
    expect((await send("/api/library", { headers: { Cookie: port } })).status).toBe(401);
    expect((await direct("/api/library", { headers: { Cookie: inside } })).status).toBe(401);
    // Browsers send both on the same host name. Logging out of one leaves the other.
    const headers = { Cookie: `${inside}; ${port}` };
    expect((await send("/api/library", { headers })).status).toBe(200);
    await send("/api/auth/logout", { method: "POST", headers });
    expect((await send("/api/library", { headers })).status).toBe(401);
    expect((await direct("/api/library", { headers })).status).toBe(200);
  });

  it("counts wrong passwords per Home Assistant user, apart from ZETA's port", async () => {
    const { direct, login, enter } = await setup();
    await login();
    for (let i = 0; i < 5; i++) expect((await enter("wrong", "bob")).status).toBe(401);
    expect((await enter(PASSWORD, "bob")).status).toBe(429);
    expect((await enter(PASSWORD, "ann")).status).toBe(200);
    // Past the port's shared limit.
    for (let i = 0; i < 30; i++) await direct("/api/auth/login", { method: "POST", body: { password: "wrong" }, address: `192.168.1.${i + 30}` });
    expect((await direct("/api/auth/login", { method: "POST", body: { password: PASSWORD } })).status).toBe(429);
    expect((await enter(PASSWORD, "ann")).status).toBe(200);
  });

  it("can skip the password there, once someone who is logged in says so", async () => {
    const { send, direct, login, enter, skip } = await setup();
    await login();
    expect((await skip("")).status).toBe(401);
    expect(await (await skip(cookieOf(await enter()))).json()).toMatchObject({ authenticated: true, skipPassword: true });
    expect((await send("/api/library")).status).toBe(200);
    expect(await (await send("/api/auth")).json()).toMatchObject({ enabled: true, authenticated: true, homeAssistant: true, skipPassword: true });
    // The port still asks for it.
    expect(await (await direct("/api/auth")).json()).not.toHaveProperty("skipPassword");
    expect((await direct("/api/library")).status).toBe(401);
    expect(await (await direct("/api/auth")).json()).not.toHaveProperty("homeAssistant");
    // Off again: without a login of its own, this visitor is asked too.
    const off = await send("/api/auth/home-assistant", { method: "PUT", body: { skipPassword: false } });
    expect(await off.json()).toMatchObject({ authenticated: false });
    expect((await send("/api/library")).status).toBe(401);
  });

  it("forgets to skip the password when it is removed", async () => {
    const { send, login, enter, skip } = await setup();
    const noPassword = await skip("");
    expect(noPassword.status).toBe(400);
    await login();
    await skip(cookieOf(await enter()));
    await send("/api/auth/password", { method: "DELETE", body: { password: PASSWORD } });
    await login();
    expect((await send("/api/library")).status).toBe(401);
  });

  it("doesn't let a locked login be skipped", async () => {
    const { login, enter, skip } = await setup({ lockLogin: true });
    await login();
    expect((await skip(cookieOf(await enter()))).status).toBe(403);
  });

  it("says where ZETA's own port is, on the local name Home Assistant was opened with", async () => {
    const { send, direct } = await setup({ homeAssistantAddress: "http://homeassistant.local:9000" });
    const address = async (host?: string) =>
      ((await (await send("/api/auth", { headers: host ? { "X-Forwarded-Host": host } : {} })).json()) as { ownAddress?: string }).ownAddress;
    expect(await address("192.168.1.5:8123")).toBe("http://192.168.1.5:9000");
    expect(await address("[fd00::5]:8123")).toBe("http://[fd00::5]:9000");
    expect(await address("ha.lan")).toBe("http://ha.lan:9000");
    // Away from home, or no name at all: the machine's name.
    for (const host of ["ha.example.com", "abc.ui.nabu.casa", "a b", undefined]) {
      expect(await address(host), host).toBe("http://homeassistant.local:9000");
    }
    expect(await (await direct("/api/auth")).json()).not.toHaveProperty("ownAddress");
    // Port turned off in Home Assistant.
    expect(await (await (await setup()).send("/api/auth")).json()).not.toHaveProperty("ownAddress");
  });

  it("takes the header only from the Supervisor, in its own form, and as a Home Assistant app", async () => {
    const { send, login, enter, skip } = await setup();
    await login();
    await skip(cookieOf(await enter()));
    for (const address of ["172.30.32.1", "172.30.33.4", "127.0.0.1", "192.168.1.20", ""]) {
      expect((await send("/api/library", { address })).status, address).toBe(401);
    }
    expect((await send("/api/library", { address: `::ffff:${SUPERVISOR}` })).status).toBe(200);
    for (const path of ["", "/", "/api/hassio_ingress/", `${PATH}/x`, `${PATH}"><script>`, "//evil.example"]) {
      expect((await send("/api/library", { headers: { "X-Ingress-Path": path } })).status, path).toBe(401);
    }
    const docker = await setup({ homeAssistant: false });
    const port = await docker.login();
    await docker.skip(port);
    expect((await docker.send("/api/library")).status).toBe(401);
  });

  it("doesn't count a request without a known sender", async () => {
    const { app, login, enter, skip } = await setup();
    await login();
    await skip(cookieOf(await enter()));
    expect((await app.request("/api/library", { headers: { "X-Ingress-Path": PATH } })).status).toBe(401);
  });

  it("answers on any host name with login off", async () => {
    const { send, direct } = await setup();
    const headers = { Host: "ha.example.com", "X-Forwarded-Host": "ha.example.com" };
    expect((await send("/api/library", { headers })).status).toBe(200);
    expect((await direct("/api/library", { headers })).status).toBe(421);
  });

  it("refuses writes from another site", async () => {
    const { send, direct } = await setup();
    const forwarded = { "X-Forwarded-Host": "ha.example.com", "X-Forwarded-Proto": "https" };
    const write = async (headers: Record<string, string>) =>
      (await send("/api/auth/onboarded", { method: "POST", headers: { ...forwarded, ...headers } })).status;
    expect(await write({ Origin: "https://ha.example.com" })).toBe(200);
    expect(await write({ "Sec-Fetch-Site": "same-origin" })).toBe(200);
    expect(await write({ Origin: "https://evil.example" })).toBe(403);
    expect(await write({ "Sec-Fetch-Site": "cross-site" })).toBe(403);
    // Over plain HTTP a browser sends only Origin. Without the address it asked for, that can't be checked.
    const bare = { method: "POST", headers: { Origin: "http://homeassistant.local:8123" } };
    expect((await send("/api/auth/onboarded", bare)).status).toBe(200);
    expect((await direct("/api/auth/onboarded", bare)).status).toBe(403);
    expect((await send("/api/auth/onboarded", { ...bare, headers: { ...bare.headers, "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
  });

  it("sets one cookie at a time there: a Supervisor can drop the others", async () => {
    const { send } = await setup();
    const on = await send("/api/auth/password", { method: "PUT", body: { password: PASSWORD } });
    const headers = { Cookie: cookieOf(on) };
    expect((await send("/api/library", { headers })).status).toBe(200);
    // And leaves those of ZETA's own port alone.
    const off = await send("/api/auth/password", { method: "DELETE", body: { password: PASSWORD }, headers });
    expect(cookieOf(off)).toBe("zeta_ha_session=");
  });

  it("asks for the current password before changing it", async () => {
    const { send, login, enter } = await setup();
    await login();
    const headers = { Cookie: cookieOf(await enter()) };
    const change = (currentPassword?: string) =>
      send("/api/auth/password", { method: "PUT", body: { password: "copper lantern tide", currentPassword }, headers });
    expect((await change()).status).toBe(403);
    expect((await change(PASSWORD)).status).toBe(200);
  });

  it("sets only the new session's cookie when an old one was due for renewal", async () => {
    const { database, send, login, enter } = await setup();
    await login();
    const headers = { Cookie: cookieOf(await enter()) };
    const inTenDays = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const age = () => database.db.update(authSessions).set({ expiresAt: inTenDays });
    await age();
    expect(cookieOf(await send("/api/library", { headers }))).toBe(headers.Cookie);
    await age();
    const res = await send("/api/auth/password", { method: "PUT", body: { password: "copper lantern tide", currentPassword: PASSWORD }, headers });
    const changed = { Cookie: cookieOf(res) };
    expect((await send("/api/library", { headers: changed })).status).toBe(200);
    await age();
    expect(cookieOf(await send("/api/auth/logout", { method: "POST", headers: changed }))).toBe("zeta_ha_session=");
  });

  it("keeps an id for its login after logging out the others", async () => {
    const { database, send, login, enter } = await setup();
    await login();
    const headers = { Cookie: cookieOf(await enter()) };
    await send("/api/auth/devices", { method: "DELETE", headers });
    const [left, ...more] = await database.db.select().from(authSessions);
    expect(more).toEqual([]);
    expect(left!.deviceId).not.toBeNull();
  });

  it("lists every device, and can log out one or the others", async () => {
    const { send, direct, login, enter } = await setup();
    const port = await login();
    const first = cookieOf(await enter());
    const headers = { Cookie: cookieOf(await enter()) };
    const list = (await (await send("/api/auth/devices", { headers })).json()) as { id: string; current: boolean }[];
    expect(list.map((d) => d.current)).toEqual([true, false, false]);
    expect(await (await send(`/api/auth/devices/${list[1]!.id}`, { method: "DELETE", headers })).json()).toHaveLength(2);
    expect(await (await send("/api/auth/devices", { method: "DELETE", headers })).json()).toHaveLength(1);
    expect((await send("/api/library", { headers: { Cookie: first } })).status).toBe(401);
    expect((await direct("/api/library", { headers: { Cookie: port } })).status).toBe(401);
  });

  it("can log out every device while the password is skipped", async () => {
    const { send, direct, login, enter, skip } = await setup();
    const port = await login();
    const headers = { Cookie: cookieOf(await enter()) };
    await skip(headers.Cookie);
    const list = (await (await send("/api/auth/devices", { headers })).json()) as { current: boolean }[];
    expect(list.map((d) => d.current)).toEqual([false, false]);
    expect(await (await send("/api/auth/devices", { method: "DELETE", headers })).json()).toEqual([]);
    expect((await direct("/api/library", { headers: { Cookie: port } })).status).toBe(401);
  });

  it("sends the page with every address under its path, also for deep links", async () => {
    const { send, direct } = await setup();
    const under = INDEX.replace('content="/"', `content="${PATH}/"`).replace('href="/', `href="${PATH}/`).replace('src="/', `src="${PATH}/`);
    for (const path of ["/", "/index.html", "/library/12"]) {
      const res = await send(path, { headers: { "Accept-Encoding": "gzip, br" } });
      expect(await res.text(), path).toBe(under);
      expect(res.headers.get("cache-control")).toBe("no-cache");
      expect(await (await direct(path)).text(), path).toBe(INDEX);
    }
    expect(await (await send("/assets/index-1.js")).text()).toBe("1");
    expect((await send("/assets/gone.js")).status).toBe(404);
  });
});
