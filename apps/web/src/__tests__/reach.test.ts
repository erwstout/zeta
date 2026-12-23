import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, read, retryOnce } from "../lib/api.ts";
import { CHECK_AFTER_MS, reachingFetch, SIGN_OF_LIFE, UnreachableError } from "../lib/reach.ts";

/** Silence, like a phone that left the Wi-Fi: only giving up ends it. */
const silence = (init?: RequestInit) => new Promise<never>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));

const isCheck = (input: RequestInfo | URL) => String(input) === SIGN_OF_LIFE;

beforeEach(() => {
  vi.useFakeTimers();
  // Fake timers don't reach the real one.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("Timed out", "TimeoutError")), ms);
    return c.signal;
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("requests to ZETA", () => {
  it("give up with a message when nothing answers, with one check for all of them", async () => {
    const fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init));
    vi.stubGlobal("fetch", fetch);
    const key = read(api.steam.key.$put({ json: { apiKey: "a", steamId: "b" } })).catch((e: unknown) => e);
    const off = read(api.steam.enabled.$put({ json: { enabled: false } })).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 2);
    const err = await key;
    expect(err).toBeInstanceOf(UnreachableError);
    expect(await off).toBeInstanceOf(UnreachableError);
    expect(fetch.mock.calls.filter(([input]) => isCheck(input))).toHaveLength(1);
    // The wait was long enough: no silent second round.
    expect(retryOnce(0, err)).toBe(false);
  });

  it("keep waiting for a slow answer while ZETA is there", async () => {
    const fetch = vi.fn((input: RequestInfo | URL) =>
      isCheck(input) ? Promise.resolve(new Response("{}", { status: 503 })) : new Promise((r) => setTimeout(() => r(new Response("done")), 60_000)),
    );
    vi.stubGlobal("fetch", fetch);
    const slow = reachingFetch("/api/steam/key");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await (await slow).text()).toBe("done");
    // Answered: no more checks.
    const calls = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it("give up on an answer that stops halfway", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
        isCheck(input)
          ? silence(init)
          : Promise.resolve(new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener("abort", () => c.error(init.signal?.reason)) }))),
      ),
    );
    const failed = reachingFetch("/api/library").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 2);
    expect(await failed).toBeInstanceOf(UnreachableError);
  });

  it("say the same at once without a connection, and may be tried again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await reachingFetch("/api/library").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreachableError);
    expect(retryOnce(0, err)).toBe(true);
  });
});
