import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PlaySession, PlaytimeStats } from "@zeta/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backlogStats, periodStats, statYears, validateStatsSearch } from "../lib/stats.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderAt } from "../test/renderAt.tsx";

// Only the date is faked: timers stay real for user-event and queries.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 22, 12) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const hades = makeEntry({
  id: 1,
  status: "completed",
  finishedOn: "2026-05-01",
  platforms: ["Switch", "PC"],
  minutesPlayed: 700,
  earlier: { minutes: 100, until: "2025-01-01" },
  game: { title: "Hades", genres: ["Action"] },
});
const tunic = makeEntry({
  id: 2,
  status: "completed",
  finishedOn: "2026-06-01",
  finishCounts: false,
  platforms: ["PC"],
  game: { title: "Tunic", genres: ["Action", "Puzzle"] },
});
const inside = makeEntry({ id: 3, status: "backlog", minutesPlayed: 60, customTtbMinutes: 240, game: { title: "Inside" } });
const braid = makeEntry({ id: 4, status: "backlog", createdAt: "2025-06-01T12:00:00.000Z", game: { title: "Braid" } });
const wish = makeEntry({ id: 5, status: "wishlist", game: { title: "Silksong" } });
const entries = [hades, tunic, inside, braid, wish];

const playtime: PlaytimeStats = {
  months: [
    { entryId: 1, month: "2025-12", minutes: 200, sessions: 2, untimed: 0 },
    { entryId: 1, month: "2026-03", minutes: 400, sessions: 4, untimed: 0 },
    { entryId: 2, month: "2026-04", minutes: 100, sessions: 2, untimed: 1 },
    // Deleted from the library a moment ago.
    { entryId: 99, month: "2026-04", minutes: 999, sessions: 1, untimed: 0 },
  ],
  days: [
    { year: 2025, days: 2 },
    { year: 2026, days: 5 },
  ],
};

describe("periodStats", () => {
  it("counts one year's sessions, without earlier playtime", () => {
    const s = periodStats(entries, playtime, 2026);
    expect(s).toMatchObject({ minutes: 500, sessions: 6, untimed: 1, days: 5, gamesPlayed: 2, earlierMinutes: 0, barsBy: "month" });
    expect(s.bars.map((b) => b.value)).toEqual([0, 0, 400, 100, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(s.games.map((g) => [g.entry.id, g.minutes])).toEqual([
      [1, 400],
      [2, 100],
    ]);
  });

  it("counts a game in full for each platform and genre", () => {
    const s = periodStats(entries, playtime, 2026);
    expect(s.platforms).toEqual([
      { name: "PC", minutes: 500, games: 2 },
      { name: "Switch", minutes: 400, games: 1 },
    ]);
    expect(s.genres).toEqual([
      { name: "Action", minutes: 500, games: 2 },
      { name: "Puzzle", minutes: 100, games: 1 },
    ]);
  });

  it("adds earlier playtime to all time, but not to its bars", () => {
    const s = periodStats(entries, playtime, "all");
    expect(s).toMatchObject({ minutes: 800, earlierMinutes: 100, sessions: 8, days: 7, barsBy: "year" });
    expect(s.bars.map((b) => [b.label, b.value])).toEqual([
      ["2025", 200],
      ["2026", 500],
    ]);
  });

  it("counts Steam's hours in all time only, and never on top of my own", () => {
    const steam = (minutes: number) => ({ appId: minutes, minutes, counted: true });
    const mixed = [
      { ...hades, steam: steam(750) }, // 600 logged + 100 earlier: Steam has 50 more
      { ...tunic, steam: steam(80) }, // 100 logged: mine is more
      makeEntry({ id: 6, steam: steam(30) }),
      makeEntry({ id: 7, steam: { ...steam(40), counted: false } }),
    ];
    expect(periodStats(mixed, playtime, "all")).toMatchObject({ minutes: 880, earlierMinutes: 100, steamMinutes: 80, gamesPlayed: 3 });
    expect(periodStats(mixed, playtime, 2026)).toMatchObject({ minutes: 500, steamMinutes: 0 });
  });

  it("shows months for all time when it is all in one year", () => {
    const s = periodStats(entries, { ...playtime, months: playtime.months.slice(1) }, "all");
    expect(s.barsBy).toBe("month");
    expect(s.bars).toHaveLength(12);
  });

  it("leaves uncounted finishes out of the year, not out of all time", () => {
    expect(periodStats(entries, playtime, 2026).finished.map((e) => e.id)).toEqual([1]);
    expect(periodStats(entries, playtime, "all").finished.map((e) => e.id)).toEqual([2, 1]);
  });
});

it("lists years with sessions or finishes, and always this one", () => {
  expect(statYears(entries, playtime, 2027)).toEqual([2027, 2026, 2025]);
  expect(statYears([], { months: [], days: [] }, 2026)).toEqual([2026]);
  // Its only finish is left out: the year stays, as the way back to it.
  expect(statYears([tunic], { months: [], days: [] }, 2027)).toEqual([2027, 2026]);
});

it("gives mistyped years no chip, bar or link, but counts them in all time", () => {
  const typo = makeEntry({ id: 6, status: "completed", finishedOn: "2206-01-01" });
  const odd = {
    months: [...playtime.months, { entryId: 1, month: "0202-05", minutes: 10, sessions: 1, untimed: 0 }],
    days: [{ year: 202, days: 1 }, ...playtime.days],
  };
  const years = statYears([...entries, typo], odd, 2026);
  expect(years).toEqual([2026, 2025]);
  for (const year of years) expect(validateStatsSearch({ year })).toEqual({ year });
  expect(validateStatsSearch({ year: 2206 }).year).toBeUndefined();
  const s = periodStats(entries, odd, "all");
  expect(s.bars).toHaveLength(2);
  expect(s.minutes).toBe(810);
});

it("takes time already played off the backlog's time to beat", () => {
  expect(backlogStats(entries)).toEqual({ count: 2, timed: 1, minutesLeft: 180 });
});

it("drops a year it can't use from the URL", () => {
  expect(validateStatsSearch({ year: "all" })).toEqual({ year: "all" });
  expect(validateStatsSearch({ year: 2025 })).toEqual({ year: 2025 });
  expect(validateStatsSearch({ year: "soon" }).year).toBeUndefined();
});

const session = (over: Partial<PlaySession>): PlaySession => ({
  id: 1,
  entryId: 1,
  playedOn: "2026-03-05",
  minutes: 90,
  note: null,
  finished: false,
  fromSteam: false,
  game: { title: "Hades", coverUrl: null },
  ...over,
});

describe("stats page", () => {
  it("shows this year, then another period from the chips", async () => {
    fakeApi({ entries, sessions: [session({}), session({ id: 2, playedOn: "2025-02-01", minutes: 30 })] });
    const router = renderAt("/stats");
    const hero = await screen.findByRole("region", { name: "Played in 2026" });
    expect(within(hero).getByText("1h 30m")).toBeInTheDocument();
    expect(within(hero).getByText("1 session · 1 day · 1 game")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "March 2026: 1h 30m" })).toHaveAttribute("aria-pressed", "true");
    const finished = screen.getByRole("region", { name: "Finished in 2026 · 1" });
    expect(within(finished).getByRole("button", { name: /Hades/ })).toBeInTheDocument();
    expect(within(finished).queryByRole("button", { name: /Tunic/ })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "All time" }));
    const all = await screen.findByRole("region", { name: "Played, all time" });
    expect(within(all).getByText("3h 40m")).toBeInTheDocument();
    expect(screen.getByText("Includes 1h 40m from before ZETA.")).toBeInTheDocument();
    expect(router.state.location.search).toEqual({ year: "all" });
  });

  it("counts sessions that have no time", async () => {
    fakeApi({ entries, sessions: [session({ minutes: null }), session({ id: 2, minutes: null })] });
    renderAt("/stats");
    const hero = await screen.findByRole("region", { name: "Played in 2026" });
    expect(within(hero).getByText("2 sessions")).toBeInTheDocument();
    expect(screen.getByText("2 sessions have no time logged.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Playtime by month" })).not.toBeInTheDocument();
  });

  it("switches the breakdown between games, platforms and genres", async () => {
    fakeApi({ entries, sessions: [session({})] });
    renderAt("/stats");
    const where = await screen.findByRole("region", { name: "Where the time went" });
    expect(within(where).getByRole("button", { name: /Hades/ })).toBeInTheDocument();
    await userEvent.click(within(where).getByRole("button", { name: "Platforms" }));
    expect(within(where).getByText("Switch")).toBeInTheDocument();
    expect(within(where).getByText(/more than one platform counts in each/)).toBeInTheDocument();
  });

  it("asks for a first session when there is nothing to show", async () => {
    fakeApi({ entries: [braid] });
    renderAt("/stats");
    expect(await screen.findByText("No stats yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Log a session" }));
    expect(await screen.findByRole("dialog", { name: "Log session" })).toBeInTheDocument();
  });

  it("shows every finished game of the year in place", async () => {
    const many = Array.from({ length: 30 }, (_, i) => makeEntry({ id: 200 + i, status: "completed", finishedOn: "2026-02-01" }));
    fakeApi({ entries: many });
    renderAt("/stats");
    const shelf = await screen.findByRole("region", { name: "Finished in 2026 · 30" });
    expect(within(shelf).getAllByRole("listitem")).toHaveLength(24);
    await userEvent.click(within(shelf).getByRole("button", { name: "Show all 30" }));
    expect(within(shelf).getAllByRole("listitem")).toHaveLength(30);
  });

  it("leaves many games out of the year at once, and brings them back", async () => {
    const api = fakeApi({ entries: structuredClone(entries) });
    renderAt("/stats");
    await userEvent.click(await screen.findByRole("button", { name: "Manage" }));
    let sheet = await screen.findByRole("dialog", { name: "Exclude from 2026" });
    // Every game finished this year, the ones left out already ticked.
    expect(within(sheet).getAllByRole("checkbox")).toHaveLength(2);
    expect(within(sheet).getByRole("checkbox", { name: /Tunic/ })).toBeChecked();
    expect(within(sheet).getByRole("checkbox", { name: /Hades/ })).not.toBeChecked();
    expect(within(sheet).getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(within(sheet).getByRole("button", { name: "Select all" }));
    expect(within(sheet).getByText("2 excluded, 0 count")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    // Only what changed is sent.
    expect(api.requests).toContainEqual(expect.objectContaining({ method: "PATCH", path: "/api/library/finishes", body: { include: [], exclude: [1] } }));
    expect(await screen.findByText("No finished games in 2026.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // With none left the button stays, to undo it.
    await userEvent.click(screen.getByRole("button", { name: "Manage" }));
    sheet = await screen.findByRole("dialog", { name: "Exclude from 2026" });
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /Hades/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("region", { name: "Finished in 2026 · 1" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "All time" }));
    expect(await screen.findByRole("region", { name: "Finished · 2" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage" })).not.toBeInTheDocument();
  });

  it("takes no ticks while saving, and keeps them when it fails", async () => {
    fakeApi({ entries: structuredClone(entries) });
    const real = globalThis.fetch;
    let fail = () => {};
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/finishes")
        ? new Promise<Response>((resolve) => {
            fail = () => resolve(Response.json({ error: "Disk full" }, { status: 500 }));
          })
        : real(input, init),
    );
    renderAt("/stats");
    await userEvent.click(await screen.findByRole("button", { name: "Manage" }));
    const sheet = await screen.findByRole("dialog", { name: "Exclude from 2026" });
    await userEvent.click(within(sheet).getByRole("checkbox", { name: /Hades/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    expect(await within(sheet).findByRole("button", { name: "Saving…" })).toBeDisabled();
    for (const box of within(sheet).getAllByRole("checkbox")) expect(box).toBeDisabled();
    expect(within(sheet).getByRole("button", { name: "Clear all" })).toBeDisabled();
    fail();
    expect(await within(sheet).findByText("Disk full")).toBeInTheDocument();
    expect(within(sheet).getByRole("checkbox", { name: /Hades/ })).toBeChecked();
    expect(within(sheet).getByRole("checkbox", { name: /Hades/ })).toBeEnabled();
  });

  it("says so when a year is empty", async () => {
    fakeApi({ entries, sessions: [session({})] });
    renderAt("/stats?year=2019");
    expect(await screen.findByText("Nothing logged in 2019")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2019" })).toHaveAttribute("aria-pressed", "true");
  });

  it("sends a year with only Steam hours to all time", async () => {
    fakeApi({
      entries: [
        makeEntry({
          id: 6,
          status: "playing",
          minutesPlayed: 600,
          minutesLogged: 0,
          steam: { appId: 1, minutes: 600, counted: true },
          game: { title: "Celeste" },
        }),
      ],
    });
    renderAt("/stats");
    expect(await screen.findByText("Nothing logged in 2026")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "See all time" }));
    expect(await screen.findByText("Played, all time")).toBeInTheDocument();
    expect(screen.getByText("Includes 10h only Steam counted.")).toBeInTheDocument();
  });
});
