import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DiscoverState, RelatedGame } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys } from "../lib/api.ts";
import { fakeApi, makeDetails, makeEntry } from "../test/fakeApi.ts";
import { renderApp, renderAt } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const lookups = { configured: true, enabled: true, available: true };
const celeste = makeDetails(26226, {
  title: "Celeste",
  releasedOn: "2018-01-25",
  releaseYear: 2018,
  studios: ["Maddy Makes Games"],
  gameModes: ["Single player"],
  genres: ["Platform"],
  platforms: ["PC", "Switch"],
  summary: "Help Madeline climb.",
  timeToBeat: { rushed: 480, normal: 720, complete: 2280 },
  ratings: { critics: { score: 91, count: 40 }, players: { score: 88, count: 900 } },
});
const towerfall: RelatedGame = {
  igdbId: 77,
  title: "TowerFall",
  relation: "similar",
  releaseYear: 2013,
  comingSoon: false,
  genres: [],
  summary: null,
  coverUrl: null,
};

describe("a game that isn't in the library", () => {
  it("has a full page, from a link too", async () => {
    fakeApi({
      lookups,
      igdbGames: [celeste],
      related: [towerfall],
      screenshots: [{ url: "/api/lookups/screenshot/a", fullUrl: "/api/lookups/screenshot-full/a" }],
      addons: [{ igdbId: 5, title: "Farewell", kind: "dlc", releaseYear: 2019, coverUrl: null, inLibrary: null }],
    });
    renderAt("/games/26226");
    expect(await screen.findByRole("heading", { level: 1, name: "Celeste" })).toBeInTheDocument();
    expect(screen.getByText("Not in your library")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Ratings" })).getByText("40 reviews")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Time to beat" })).getByText("12h")).toBeInTheDocument();
    const about = within(screen.getByRole("region", { name: "About" }));
    for (const text of ["Help Madeline climb.", "Maddy Makes Games", "PC, Switch"]) expect(about.getByText(text)).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Screenshots" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Related games" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Expansions and DLC" })).toBeInTheDocument();
    // Only for my own games, and for Discover's picks.
    for (const name of ["Log session", "Hide"]) expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  });

  it("leads on to the next game, and back", async () => {
    fakeApi({ lookups, igdbGames: [celeste, makeDetails(77, { title: "TowerFall", summary: "Archers." })], related: [towerfall] });
    const router = renderAt("/games/26226");
    const row = within(await screen.findByRole("region", { name: "Related games" }));
    await userEvent.click(within(row.getByRole("article", { name: "TowerFall" })).getAllByRole("button")[0]!);
    expect(await screen.findByText("Archers.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/games/77");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByText("Help Madeline climb.")).toBeInTheDocument();
  });

  it("turns into the library page once added, which takes its place", async () => {
    const api = fakeApi({ lookups, igdbGames: [celeste] });
    const { router } = renderApp("/discover");
    await router.navigate({ to: "/games/$igdbId", params: { igdbId: "26226" } });
    await userEvent.click(await screen.findByRole("button", { name: "Wishlist" }));
    expect(await screen.findByRole("button", { name: "Log session" })).toBeInTheDocument();
    expect(screen.getByText("Added Celeste to your wishlist")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open" })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/library/${api.entries[0]!.id}`);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/discover"));
  });

  it("opens my own page for a game I have", async () => {
    const api = fakeApi({ lookups, entries: [makeEntry({ id: 3, game: { title: "Celeste", source: "igdb", sourceId: "26226" } })], igdbGames: [celeste] });
    const router = renderAt("/games/26226");
    await waitFor(() => expect(router.state.location.pathname).toBe("/library/3"));
    expect(await screen.findByRole("button", { name: "Log session" })).toBeInTheDocument();
    expect(api.entries).toHaveLength(1);
  });

  it("offers only the wishlist for a game that isn't out", async () => {
    fakeApi({ lookups, igdbGames: [{ ...celeste, comingSoon: true }] });
    renderAt("/games/26226");
    expect(await screen.findByText("Not out yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to wishlist" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to backlog" })).not.toBeInTheDocument();
  });

  it("shows and asks nothing while lookups are off, even what was loaded before", async () => {
    const api = fakeApi({ lookups: { configured: true, enabled: false, available: false }, igdbGames: [celeste] });
    const { queryClient } = renderApp("/games/26226");
    queryClient.setQueryData(keys.game(26226), celeste);
    expect(await screen.findByText("Game lookups are off")).toBeInTheDocument();
    expect(screen.queryByText("Celeste")).not.toBeInTheDocument();
    expect(document.title).toBe("Game lookups are off · ZETA");
    expect(api.requests.some((r) => r.path.startsWith("/api/lookups/"))).toBe(false);
  });

  /** Holds requests that match until `release`, or answers them with `answer`. */
  const intercept = (match: (method: string, path: string) => boolean, answer?: () => Response) => {
    const real = globalThis.fetch;
    const waiting: (() => void)[] = [];
    const seen = { count: 0, release: () => waiting.splice(0).forEach((go) => void go()) };
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(input instanceof Request ? input.url : input, "http://zeta.test").pathname;
      if (!match(init?.method ?? "GET", path)) return real(input, init);
      seen.count++;
      if (answer) {
        await new Promise((r) => setTimeout(r, 10));
        return answer();
      }
      await new Promise<void>((r) => waiting.push(r));
      return real(input, init);
    });
    return seen;
  };

  it("doesn't guess, or keep asking, when the library can't be loaded", async () => {
    fakeApi({ lookups, igdbGames: [celeste], related: [towerfall] });
    const library = intercept(
      (_, path) => path === "/api/library",
      () => Response.json({ error: "Database is stuck" }, { status: 500 }),
    );
    renderAt("/games/26226");
    expect(await screen.findByText("Couldn't load your library")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(library.count).toBe(1);
    expect(screen.queryByRole("button", { name: "Add to backlog" })).not.toBeInTheDocument();
  });

  const discover: DiscoverState = {
    rows: [
      {
        id: "loved",
        title: "Because you loved…",
        picks: [
          {
            key: "igdb:26226",
            igdbId: 26226,
            entryId: null,
            title: "Celeste",
            releaseYear: 2018,
            coverUrl: null,
            heroUrl: null,
            genres: [],
            summary: null,
            why: "Loved by players",
            comingSoon: false,
          },
        ],
      },
    ],
    refreshedAt: null,
    refreshing: false,
    error: null,
    lookups: true,
    rated: 7,
    ratedNeeded: 5,
  };
  const openFromDiscover = async () => {
    const router = renderAt("/library");
    await router.navigate({ to: "/discover" });
    const row = within(await screen.findByRole("region", { name: "Because you loved…" }));
    await userEvent.click(row.getByRole("button", { name: /^Celeste/ }));
    await screen.findByText("Help Madeline climb.");
    return router;
  };

  it("goes back once when I leave while a hide is saving", async () => {
    fakeApi({ lookups, igdbGames: [celeste], discover });
    const router = await openFromDiscover();
    const saving = intercept((method, path) => method === "POST" && path === "/api/discover/hidden");
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Hide Celeste?" })).getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(saving.count).toBe(1));
    await userEvent.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/discover"));
    saving.release();
    expect(await screen.findByText("Hid Celeste")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(router.state.location.pathname).toBe("/discover");
  });

  it("links the game when I leave while it is being added", async () => {
    fakeApi({ lookups, igdbGames: [celeste], discover });
    const router = await openFromDiscover();
    const saving = intercept((method, path) => method === "POST" && path === "/api/library");
    await userEvent.click(screen.getByRole("button", { name: "Add to backlog" }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/discover"));
    saving.release();
    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/library\/\d+$/));
  });

  it("says so when IGDB doesn't have it, and lets me try again when it can't be reached", async () => {
    fakeApi({ lookups });
    const router = renderAt("/games/1");
    expect(await screen.findByText("Game not found")).toBeInTheDocument();

    fakeApi({ lookups, igdbGames: [celeste] });
    const real = globalThis.fetch;
    let down = true;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      down && String(input instanceof Request ? input.url : input).includes("/lookups/game/")
        ? Promise.resolve(Response.json({ error: "Can't reach IGDB" }, { status: 502 }))
        : real(input, init),
    );
    // From a card: what the card showed stays, and it can still be added.
    await router.navigate({
      to: "/games/$igdbId",
      params: { igdbId: "26226" },
      state: {
        pick: {
          key: "igdb:26226",
          igdbId: 26226,
          entryId: null,
          title: "Celeste",
          releaseYear: 2018,
          coverUrl: null,
          heroUrl: null,
          genres: [],
          summary: null,
          why: "",
          comingSoon: false,
        },
      },
    });
    expect(await screen.findByText("Can't reach IGDB")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Celeste" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to backlog" })).toBeEnabled();
    down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Help Madeline climb.")).toBeInTheDocument();
  });
});
