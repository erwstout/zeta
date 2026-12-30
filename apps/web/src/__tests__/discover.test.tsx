import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DiscoverPick, DiscoverState } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { updatedLabel } from "../routes/DiscoverPage.tsx";
import { fakeApi, makeDetails, makeEntry } from "../test/fakeApi.ts";
import { renderAt } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const pick = (over: Partial<DiscoverPick> & Pick<DiscoverPick, "key" | "title" | "why">): DiscoverPick => ({
  igdbId: null,
  entryId: null,
  releaseYear: 2024,
  coverUrl: null,
  heroUrl: null,
  genres: [],
  summary: null,
  comingSoon: false,
  ...over,
});

const tunic = makeEntry({ id: 2, status: "backlog", game: { title: "Tunic" } });

const full: DiscoverState = {
  rows: [
    { id: "backlog", title: "From your backlog", picks: [pick({ key: "entry:2", entryId: 2, title: "Tunic", why: "About 12 hours to beat" })] },
    {
      id: "loved",
      title: "Because you loved…",
      picks: [
        pick({
          key: "igdb:201",
          igdbId: 201,
          title: "Dead Cells",
          why: "Because you rated Hades 5 stars",
          genres: ["Roguelike", "Platform"],
          summary: "Roguelite metroidvania.",
        }),
      ],
    },
    {
      id: "series",
      title: "Series and studios",
      picks: [pick({ key: "igdb:300", igdbId: 300, title: "Hades III", why: "More in the Hades series", comingSoon: true })],
    },
  ],
  refreshedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
  refreshing: false,
  error: null,
  lookups: true,
  rated: 7,
  ratedNeeded: 5,
};

describe("discover", () => {
  it("is in the main nav", async () => {
    fakeApi({ entries: [tunic] });
    const router = renderAt("/");
    await userEvent.click((await screen.findAllByRole("link", { name: "Discover" }))[0]!);
    await waitFor(() => expect(router.state.location.pathname).toBe("/discover"));
  });

  it("shows rows with why lines, and adds a new game to the backlog", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const loved = await screen.findByRole("region", { name: "Because you loved…" });
    expect(within(loved).getByText("Because you rated Hades 5 stars")).toBeInTheDocument();
    expect(screen.getByText(/Updated 2 h ago/)).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Series and studios" })).getByText("Coming soon")).toBeInTheDocument();

    await userEvent.click(within(loved).getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Added Dead Cells to your backlog")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 201, status: "backlog" } });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Because you loved…" })).not.toBeInTheDocument());
  });

  const partNames = ["From your backlog", "Random pick", "Finish this weekend", "Made for you", "Because you loved…", "Series and studios"];
  /** The parts shown, top to bottom. */
  const parts = () =>
    screen
      .getAllByRole("region")
      .map((r) => r.getAttribute("aria-label") ?? "")
      .filter((name) => partNames.includes(name));
  const short = makeEntry({ id: 2, status: "backlog", game: { title: "Tunic", timeToBeat: { rushed: null, normal: 240, complete: null } } });

  it("shows every part in its place, whatever order the rows come in", async () => {
    const forYou = { id: "forYou" as const, title: "Made for you", picks: [pick({ key: "igdb:400", igdbId: 400, title: "Balatro", why: "Fits your taste" })] };
    fakeApi({ entries: [short], discover: { ...full, rows: [...full.rows, forYou] } });
    renderAt("/discover");
    await screen.findByRole("region", { name: "Finish this weekend" });
    expect(parts()).toEqual(partNames);
  });

  it("puts only games I don't have under their own header", async () => {
    fakeApi({ entries: [short], discover: full });
    renderAt("/discover");
    const beyond = await screen.findByRole("region", { name: "Beyond your library" });
    expect(
      within(beyond)
        .getAllByRole("region")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Because you loved…", "Series and studios"]);
  });

  it("leaves the header out when nothing goes under it", async () => {
    fakeApi({ entries: [short], discover: { ...full, rows: full.rows.slice(0, 1) } });
    renderAt("/discover");
    await screen.findByRole("region", { name: "Finish this weekend" });
    expect(screen.queryByText("Beyond your library")).not.toBeInTheDocument();
  });

  it("keeps the random pick and the weekend when the picks don't load", async () => {
    fakeApi({ entries: [short], discover: full });
    const real = globalThis.fetch;
    let down = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      down && new URL(input instanceof Request ? input.url : input, location.href).pathname === "/api/discover"
        ? Response.json({ error: "Picks are stuck" }, { status: 500 })
        : real(input, init),
    );
    renderAt("/discover");
    expect(await screen.findByText("Couldn't load Discover")).toBeInTheDocument();
    await screen.findByRole("region", { name: "Finish this weekend" });
    expect(parts()).toEqual(["Random pick", "Finish this weekend"]);

    down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("region", { name: "From your backlog" });
    expect(parts()).toEqual(["From your backlog", "Random pick", "Finish this weekend", "Because you loved…", "Series and studios"]);
  });

  it("queues a backlog pick", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const backlog = await screen.findByRole("region", { name: "From your backlog" });
    await userEvent.click(within(backlog).getByRole("button", { name: "Up next" }));
    expect(await screen.findByText("Added Tunic to Up next")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/up-next", body: { entryId: 2 } });
  });

  it("frees both cards when two quick Up next taps fail", async () => {
    const celeste = makeEntry({ id: 3, status: "backlog", game: { title: "Celeste" } });
    const backlogRow = {
      ...full.rows[0]!,
      picks: [...full.rows[0]!.picks, pick({ key: "entry:3", entryId: 3, title: "Celeste", why: "About 8 hours to beat" })],
    };
    fakeApi({ entries: [tunic, celeste], discover: { ...full, rows: [backlogRow] } });
    const real = globalThis.fetch;
    const waiting: (() => void)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "POST") return real(input, init);
      await new Promise<void>((r) => waiting.push(r));
      return Response.json({ error: "Queue is stuck" }, { status: 500 });
    });
    renderAt("/discover");
    const buttons = within(await screen.findByRole("region", { name: "From your backlog" })).getAllByRole("button", { name: "Up next" });
    for (const b of buttons) await userEvent.click(b);
    await waitFor(() => expect(waiting).toHaveLength(2));
    for (const b of buttons) expect(b).toBeDisabled();
    for (const go of waiting) go();
    await waitFor(() => {
      for (const b of buttons) expect(b).toBeEnabled();
    });
  });

  it("opens a new game's details and hides it with a genre reason", async () => {
    const lookups = { configured: true, enabled: true, available: true };
    const deadCells = makeDetails(201, { title: "Dead Cells", summary: "Roguelite metroidvania.", genres: ["Roguelike", "Platform"] });
    const api = fakeApi({ entries: [tunic], discover: full, lookups, igdbGames: [deadCells] });
    const router = renderAt("/discover");
    const loved = await screen.findByRole("region", { name: "Because you loved…" });
    await userEvent.click(within(loved).getByRole("button", { name: /^Dead Cells/ }));
    expect(await screen.findByText("Roguelite metroidvania.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/games/201");
    expect(screen.getByText("Because you rated Hades 5 stars")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide" }));

    const hide = await screen.findByRole("dialog", { name: "Hide Dead Cells?" });
    await userEvent.click(within(hide).getByRole("radio", { name: /Not into Roguelike/ }));
    await userEvent.click(within(hide).getByRole("button", { name: "Hide" }));
    expect(await screen.findByText("Hid Dead Cells")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/discover/hidden", body: { key: "igdb:201", reason: "genre", genre: "Roguelike" } });
    // Back where I was.
    await waitFor(() => expect(router.state.location.pathname).toBe("/discover"));

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.hidden).toEqual([]));
  });

  it("offers to add an already played game as completed", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const loved = await screen.findByRole("region", { name: "Because you loved…" });
    await userEvent.click(within(loved).getByRole("button", { name: "Hide Dead Cells" }));
    const hide = await screen.findByRole("dialog", { name: "Hide Dead Cells?" });
    await userEvent.click(within(hide).getByRole("radio", { name: /Already played/ }));
    await userEvent.click(within(hide).getByRole("button", { name: "Hide" }));
    await userEvent.click(await screen.findByRole("button", { name: "Add as completed" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 201, status: "completed" } }),
    );
  });

  it("adds a game that isn't out yet to the wishlist", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const series = await screen.findByRole("region", { name: "Series and studios" });
    await userEvent.click(within(series).getByRole("button", { name: "Wishlist" }));
    expect(await screen.findByText("Added Hades III to your wishlist")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 300, status: "wishlist" } });
  });

  it("offers to log a backlog game hidden as already played", async () => {
    fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const backlog = await screen.findByRole("region", { name: "From your backlog" });
    await userEvent.click(within(backlog).getByRole("button", { name: "Hide Tunic" }));
    const hide = await screen.findByRole("dialog", { name: "Hide Tunic?" });
    await userEvent.click(within(hide).getByRole("radio", { name: /Already played/ }));
    await userEvent.click(within(hide).getByRole("button", { name: "Hide" }));
    await userEvent.click(await screen.findByRole("button", { name: "Log it" }));
    expect(await screen.findByRole("dialog", { name: /Log/ })).toBeInTheDocument();
  });

  it("nudges to rate games, and points to Settings with lookups off", async () => {
    fakeApi({ entries: [tunic], discover: { ...full, rows: full.rows.slice(0, 1), rated: 2 } });
    renderAt("/discover");
    expect(await screen.findByText("Rate 3 more games to unlock new picks")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh" })).not.toBeInTheDocument();
    vi.unstubAllGlobals();

    fakeApi({ entries: [], discover: { ...full, rows: [], lookups: false } });
    renderAt("/discover");
    expect(await screen.findAllByText("New picks need game lookups")).not.toHaveLength(0);
    expect(screen.getAllByText("Nothing to discover yet")).not.toHaveLength(0);
  });

  it("drops the rating nudge after I rate games elsewhere, without a reload", async () => {
    const api = fakeApi({ entries: [tunic], discover: { ...full, rows: full.rows.slice(0, 1), rated: 4 } });
    const router = renderAt("/discover");
    expect(await screen.findByText("Rate 1 more game to unlock new picks")).toBeInTheDocument();

    await router.navigate({ to: "/library/$entryId", params: { entryId: "2" } });
    const rating = await screen.findByRole("slider", { name: "My rating" });
    api.discover.rated = 5; // what the server counts once this rating saves
    rating.focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(api.requests).toContainEqual(expect.objectContaining({ method: "PATCH", path: "/api/library/2" })));

    await userEvent.click((await screen.findAllByRole("link", { name: "Discover" }))[0]!);
    await screen.findByRole("region", { name: "From your backlog" });
    await waitFor(() => expect(screen.queryByText(/to unlock new picks/)).not.toBeInTheDocument());
  });

  it("leaves hidden new games out of Settings while lookups are off", async () => {
    const hiddenAt = "2026-12-19T09:00:00.000Z";
    fakeApi({
      hidden: [
        { key: "igdb:9", title: "Doom", reason: null, genre: null, hiddenAt },
        { key: "entry:3", title: "Tunic", reason: null, genre: null, hiddenAt },
      ],
    });
    renderAt("/settings");
    expect(await screen.findByText("Tunic")).toBeInTheDocument();
    expect(screen.queryByText("Doom")).not.toBeInTheDocument();
    expect(screen.getByText("1 hidden new game will show here when game lookups are on.")).toBeInTheDocument();
  });

  it("lists hidden picks in Settings, restores them, and saves the unreleased switch", async () => {
    const api = fakeApi({
      lookups: { configured: true, enabled: true, available: true },
      hidden: [{ key: "igdb:9", title: "Doom", reason: "genre", genre: "Shooter", hiddenAt: "2026-12-19T09:00:00.000Z" }],
    });
    renderAt("/settings");
    expect(await screen.findByText("Not into Shooter")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Show unreleased games in Discover" }));
    await waitFor(() => expect(api.settings.discoverUnreleased).toBe(false));
    const versions = screen.getByRole("switch", { name: "Hide other versions of my games" });
    expect(versions).not.toBeChecked();
    await waitFor(() => expect(versions).toBeEnabled());
    await userEvent.click(versions);
    await waitFor(() => expect(api.settings.hideVersions).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Nothing hidden.")).toBeInTheDocument();
  });

  it("shows five hidden picks in Settings until asked for all of them", async () => {
    const hidden = (n: number) => ({ key: `igdb:${n}` as const, title: `Game ${n}`, reason: null, genre: null, hiddenAt: "2026-12-19T09:00:00.000Z" });
    fakeApi({ lookups: { configured: true, enabled: true, available: true }, hidden: [1, 2, 3, 4, 5, 6].map(hidden) });
    renderAt("/settings");
    expect(await screen.findByText("Game 5")).toBeInTheDocument();
    expect(screen.queryByText("Game 6")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all 6" }));
    expect(screen.getByText("Game 6")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.queryByText("Game 6")).not.toBeInTheDocument();
    // Restoring one leaves five: nothing left to unfold.
    await userEvent.click(screen.getAllByRole("button", { name: "Restore" })[0]!);
    expect(await screen.findByText("Game 6")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show/ })).not.toBeInTheDocument();
  });

  it("labels how old the picks are", () => {
    const now = Date.parse("2026-12-19T12:00:00Z");
    expect(updatedLabel("2026-12-19T11:59:40Z", now)).toBe("Updated just now");
    expect(updatedLabel("2026-12-19T11:30:00Z", now)).toBe("Updated 30 min ago");
    expect(updatedLabel("2026-12-17T12:00:00Z", now)).toBe("Updated 2 days ago");
  });
});

describe("discover filters", () => {
  const RPG = "Role-playing (RPG)";
  const pool: DiscoverPick[] = [
    pick({
      key: "igdb:501",
      igdbId: 501,
      title: "Expedition",
      why: "Because you rated Persona 5 stars",
      releaseYear: 2025,
      genres: [RPG, "Adventure"],
      heroUrl: "/api/lookups/hero/abc",
      summary: "Paint the world.",
    }),
    pick({ key: "igdb:502", igdbId: 502, title: "Kingdom Two", why: "You like Role-playing", releaseYear: 2025, genres: [RPG] }),
    pick({ key: "igdb:503", igdbId: 503, title: "Old Shooter", why: "Loved by players", releaseYear: 2012, genres: ["Shooter"] }),
    pick({ key: "igdb:504", igdbId: 504, title: "Next Saga", why: "Coming Mar 2027", releaseYear: 2027, genres: [RPG], comingSoon: true }),
    pick({ key: "entry:2", entryId: 2, title: "Tunic", why: "About 12 hours to beat", releaseYear: 2025, genres: ["Adventure"] }),
  ];

  it("filters by a release range, with the best match big and backlog matches", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const router = renderAt("/discover");
    await userEvent.click(await screen.findByRole("button", { name: "Released: Any time" }));
    await userEvent.click(await within(await screen.findByRole("dialog", { name: "Released" })).findByRole("button", { name: /^Past 2 years/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ released: "past-2-years" }));

    const best = await screen.findByRole("article", { name: "Best match: Expedition" });
    expect(within(best).getByText("2025 · Role-playing · Adventure")).toBeInTheDocument();
    expect(within(best).getByText("Because you rated Persona 5 stars")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "More matches" })).getByText("Kingdom Two")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Already in your backlog" })).getByText("Tunic")).toBeInTheDocument();
    expect(screen.getByText("3 picks")).toBeInTheDocument();
    // Rows give way to results.
    expect(screen.queryByRole("region", { name: "Because you loved…" })).not.toBeInTheDocument();
  });

  it("shows matches I own first, and the new games under their own header", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    renderAt("/discover?genre=Adventure");
    const owned = await screen.findByRole("region", { name: "Already in your backlog" });
    const beyond = screen.getByRole("region", { name: "Beyond your library" });
    expect(owned.compareDocumentPosition(beyond) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(beyond).getByRole("article", { name: "Best match: Expedition" })).toBeInTheDocument();
    expect(within(beyond).queryByText("Tunic")).not.toBeInTheDocument();
  });

  it("says why there are no new games under the header, below the ones I own", async () => {
    fakeApi({ entries: [tunic], discover: { ...full, rows: [], lookups: false }, browse: pool.slice(-1) });
    renderAt("/discover?genre=Adventure");
    const beyond = await screen.findByRole("region", { name: "Beyond your library" });
    expect(within(beyond).getByText("New picks need game lookups")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Already in your backlog" })).toBeInTheDocument();
  });

  it("picks a genre from its tab and a year from the year picker", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const router = renderAt("/discover");
    const tabs = await screen.findByRole("group", { name: "Genre" });
    expect(within(tabs).getByRole("button", { name: "For you" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(await within(tabs).findByRole("button", { name: "Role-playing" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ genre: RPG }));
    expect(await screen.findByRole("article", { name: "Best match: Expedition" })).toBeInTheDocument();
    expect(within(tabs).getByRole("button", { name: "Role-playing" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "Released: Any time" }));
    const years = await screen.findByRole("dialog", { name: "Released" });
    expect(within(years).getByRole("region", { name: "2020s" })).toBeInTheDocument();
    // Only years with picks in this genre.
    expect(within(years).queryByRole("button", { name: /^2012/ })).not.toBeInTheDocument();
    await userEvent.click(within(years).getByRole("button", { name: "2027, 1 pick" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ genre: RPG, released: "2027" }));
    expect(await screen.findByRole("article", { name: "Best match: Next Saga" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add to wishlist" })).toBeInTheDocument();
  });

  it("picks a genre from the cover tiles", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const router = renderAt("/discover");
    await userEvent.click((await screen.findAllByRole("button", { name: "All genres" }))[0]!);
    const sheet = await screen.findByRole("dialog", { name: "Genre" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Role-playing, 3 picks" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ genre: RPG }));
  });

  it("keeps every genre's tab, in the same order, when the time changes", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    renderAt("/discover?released=2012");
    expect(await screen.findByRole("article", { name: "Best match: Old Shooter" })).toBeInTheDocument();
    const tabs = screen.getByRole("group", { name: "Genre" });
    // Dimmed ones say why.
    await within(tabs).findByRole("button", { name: "Role-playing, no picks" });
    expect(within(tabs).getByRole("button", { name: "Shooter" })).toBeInTheDocument();
    expect(
      within(tabs)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["All", "Role-playing", "Adventure", "Shooter", "All genres"]);
  });

  it("clears both filters at once, from the results and when nothing matches", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const router = renderAt("/discover?released=2025&genre=Adventure");
    await screen.findByRole("article", { name: "Best match: Expedition" });
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));

    await router.navigate({ to: "/discover", search: { released: "2012", genre: "Adventure" } });
    await screen.findByText("No picks match");
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("brings the tabs back when a failed load is tried again", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const real = globalThis.fetch;
    let down = true;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      down && String(input instanceof Request ? input.url : input).includes("/discover/browse")
        ? Response.json({ error: "Broken" }, { status: 500 })
        : real(input, init),
    );
    renderAt("/discover?genre=Shooter");
    await screen.findByText("Couldn't filter Discover");
    down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await within(screen.getByRole("group", { name: "Genre" })).findByRole("button", { name: "Adventure" })).toBeInTheDocument();
  });

  it("shows a tab for a linked genre that has no picks", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    renderAt("/discover?genre=Puzzle");
    expect(await screen.findByText("No picks match")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Puzzle, no picks" })).toHaveAttribute("aria-pressed", "true");
  });

  it("opens straight from a link, says when nothing matches, and widens or clears", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    const router = renderAt("/discover?released=2012&genre=Adventure");
    expect(await screen.findByText("No picks match")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Any genre" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ released: "2012" }));
    expect(await screen.findByRole("article", { name: "Best match: Old Shooter" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Released: 2012" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Released" })).getByRole("button", { name: /^Any time/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(await screen.findByRole("region", { name: "Because you loved…" })).toBeInTheDocument();
  });

  it("adds the best match and drops it from the results", async () => {
    const api = fakeApi({ entries: [tunic], discover: full, browse: pool });
    renderAt("/discover?released=past-year");
    const best = await screen.findByRole("article", { name: "Best match: Expedition" });
    await userEvent.click(within(best).getByRole("button", { name: "Add to backlog" }));
    expect(await screen.findByText("Added Expedition to your backlog")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 501, status: "backlog" } });
    expect(await screen.findByRole("article", { name: "Best match: Kingdom Two" })).toBeInTheDocument();
  });

  it("ignores unknown filters in the URL", async () => {
    fakeApi({ entries: [tunic], discover: full, browse: pool });
    renderAt("/discover?released=yesterday");
    expect(await screen.findByRole("region", { name: "Because you loved…" })).toBeInTheDocument();
  });
});
