import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
  return { app, database, send, direct, login };
}

describe("through Home Assistant", () => {
  it("needs no ZETA login", async () => {
    const { send, direct, login } = await setup();
    await login();
    expect((await send("/api/library")).status).toBe(200);
    expect(await (await send("/api/auth")).json()).toMatchObject({ enabled: true, authenticated: true, homeAssistant: true });
    // The port still asks for it.
    expect((await direct("/api/library")).status).toBe(401);
    expect(await (await direct("/api/auth")).json()).not.toHaveProperty("homeAssistant");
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
    const { send, login } = await setup();
    await login();
    for (const address of ["172.30.32.1", "172.30.33.4", "127.0.0.1", "192.168.1.20", ""]) {
      expect((await send("/api/library", { address })).status, address).toBe(401);
    }
    expect((await send("/api/library", { address: `::ffff:${SUPERVISOR}` })).status).toBe(200);
    for (const path of ["", "/", "/api/hassio_ingress/", `${PATH}/x`, `${PATH}"><script>`, "//evil.example"]) {
      expect((await send("/api/library", { headers: { "X-Ingress-Path": path } })).status, path).toBe(401);
    }
    const docker = await setup({ homeAssistant: false });
    await docker.login();
    expect((await docker.send("/api/library")).status).toBe(401);
  });

  it("doesn't count a request without a known sender", async () => {
    const { app, login } = await setup();
    await login();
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

  it("never sets or removes a cookie: they would be Home Assistant's", async () => {
    const { send, direct, login } = await setup();
    const on = await send("/api/auth/password", { method: "PUT", body: { password: PASSWORD } });
    expect(await on.json()).toMatchObject({ enabled: true, authenticated: true, homeAssistant: true });
    // The browser also sends a cookie it got at ZETA's own port.
    const session = await (async () => {
      const res = await direct("/api/auth/login", { method: "POST", body: { password: PASSWORD } });
      return res.headers.getSetCookie()[0]!.split(";")[0]!;
    })();
    const headers = { Cookie: session };
    const answers = [
      on,
      await send("/api/auth", { headers }),
      await send("/api/auth/login", { method: "POST", body: { password: PASSWORD }, headers }),
      await send("/api/auth/logout", { method: "POST", headers }),
    ];
    // Logging out there didn't end the port's session.
    expect((await direct("/api/library", { headers })).status).toBe(200);
    answers.push(await send("/api/auth/password", { method: "DELETE", body: { password: PASSWORD }, headers }));
    for (const res of answers) {
      expect(res.status).toBe(200);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    await login();
  });

  it("asks for the current password before changing it", async () => {
    const { send, login } = await setup();
    await login();
    const change = (currentPassword?: string) => send("/api/auth/password", { method: "PUT", body: { password: "copper lantern tide", currentPassword } });
    expect((await change()).status).toBe(403);
    expect((await change(PASSWORD)).status).toBe(200);
  });

  it("lists the port's devices, and can log out one or all", async () => {
    const { send, direct, login } = await setup();
    const first = await login();
    const second = (await direct("/api/auth/login", { method: "POST", body: { password: PASSWORD } })).headers.getSetCookie()[0]!.split(";")[0]!;
    const list = (await (await send("/api/auth/devices", { headers: { Cookie: first } })).json()) as { id: string; current: boolean }[];
    expect(list.map((d) => d.current)).toEqual([false, false]);
    expect(await (await send(`/api/auth/devices/${list[0]!.id}`, { method: "DELETE" })).json()).toHaveLength(1);
    expect(await (await send("/api/auth/devices", { method: "DELETE" })).json()).toEqual([]);
    for (const Cookie of [first, second]) expect((await direct("/api/library", { headers: { Cookie } })).status).toBe(401);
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
