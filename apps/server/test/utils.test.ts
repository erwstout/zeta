import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chunks } from "../src/chunks.ts";
import { parseJson } from "../src/json.ts";
import { repeat } from "../src/schedule.ts";
import { TimedCache } from "../src/timedCache.ts";

it("splits a list into parts", () => {
  expect([...chunks([1, 2, 3, 4, 5], 2)]).toEqual([[1, 2], [3, 4], [5]]);
  expect([...chunks([], 2)]).toEqual([]);
});

it("reads JSON, and gives undefined for anything else", () => {
  expect(parseJson('{"a":1}')).toEqual({ a: 1 });
  expect(parseJson("null")).toBeNull();
  expect(parseJson("<html>")).toBeUndefined();
});

describe("a timed cache", () => {
  it("forgets an answer once it is too old", () => {
    let now = 0;
    const cache = new TimedCache<string>({ max: 5, maxAgeMs: 100, now: () => now });
    cache.set(1, "a");
    now = 99;
    expect(cache.get(1)).toBe("a");
    now = 100;
    expect(cache.get(1)).toBeUndefined();
  });

  it("drops the oldest answer when it is full, counting a renewed one as new", () => {
    const cache = new TimedCache<string>({ max: 2, maxAgeMs: 100, now: () => 0 });
    cache.set(1, "a");
    cache.set(2, "b");
    cache.set(1, "c");
    cache.set(3, "d");
    expect([cache.get(1), cache.get(2), cache.get(3)]).toEqual(["c", undefined, "d"]);
  });
});

describe("a repeated check", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("runs now, or first after a wait, and then on its schedule until stopped", () => {
    const now = vi.fn(async () => {});
    const later = vi.fn(async () => {});
    const stops = [repeat("Now", 1000, now), repeat("Later", 1000, later, 100)];
    expect([now.mock.calls.length, later.mock.calls.length]).toEqual([1, 0]);
    vi.advanceTimersByTime(100);
    expect([now.mock.calls.length, later.mock.calls.length]).toEqual([1, 1]);
    vi.advanceTimersByTime(900);
    expect([now.mock.calls.length, later.mock.calls.length]).toEqual([2, 2]);
    for (const stop of stops) stop();
    vi.advanceTimersByTime(5000);
    expect([now.mock.calls.length, later.mock.calls.length]).toEqual([2, 2]);
  });

  it("never runs when stopped before its first wait is over", () => {
    const check = vi.fn(async () => {});
    repeat("Later", 1000, check, 100)();
    vi.advanceTimersByTime(5000);
    expect(check).not.toHaveBeenCalled();
  });
});
