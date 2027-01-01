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
    const refused = await app.api.readRaw(new Response("401: Unauthorized", { status: 401 })).catch((err: unknown) => err);
    expect(refused).toMatchObject({ status: 401, message: expect.stringContaining("Home Assistant is reconnecting") });
    // React Query waits 1, 2, 4, 8, 16 and 30 seconds between these.
    expect([0, 5, 6, 7].map((count) => app.api.retryOnce(count, refused))).toEqual([true, true, true, false]);
    expect(app.api.retryOnce(1, new app.api.ApiError(500))).toBe(false);
    expect(app.api.isLoggedOut(refused)).toBe(false);
  });

  it("knows ZETA's own login that ran out from Home Assistant's", async () => {
    const loggedOut = await app.api.readRaw(Response.json({ error: "Log in first" }, { status: 401 })).catch((err: unknown) => err);
    expect(loggedOut).toMatchObject({ status: 401, message: "Log in first" });
    expect(app.api.isLoggedOut(loggedOut)).toBe(true);
    expect(app.api.retryOnce(0, loggedOut)).toBe(false);
  });

  it("loads a part of the app only once Home Assistant lets us in", async () => {
    vi.useFakeTimers();
    const { loadPart } = await import("../lib/reconnect.ts");
    let status = 401;
    vi.stubGlobal("fetch", async () => new Response(null, { status }));
    const load = vi.fn(async () => "part");
    const part = loadPart(load);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).not.toHaveBeenCalled();
    status = 200;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await part).toBe("part");
    // It never comes: say so, and still don't ask for the script.
    status = 401;
    const given = expect(loadPart(load)).rejects.toThrow("open ZETA from Home Assistant again");
    await vi.advanceTimersByTimeAsync(95_000);
    await given;
    expect(load).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("doesn't wait for an answer that never comes", async () => {
    vi.useFakeTimers();
    const { loadPart } = await import("../lib/reconnect.ts");
    vi.stubGlobal(
      "fetch",
      (_url: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason))),
    );
    const part = loadPart(async () => "part");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await part).toBe("part");
    vi.useRealTimers();
  });

  it("retries pictures once Home Assistant lets us in again, and a missing one only once", async () => {
    vi.useFakeTimers();
    const retryPictures = vi.fn();
    vi.doMock("@zeta/ui", async (original) => ({ ...(await original<typeof import("@zeta/ui")>()), retryPictures }));
    vi.resetModules();
    const { retryRefusedPictures } = await import("../lib/reconnect.ts");
    vi.doUnmock("@zeta/ui");
    let status = 401;
    vi.stubGlobal("fetch", async () => new Response(null, { status }));
    retryRefusedPictures();
    const img = document.body.appendChild(document.createElement("img"));
    img.src = "/a.png";
    const fail = async () => {
      img.dispatchEvent(new Event("error"));
      await vi.advanceTimersByTimeAsync(4_000);
    };
    await fail();
    expect(retryPictures).not.toHaveBeenCalled();
    status = 200;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(retryPictures).toHaveBeenCalledTimes(1);
    // Let in all along: the picture itself is the problem.
    await fail();
    expect(retryPictures).toHaveBeenCalledTimes(1);
    img.src = "/b.png";
    await fail();
    await fail();
    expect(retryPictures).toHaveBeenCalledTimes(2);
    img.remove();
    vi.useRealTimers();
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
