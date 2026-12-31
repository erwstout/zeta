import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PATH = "/api/hassio_ingress/token";

/** The base is read once, when the app loads: load it again under Home Assistant's path. */
async function loadUnder(content: string) {
  vi.resetModules();
  document.head.innerHTML = `<meta name="zeta-base" content="${content}" />`;
  return {
    base: await import("../lib/base.ts"),
    api: await import("../lib/api.ts"),
    reach: await import("../lib/reach.ts"),
    router: await import("../router.tsx"),
  };
}

afterEach(() => {
  document.head.innerHTML = "";
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("under Home Assistant's path", () => {
  let app: Awaited<ReturnType<typeof loadUnder>>;
  beforeEach(async () => {
    app = await loadUnder(`${PATH}/`);
  });

  it("asks for everything there", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string | URL | Request) => {
      asked.push(String(url));
      return Promise.resolve(Response.json([]));
    });
    await app.api.read(app.api.api.library.$get());
    expect(asked).toEqual([`${PATH}/api/library`]);
    expect(app.api.EXPORT_URL).toBe(`${PATH}/api/data/export`);
    expect(app.reach.SIGN_OF_LIFE).toBe(`${PATH}/favicon.svg`);
  });

  it("puts pictures there, and nothing else", async () => {
    const body = { notes: "/api/images/a.png", game: { coverUrl: "/api/images/a.png", heroUrl: null }, latest: { url: "https://github.com/erwstout/zeta" } };
    expect(await app.api.readRaw(Response.json(body))).toEqual({ ...body, game: { coverUrl: `${PATH}/api/images/a.png`, heroUrl: null } });
  });

  it("waits for Home Assistant to renew its login", async () => {
    const refused = await app.api.readRaw(Response.json({}, { status: 401 })).catch((err: unknown) => err);
    expect(refused).toMatchObject({ status: 401, message: "Home Assistant is reconnecting. Try again in a minute." });
    // React Query waits 1, 2, 4, 8, 16 and 30 seconds between these.
    expect([0, 5, 6, 7].map((count) => app.api.retryOnce(count, refused))).toEqual([true, true, true, false]);
    expect(app.api.retryOnce(1, new app.api.ApiError(500))).toBe(false);
  });

  it("keeps the app's own routes free of it", async () => {
    window.history.replaceState(null, "", `${PATH}/library/12?tab=x`);
    const router = app.router.createAppRouter();
    expect(router.latestLocation.pathname).toBe("/library/12");
    expect(router.buildLocation({ to: "/stats" }).publicHref).toBe(`${PATH}/stats`);
    expect(app.base.withoutBase(`${PATH}/library/12`)).toBe("/library/12");
    expect(app.base.withoutBase(PATH)).toBe("/");
    expect(app.base.withoutBase(`${PATH}2/library`)).toBe(`${PATH}2/library`);
    window.history.replaceState(null, "", "/");
  });
});

it("changes nothing at ZETA's own address", async () => {
  const { base, api } = await loadUnder("/");
  expect(base.BASE).toBe("");
  expect(base.withoutBase("/library")).toBe("/library");
  expect(api.retryOnce(0, new api.ApiError(401))).toBe(false);
  expect(await api.readRaw(Response.json({ coverUrl: "/api/images/a.png" }))).toEqual({ coverUrl: "/api/images/a.png" });
});
