import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LibraryEntry } from "@zeta/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { pickPool, pickRandom } from "../lib/randomPick.ts";
import { createAppRouter, createQueryClient } from "../router.tsx";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";

const hours = (h: number) => ({ rushed: null, normal: h * 60, complete: null });
const entry = (id: number, title: string, status: LibraryEntry["status"], h?: number) =>
  makeEntry({ id, status, game: { title, timeToBeat: h ? hours(h) : null } });

const library = [
  entry(1, "Tunic", "backlog", 12),
  entry(2, "Celeste", "backlog", 8),
  entry(3, "Hades", "paused", 22),
  entry(4, "Doom", "completed"),
  entry(5, "Silksong", "wishlist"),
  entry(6, "Elden Ring", "playing", 60),
  entry(7, "Anthem", "dropped"),
];

describe("pickPool", () => {
  it("draws from what I own and could play, and leaves out wishlist, playing and dropped", () => {
    const all = pickPool(library, { source: "all", length: "any" });
    expect(all.pool.map((e) => e.id)).toEqual([1, 2, 3, 4]);
    expect(all.sources).toEqual([
      { value: "backlog", count: 2 }, { value: "paused", count: 1 }, { value: "finished", count: 1 }, { value: "all", count: 4 },
    ]);
  });

  it("filters by time to beat, only offering lengths with games", () => {
    const short = pickPool(library, { source: "backlog", length: "short" });
    expect(short.pool.map((e) => e.id)).toEqual([2]);
    expect(short.lengths.map((l) => l.value)).toEqual(["any", "short", "medium"]);
  });

  it("falls back when a choice has no games left", () => {
    const none = pickPool([library[2]!], { source: "backlog", length: "long" });
    expect(none).toMatchObject({ source: "paused", length: "any" });
    expect(none.pool).toHaveLength(1);
    expect(pickPool([], { source: "all", length: "any" }).pool).toEqual([]);
  });
});

describe("pickRandom", () => {
  const pool = library.slice(0, 4);

  it("gives every game a turn before any comes up again, never twice in a row", () => {
    let seen: number[] = [];
    const order: number[] = [];
    for (let i = 0; i < 40; i++) {
      const next = pickRandom(pool, seen)!;
      seen = next.seen;
      order.push(next.entry.id);
    }
    expect(new Set(order.slice(0, 4)).size).toBe(4);
    for (let i = 1; i < order.length; i++) expect(order[i]).not.toBe(order[i - 1]);
  });

  it("reaches both ends of the list, and copes with one game and none", () => {
    expect(pickRandom(pool, [], () => 0)?.entry.id).toBe(1);
    expect(pickRandom(pool, [], () => 0.999)?.entry.id).toBe(4);
    expect(pickRandom(pool.slice(0, 1), [1])?.entry.id).toBe(1);
    expect(pickRandom([], [])).toBeNull();
  });
});

describe("random pick on Discover", () => {
  // Reduced motion: the reel lands at once.
  beforeEach(() => vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduced-motion"), addEventListener() {}, removeEventListener() {} })));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderDiscover() {
    const queryClient = createQueryClient({ retry: false });
    const router = createAppRouter({ queryClient, history: createMemoryHistory({ initialEntries: ["/discover"] }) });
    render(<App router={router} queryClient={queryClient} />);
    return router;
  }
  const section = () => screen.findByRole("region", { name: "Random pick" });
  const first = () => vi.spyOn(Math, "random").mockReturnValue(0);

  it("spins the backlog, then starts the pick", async () => {
    first();
    const api = fakeApi({ entries: library });
    renderDiscover();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Spin 2 games" }));
    expect(await within(s).findByRole("heading", { name: "Tunic" })).toBeInTheDocument();
    expect(within(s).getByRole("status")).toHaveTextContent("Picked Tunic");
    await userEvent.click(within(s).getByRole("button", { name: "Play it" }));
    expect(await screen.findByText("Now playing Tunic")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library/1", body: { status: "playing" } });
    // It stays on show, now with a way to its page.
    expect(await within(s).findByRole("button", { name: "Open game" })).toBeInTheDocument();
  });

  it("queues the pick", async () => {
    first();
    const api = fakeApi({ entries: library });
    renderDiscover();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Spin 2 games" }));
    await userEvent.click(await within(s).findByRole("button", { name: "Up next" }));
    expect(await screen.findByText("Added Tunic to Up next")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/up-next", body: { entryId: 1 } });
    expect(await within(s).findByText("Number 1 in Up next")).toBeInTheDocument();
  });

  it("filters, and never starts a finished game over", async () => {
    fakeApi({ entries: library });
    renderDiscover();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: /^Under 10h/ }));
    expect(within(s).getByRole("button", { name: "Spin 1 game" })).toBeInTheDocument();
    await userEvent.click(within(s).getByRole("button", { name: /^Finished/ }));
    await userEvent.click(within(s).getByRole("button", { name: "Spin 1 game" }));
    expect(await within(s).findByRole("heading", { name: "Doom" })).toBeInTheDocument();
    expect(within(s).getByRole("button", { name: "Open game" })).toBeInTheDocument();
    expect(within(s).queryByRole("button", { name: "Play it" })).not.toBeInTheDocument();
  });

  it("still shows the pick after a visit to its page", async () => {
    first();
    fakeApi({ entries: library });
    const router = renderDiscover();
    const s = await section();
    await userEvent.click(within(s).getByRole("button", { name: "Spin 2 games" }));
    await userEvent.click(await within(s).findByRole("button", { name: "Tunic" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/library/1"));
    await router.navigate({ to: "/discover" });
    expect(await within(await section()).findByRole("heading", { name: "Tunic" })).toBeInTheDocument();
  });

  it("leaves out games hidden from Discover, and goes away with nothing to pick", async () => {
    fakeApi({ entries: library, hidden: [{ key: "entry:1", title: "Tunic", reason: null, genre: null, hiddenAt: "2026-12-19T09:00:00.000Z" }] });
    renderDiscover();
    expect(await within(await section()).findByRole("button", { name: "Spin 1 game" })).toBeInTheDocument();
    vi.unstubAllGlobals();

    fakeApi({ entries: [library[4]!] });
    document.body.innerHTML = "";
    renderDiscover();
    expect(await screen.findByText("Nothing to discover yet")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Random pick" })).not.toBeInTheDocument();
  });
});
