import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, read, retryOnce, uploadArt } from "../lib/api.ts";
import { CHECK_AFTER_MS, CHECK_BUSY_MS, GIVE_UP_AFTER_MS, MAX_AT_ONCE, reachingFetch, SIGN_OF_LIFE, UnreachableError } from "../lib/reach.ts";

/** Silence, like a phone that left the Wi-Fi: only giving up ends it. */
const silence = (init?: RequestInit) => new Promise<never>((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));

const isCheck = (input: RequestInfo | URL) => String(input) === SIGN_OF_LIFE;

beforeEach(() => {
  vi.useFakeTimers();
  // Missing on iPhones before iOS 17.4: nothing here may need it.
  vi.spyOn(AbortSignal, "any").mockImplementation(() => {
    throw new TypeError("AbortSignal.any is not a function");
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
    // Only the answer may be missing.
    expect((err as Error).message).toMatch(/may have gone through/);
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

  it("run a few at a time, so the check gets a connection, and those in line fail along unsent", async () => {
    const fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init));
    vi.stubGlobal("fetch", fetch);
    const all = Array.from({ length: MAX_AT_ONCE + 2 }, () => reachingFetch("/api/sessions", { method: "POST" }).catch((e: Error) => e.message));
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 2);
    const messages = await Promise.all(all);
    expect(messages.filter((m) => /may have gone through/.test(String(m)))).toHaveLength(MAX_AT_ONCE);
    expect(messages.slice(MAX_AT_ONCE).every((m) => /then try again/.test(String(m)))).toBe(true);
    expect(fetch.mock.calls.filter(([input]) => !isCheck(input))).toHaveLength(MAX_AT_ONCE);
    // Every place is free again.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => new Response("ok")),
    );
    const after = await Promise.all(Array.from({ length: MAX_AT_ONCE + 2 }, () => reachingFetch("/api/library")));
    expect(after.every((r) => r.ok)).toBe(true);
  });

  it("can be cancelled while sent or in line, with their own error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init)),
    );
    const cancel = new AbortController();
    const all = Array.from({ length: MAX_AT_ONCE + 1 }, () => reachingFetch("/api/lookups/search", { signal: cancel.signal }).catch((e: unknown) => e));
    await vi.advanceTimersByTimeAsync(1000);
    cancel.abort();
    for (const err of await Promise.all(all)) expect(err).toMatchObject({ name: "AbortError" });
  });

  it("give the check longer while pictures load", async () => {
    const img = document.body.appendChild(document.createElement("img"));
    Object.defineProperty(img, "complete", { value: false });
    vi.stubGlobal(
      "fetch",
      vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init)),
    );
    const done = vi.fn();
    void reachingFetch("/api/library").catch(done);
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 2);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(CHECK_BUSY_MS);
    expect(done).toHaveBeenCalled();
    img.remove();
  });

  it("don't count lazy pictures far off the screen as loading", async () => {
    const img = document.body.appendChild(document.createElement("img"));
    Object.defineProperties(img, { complete: { value: false }, loading: { value: "lazy" } });
    vi.spyOn(img, "getBoundingClientRect").mockReturnValue({ top: 9000, bottom: 9100 } as DOMRect);
    vi.stubGlobal(
      "fetch",
      vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init)),
    );
    const done = vi.fn();
    void reachingFetch("/api/library").catch(done);
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 2);
    expect(done).toHaveBeenCalled();
    img.remove();
  });

  it("don't wait forever for a lost answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => (isCheck(input) ? Promise.resolve(new Response("ok")) : silence(init))),
    );
    const failed = reachingFetch("/api/library").catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(GIVE_UP_AFTER_MS + CHECK_AFTER_MS);
    expect(await failed).toBeInstanceOf(UnreachableError);
  });

  it("say the same at once without a connection, and may be tried again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const err = await reachingFetch("/api/library").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UnreachableError);
    expect(retryOnce(0, err)).toBe(true);
  });

  /** The next upload, driven by the test. */
  function fakeUpload() {
    const xhr = { upload: {} as { onprogress?: (e: object) => void }, open: vi.fn(), send: vi.fn(), abort: () => xhr.onabort?.() } as {
      upload: { onprogress?: (e: object) => void };
      status?: number;
      responseText?: string;
      onload?: () => void;
      onerror?: () => void;
      onabort?: () => void;
      open: () => void;
      send: () => void;
      abort: () => void;
    };
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        constructor() {
          // biome-ignore lint/correctness/noConstructorReturn: the test drives this one object
          return xhr;
        }
      },
    );
    return xhr;
  }
  const cover = new File(["x"], "cover.png", { type: "image/png" });

  const progress = (xhr: ReturnType<typeof fakeUpload>, loaded: number) => xhr.upload.onprogress?.({ lengthComputable: true, loaded, total: 100 });
  const finish = (xhr: ReturnType<typeof fakeUpload>) => {
    Object.assign(xhr, { status: 200, responseText: '{"id":1}' });
    xhr.onload?.();
  };
  /** Nothing gets through but the upload itself. */
  const stubSilence = () => {
    const fetch = vi.fn((_: RequestInfo | URL, init?: RequestInit) => silence(init));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("don't check while an upload keeps moving", async () => {
    const fetch = stubSilence();
    const xhr = fakeUpload();
    const done = uploadArt(1, "cover", cover);
    for (let i = 1; i <= 100; i++) {
      await vi.advanceTimersByTimeAsync(5_000);
      progress(xhr, i);
    }
    finish(xhr);
    expect(await done).toEqual({ id: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("let a slow upload and those next to it go on, even when the check can't get through", async () => {
    const fetch = stubSilence();
    const xhr = fakeUpload();
    const done = uploadArt(1, "cover", cover);
    const failed = vi.fn();
    const all = Array.from({ length: MAX_AT_ONCE }, () => reachingFetch("/api/library").catch(failed));
    // Slower than the check starts, so one runs between any two steps.
    for (let i = 1; i <= 10; i++) {
      await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS + 2_000);
      progress(xhr, i * 10);
    }
    expect(fetch.mock.calls.some(([input]) => isCheck(input))).toBe(true);
    expect(failed).not.toHaveBeenCalled();
    finish(xhr);
    expect(await done).toEqual({ id: 1 });
    // The upload is done, and nothing else shows a sign of life.
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 5);
    await Promise.all(all);
    expect(failed).toHaveBeenCalledTimes(MAX_AT_ONCE);
  });

  it("give up on an upload that stopped moving. It can be sent again, so there's nothing to look for first", async () => {
    stubSilence();
    const xhr = fakeUpload();
    const stuck = uploadArt(1, "cover", cover).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    progress(xhr, 50);
    await vi.advanceTimersByTimeAsync(CHECK_AFTER_MS * 3);
    const err = await stuck;
    expect(err).toBeInstanceOf(UnreachableError);
    expect((err as Error).message).not.toMatch(/may have gone through/);
  });

  it("tell no connection from a file that can't be read", async () => {
    const xhr = fakeUpload();
    const offline = uploadArt(1, "cover", cover).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    xhr.onerror?.();
    expect(await offline).toBeInstanceOf(UnreachableError);

    const deleted = new File(["x"], "gone.png", { type: "image/png" });
    vi.spyOn(deleted, "arrayBuffer").mockRejectedValue(new DOMException("Gone", "NotFoundError"));
    const unreadable = uploadArt(1, "cover", deleted).catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(0);
    xhr.onerror?.();
    expect(await unreadable).toBe("Couldn't read that picture. Pick it again.");
  });

  it("say an upload was cancelled, whether it was sent, in line or not started", async () => {
    stubSilence();
    const xhr = fakeUpload();
    const start = () => {
      const cancel = new AbortController();
      return { cancel, message: uploadArt(1, "cover", cover, { signal: cancel.signal }).catch((e: Error) => e.message) };
    };
    const sent = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(xhr.send).toHaveBeenCalledTimes(1);
    sent.cancel.abort();
    expect(await sent.message).toBe("Upload cancelled");

    const stop = new AbortController();
    const others = Array.from({ length: MAX_AT_ONCE }, () => reachingFetch("/api/library", { signal: stop.signal }).catch(() => {}));
    const inLine = start();
    await vi.advanceTimersByTimeAsync(0);
    inLine.cancel.abort();
    expect(await inLine.message).toBe("Upload cancelled");
    expect(xhr.send).toHaveBeenCalledTimes(1);
    stop.abort();
    await Promise.all(others);

    const before = new AbortController();
    before.abort();
    await expect(uploadArt(1, "cover", cover, { signal: before.signal })).rejects.toThrow("Upload cancelled");
  });
});
