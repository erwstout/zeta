import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateStatus } from "@zeta/shared";
import { Backups } from "../src/backups.ts";
import { openDatabase, runMigrations } from "../src/db/client.ts";
import { isNewer, parseRelease, plainNotes, RELEASES_URL, Updates } from "../src/updates.ts";
import { migrationsDir, testApp } from "./helpers.ts";

const release = (over: Record<string, unknown> = {}) => ({
  tag_name: "v0.7.0",
  name: "v0.7.0",
  body: "## Features\n\n* Updates from Settings",
  html_url: "https://github.com/erwstout/zeta/releases/tag/v0.7.0",
  published_at: "2026-12-20T10:00:00Z",
  draft: false,
  prerelease: false,
  ...over,
});

const servers: Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    s.close();
  }
});

/** A Watchtower on this machine. `answer` gives the status to send, or null to never answer. */
async function fakeWatchtower(answer: (req: IncomingMessage) => number | null = () => 200) {
  const calls: { method?: string; url?: string; auth?: string }[] = [];
  const server = createServer((req, res) => {
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    const status = answer(req);
    if (status !== null) res.writeHead(status).end();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { calls, watchtower: { url: `http://127.0.0.1:${port}`, token: "s3cret", image: "ghcr.io/erwstout/zeta" } };
}

/** A fetch that answers GitHub with `github`, and records calls. */
function fakeFetch({ github = () => Response.json(release()) }: { github?: () => Response | Promise<Response> } = {}) {
  const calls: Request[] = [];
  const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    calls.push(req);
    if (req.url === RELEASES_URL) return github();
    throw new Error(`Unexpected fetch ${req.url}`);
  });
  return { fetch: impl as unknown as typeof fetch, calls };
}

const read = async (res: Response | Promise<Response>) => (await (await res).json()) as UpdateStatus;
const post = { method: "POST" };
const put = (body: unknown): RequestInit => ({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** A file database, so the pre-update backup really runs. */
async function fileBackups() {
  const dir = mkdtempSync(join(tmpdir(), "zeta-upd-"));
  const database = openDatabase(join(dir, "zeta.db"));
  await runMigrations(database, migrationsDir);
  return { database, backups: new Backups(join(dir, "zeta.db"), join(dir, "backups")) };
}

const waitFor = async (app: { request: (p: string) => Response | Promise<Response> }, done: (s: UpdateStatus) => boolean) => {
  for (let i = 0; i < 100; i++) {
    const s = await read(app.request("/api/updates"));
    if (done(s)) return s;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("timed out");
};

describe("release parsing", () => {
  it("reads GitHub's latest release", () => {
    expect(parseRelease(release())).toEqual({
      version: "0.7.0",
      name: "v0.7.0",
      notes: "• Updates from Settings",
      url: "https://github.com/erwstout/zeta/releases/tag/v0.7.0",
      publishedAt: "2026-12-20T10:00:00Z",
    });
  });

  it("refuses odd tags and pre-releases, and never links outside the project", () => {
    expect(() => parseRelease(release({ tag_name: "nightly" }))).toThrow();
    expect(() => parseRelease(release({ prerelease: true }))).toThrow();
    expect(() => parseRelease({ nope: 1 })).toThrow();
    expect(parseRelease(release({ html_url: "https://evil.example/x" })).url).toBe("https://github.com/erwstout/zeta/releases/tag/v0.7.0");
    expect(parseRelease(release({ name: null, body: null }))).toMatchObject({ name: "v0.7.0", notes: "" });
  });

  it("compares versions; source builds are never behind", () => {
    expect(isNewer("0.7.0", "0.6.2")).toBe(true);
    expect(isNewer("0.6.2", "0.6.2")).toBe(false);
    expect(isNewer("0.10.0", "0.9.9")).toBe(true);
    expect(isNewer("0.7.0", "dev")).toBe(false);
  });
});

describe("update checks", () => {
  it("has nothing before the first check, and auto-check starts off", async () => {
    const { fetch, calls } = fakeFetch();
    const { app } = await testApp({ fetch, version: "0.6.2" });
    expect(await read(app.request("/api/updates"))).toEqual({
      current: "0.6.2",
      latest: null,
      available: false,
      checkedAt: null,
      checkError: null,
      autoCheck: false,
      method: "manual",
      job: { state: "idle", error: null, target: null },
    });
    expect(calls).toHaveLength(0);
  });

  it("checks GitHub on request and sends nothing about this server", async () => {
    const { fetch, calls } = fakeFetch();
    const { app } = await testApp({ fetch, version: "0.6.2" });
    const s = await read(app.request("/api/updates/check", post));
    expect(s).toMatchObject({ available: true, latest: { version: "0.7.0" }, checkError: null });
    expect(s.checkedAt).toEqual(expect.any(String));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.headers.get("user-agent")).toBe("ZETA");
    expect(calls[0]?.headers.get("cookie")).toBeNull();
  });

  it("leaves updating to Home Assistant when running as its app", async () => {
    const { fetch } = fakeFetch();
    const { database, backups } = await fileBackups();
    const updates = new Updates({ db: database.db, backups, version: "0.6.2", fetch, homeAssistant: true });
    expect(await updates.check()).toMatchObject({ available: true, method: "home-assistant" });
    await expect(updates.start()).rejects.toThrow(/Watchtower/);
  });

  it("is up to date when the newest release is this one", async () => {
    const { fetch } = fakeFetch({ github: () => Response.json(release({ tag_name: "v0.6.2" })) });
    const { app } = await testApp({ fetch, version: "0.6.2" });
    expect(await read(app.request("/api/updates/check", post))).toMatchObject({ available: false, latest: { version: "0.6.2" } });
  });

  it("keeps the last known release when a check fails", async () => {
    let fail = false;
    const { fetch } = fakeFetch({ github: () => (fail ? new Response("", { status: 404 }) : Response.json(release())) });
    const { app } = await testApp({ fetch, version: "0.6.2" });
    await app.request("/api/updates/check", post);
    fail = true;
    const s = await read(app.request("/api/updates/check", post));
    expect(s.latest?.version).toBe("0.7.0");
    expect(s.checkError).toMatch(/404/);
  });

  it("says plainly when GitHub's answer makes no sense or GitHub can't be reached", async () => {
    let github = (): Response => Response.json({ message: "hi" });
    const { fetch } = fakeFetch({ github: () => github() });
    const { app } = await testApp({ fetch, version: "0.6.2" });
    expect((await read(app.request("/api/updates/check", post))).checkError).toBe("Couldn't check for updates: GitHub sent an answer ZETA can't read");
    // Not JSON, e.g. a Wi-Fi login page: none of its text is shown.
    github = () => new Response("<html>Log in to the hotel Wi-Fi</html>");
    expect((await read(app.request("/api/updates/check", post))).checkError).toBe("Couldn't check for updates: GitHub sent an answer ZETA can't read");
    github = () => {
      throw new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.github.com"), { code: "ENOTFOUND" }) });
    };
    expect((await read(app.request("/api/updates/check", post))).checkError).toMatch(/its name wasn't found/);
  });

  it("explains GitHub's rate limit", async () => {
    const { fetch } = fakeFetch({ github: () => new Response("", { status: 403 }) });
    const { app } = await testApp({ fetch, version: "0.6.2" });
    expect((await read(app.request("/api/updates/check", post))).checkError).toMatch(/rate limit/);
  });

  it("retries a failed daily check after a few hours, not a day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { fetch, calls } = fakeFetch({ github: () => new Response("", { status: 500 }) });
      const { app } = await testApp({ fetch, version: "0.6.2" });
      await app.request("/api/updates/auto-check", put({ enabled: true }));
      vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
      await app.request("/api/updates/auto-check", put({ enabled: true }));
      expect(calls).toHaveLength(1);
      vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
      await app.request("/api/updates/auto-check", put({ enabled: true }));
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks right away when auto-check is turned on, and not again within a day", async () => {
    const { fetch, calls } = fakeFetch();
    const { app } = await testApp({ fetch, version: "0.6.2" });
    expect(await read(app.request("/api/updates/auto-check", put({ enabled: true })))).toMatchObject({ autoCheck: true, available: true });
    await app.request("/api/updates/auto-check", put({ enabled: true }));
    expect(calls).toHaveLength(1);
    expect((await app.request("/api/updates/auto-check", put({ enabled: "yes" }))).status).toBe(400);
  });
});

describe("updating", () => {
  it("is refused without Watchtower", async () => {
    const { fetch } = fakeFetch();
    const { app } = await testApp({ fetch, version: "0.6.2" });
    await app.request("/api/updates/check", post);
    const res = await app.request("/api/updates/apply", post);
    expect(res.status).toBe(409);
  });

  it("is refused when already up to date", async () => {
    const { fetch } = fakeFetch();
    const { watchtower } = await fakeWatchtower();
    const { app } = await testApp({ fetch, version: "0.7.0", watchtower });
    await app.request("/api/updates/check", post);
    expect((await app.request("/api/updates/apply", post)).status).toBe(409);
  });

  it("backs up, then asks Watchtower to update only ZETA's image", async () => {
    const { database, backups } = await fileBackups();
    // Watchtower replaces the container, so its answer never arrives here.
    const { fetch } = fakeFetch();
    const { watchtower, calls } = await fakeWatchtower(() => null);
    const { app } = await testApp({ database, backups, fetch, version: "0.6.2", watchtower });
    await app.request("/api/updates/check", post);
    const res = await app.request("/api/updates/apply", post);
    expect(res.status).toBe(202);
    expect(((await res.json()) as UpdateStatus).job).toMatchObject({ state: "backing-up", target: "0.7.0" });
    await waitFor(app, (s) => s.job.state === "updating");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ method: "POST", url: "/v1/update?image=ghcr.io%2Ferwstout%2Fzeta", auth: "Bearer s3cret" });
    expect(backups.list()).toHaveLength(1);
    // A second press while it runs starts nothing new.
    expect((await read(app.request("/api/updates/apply", post))).job.state).toBe("updating");
    expect(calls).toHaveLength(1);
  });

  it("starts one update when asked twice at once", async () => {
    const { fetch } = fakeFetch();
    const { watchtower, calls } = await fakeWatchtower(() => null);
    const { app } = await testApp({ fetch, version: "0.6.2", watchtower });
    await app.request("/api/updates/check", post);
    await Promise.all([app.request("/api/updates/apply", post), app.request("/api/updates/apply", post)]);
    await waitFor(app, (s) => s.job.state === "updating");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toHaveLength(1);
  });

  it("reports the same version in health and updates", async () => {
    const { app } = await testApp({ fetch: fakeFetch().fetch, version: "0.6.2" });
    expect(((await (await app.request("/api/health")).json()) as { version: string }).version).toBe("0.6.2");
  });

  it("fails clearly when Watchtower answers but ZETA keeps running", async () => {
    const { fetch } = fakeFetch();
    const { watchtower } = await fakeWatchtower();
    const { app } = await testApp({ fetch, version: "0.6.2", watchtower });
    await app.request("/api/updates/check", post);
    await app.request("/api/updates/apply", post);
    const s = await waitFor(app, (x) => x.job.state === "failed");
    expect(s.job.error).toMatch(/without restarting ZETA/);
  });

  it("says when Watchtower refuses the token, and falls back to GET for older builds", async () => {
    const { fetch } = fakeFetch();
    const { watchtower, calls } = await fakeWatchtower((req) => (req.method === "POST" ? 405 : 401));
    const { app } = await testApp({ fetch, version: "0.6.2", watchtower });
    await app.request("/api/updates/check", post);
    await app.request("/api/updates/apply", post);
    const s = await waitFor(app, (x) => x.job.state === "failed");
    expect(s.job.error).toMatch(/refused the token/);
    expect(calls.map((c) => c.method)).toEqual(["POST", "GET"]);
    // A failed update can be tried again.
    expect((await app.request("/api/updates/apply", post)).status).toBe(202);
  });

  it("says why Watchtower can't be reached", async () => {
    const { fetch } = fakeFetch();
    const { watchtower } = await fakeWatchtower();
    await new Promise((r) => servers.pop()?.close(r));
    const { app } = await testApp({ fetch, version: "0.6.2", watchtower });
    await app.request("/api/updates/check", post);
    await app.request("/api/updates/apply", post);
    const s = await waitFor(app, (x) => x.job.state === "failed");
    expect(s.job.error).toBe(`Couldn't reach Watchtower at ${watchtower.url}: the connection was refused`);
  });
});

describe("release notes", () => {
  it("keeps the words of semantic-release notes, not the links, hashes or pull command", () => {
    const body = [
      "## [0.5.1](https://github.com/erwstout/zeta/compare/v0.5.0...v0.5.1) (2026-12-20)",
      "",
      "### Bug Fixes",
      "",
      "* **security:** harden proxy trust ([#30](https://github.com/erwstout/zeta/issues/30)) ([34b6c1f](https://github.com/erwstout/zeta/commit/34b6c1fdcf2c6e9508c9a5de34d29f2bab1b74bd))",
      "",
      "Docker image (amd64 + arm64):",
      "",
      "```sh",
      "docker pull ghcr.io/erwstout/zeta:0.5.1",
      "```",
      "",
      "Digest: `sha256:6c81`",
    ].join("\r\n");
    expect(plainNotes(body)).toBe("Bug Fixes\n\n• security: harden proxy trust");
  });
});
