import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameRatings, RelatedGame } from "@zeta/shared";
import { keys } from "../lib/api.ts";
import { filterLibrary, validateLibrarySearch } from "../routes/LibraryPage.tsx";
import { fakeApi, makeDetails, makeEntry } from "../test/fakeApi.ts";
import { renderApp, renderAt, settled } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const hades = makeEntry({
  id: 1,
  status: "playing",
  platforms: ["Switch"],
  rating: 9,
  game: {
    title: "Hades",
    source: "igdb",
    sourceId: "113112",
    releaseYear: 2020,
    genres: ["Roguelike"],
    summary: "Defy the god of the dead.",
    timeToBeat: { rushed: 1200, normal: 1500, complete: 3600 },
  },
});
const celeste = makeEntry({ id: 2, status: "completed", platforms: ["PC"], game: { title: "Celeste" } });
const tunic = makeEntry({ id: 3, status: "backlog", platforms: ["PC"], game: { title: "Tunic" } });

describe("library", () => {
  it("lists games and filters by status and search", async () => {
    fakeApi({ entries: [hades, celeste, tunic] });
    const router = renderAt("/library");
    expect(await screen.findByRole("button", { name: /Hades/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Celeste|Tunic/ })).toHaveLength(2);

    await userEvent.click(within(screen.getByRole("group", { name: "Filter by status" })).getByRole("button", { name: /Completed/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /Hades/ })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Celeste/ })).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ status: "completed" });

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await userEvent.type(screen.getByRole("searchbox"), "tun");
    await waitFor(() => expect(screen.queryByRole("button", { name: /Celeste/ })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Tunic/ })).toBeInTheDocument();
  });

  it("finds accented titles typed without accents", async () => {
    fakeApi({ entries: [tunic, makeEntry({ id: 8, game: { title: "Pokémon Émeraude" } })] });
    renderAt("/library?q=emeraude");
    expect(await screen.findByRole("button", { name: /Pokémon/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Tunic/ })).not.toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    fakeApi();
    renderAt("/library");
    expect(await screen.findByText("Your library is empty")).toBeInTheDocument();
  });

  it("changes status for several games at once", async () => {
    const api = fakeApi({ entries: [hades, celeste, tunic] });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: "Select games" }));
    await userEvent.click(screen.getByRole("button", { name: /Celeste/ }));
    await userEvent.click(screen.getByRole("button", { name: /Tunic/ }));
    const bar = screen.getByRole("toolbar", { name: "Selected games" });
    expect(within(bar).getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(within(bar).getByRole("button", { name: "Status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Dropped/ }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library", body: { ids: [2, 3], status: "dropped" } }));
    expect(await screen.findByText("Updated 2 games")).toBeInTheDocument();
  });

  it("never changes selected games that a filter hides", async () => {
    const api = fakeApi({ entries: [hades, celeste, tunic] });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: "Select games" }));
    await userEvent.click(screen.getByRole("button", { name: /Celeste/ }));
    await userEvent.click(screen.getByRole("button", { name: /Tunic/ }));
    await userEvent.click(within(screen.getByRole("group", { name: "Filter by status" })).getByRole("button", { name: /Backlog/ }));
    const bar = screen.getByRole("toolbar", { name: "Selected games" });
    await waitFor(() => expect(within(bar).getByText("1 selected")).toBeInTheDocument());
    await userEvent.click(within(bar).getByRole("button", { name: "Status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Paused/ }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library", body: { ids: [3], status: "paused" } }));
  });

  it("deletes several games at once after asking, but not ones a filter hides", async () => {
    const api = fakeApi({ entries: [hades, celeste, tunic] });
    renderAt("/library?platform=PC");
    await userEvent.click(await screen.findByRole("button", { name: "Select games" }));
    const bar = screen.getByRole("toolbar", { name: "Selected games" });
    expect(within(bar).getByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /Celeste/ }));
    await userEvent.click(screen.getByRole("button", { name: /Tunic/ }));

    // Backing out deletes nothing and keeps the selection.
    await userEvent.click(within(bar).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Delete 2 games?" })).getByRole("button", { name: "Keep them" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.entries).toHaveLength(3);
    expect(within(bar).getByText("2 selected")).toBeInTheDocument();

    // A filter hides Celeste: only Tunic goes.
    await userEvent.click(within(screen.getByRole("group", { name: "Filter by status" })).getByRole("button", { name: /Backlog/ }));
    await waitFor(() => expect(within(bar).getByText("1 selected")).toBeInTheDocument());
    await userEvent.click(within(bar).getByRole("button", { name: "Delete" }));
    const confirm = within(await screen.findByRole("dialog", { name: "Delete Tunic?" })).getByRole("button", { name: "Delete" });
    // The second tap of a double tap on the bar's button lands here: it doesn't count.
    await userEvent.click(confirm);
    expect(api.requests.some((r) => r.method === "POST")).toBe(false);
    await settled();
    await userEvent.click(confirm);
    expect(await screen.findByText("Deleted Tunic")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/library/delete", body: { ids: [3] } });
    expect(api.entries.map((e) => e.id)).toEqual([1, 2]);
    expect(screen.queryByRole("toolbar", { name: "Selected games" })).not.toBeInTheDocument();
  });

  it("keeps the question open while deleting, and says when it failed", async () => {
    const api = fakeApi({ entries: [celeste, tunic] });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: "Select games" }));
    await userEvent.click(screen.getByRole("button", { name: /Celeste/ }));
    await userEvent.click(screen.getByRole("button", { name: /Tunic/ }));
    await userEvent.click(within(screen.getByRole("toolbar", { name: "Selected games" })).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete 2 games?" });
    await settled();

    // Answers only when told to.
    let answer = (_: Response) => {};
    const answered = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => (String(input).endsWith("/library/delete") ? answered : real(input, init)));
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(within(dialog).getByRole("button", { name: "Keep them" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();

    answer(Response.json({ error: "Disk is full" }, { status: 500 }));
    expect(await within(dialog).findByText("Disk is full")).toBeInTheDocument();
    vi.stubGlobal("fetch", real);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Deleted 2 games")).toBeInTheDocument();
    expect(api.entries).toHaveLength(0);
  });

  it("opens a game page", async () => {
    fakeApi({ entries: [hades, celeste] });
    const router = renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: /Hades/ }));
    expect(await screen.findByRole("heading", { name: "Hades", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/library/1");
  });
});

describe("game page", () => {
  it("shows details, time to beat from IGDB, and no custom estimate", async () => {
    fakeApi({ entries: [hades] });
    renderAt("/library/1");
    expect(await screen.findByRole("heading", { name: "Hades", level: 1 })).toBeInTheDocument();
    expect(document.title).toBe("Hades · ZETA");
    expect(screen.getByText("20h")).toBeInTheDocument(); // rushed
    expect(screen.getByText("25h")).toBeInTheDocument(); // normal
    expect(screen.getByText("60h")).toBeInTheDocument(); // 100%
    expect(screen.queryByRole("button", { name: "Add" })).not.toBeInTheDocument();
    expect(screen.getByText("Defy the god of the dead.")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "My rating" })).toHaveAttribute("aria-valuenow", "4.5");
  });

  it("lists expansions and DLC on the base game, and adds one", async () => {
    const api = fakeApi({
      entries: [hades],
      lookups: { configured: true, enabled: true, available: true },
      addons: [
        { igdbId: 901, title: "Hades: Big Expansion", kind: "expansion", releaseYear: 2023, coverUrl: null, inLibrary: null },
        { igdbId: 900, title: "Hades: Soundtrack", kind: "dlc", releaseYear: 2020, coverUrl: null, inLibrary: 7 },
      ],
    });
    renderAt("/library/1");
    expect(await screen.findByText("Expansions and DLC")).toBeInTheDocument();
    expect(screen.getByText("Expansion · 2023")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "In library" })).toHaveAttribute("href", "/library/7");
    await userEvent.click(screen.getByRole("button", { name: "Add Hades: Big Expansion" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 901, status: "backlog", force: true } }),
    );
  });

  it("asks IGDB for nothing with lookups off, and drops what it had, but keeps what is saved", async () => {
    const api = fakeApi({
      entries: [hades],
      lookups: { configured: true, enabled: true, available: true },
      addons: [{ igdbId: 901, title: "Hades: Big Expansion", kind: "expansion", releaseYear: 2023, coverUrl: null, inLibrary: null }],
    });
    const { router } = renderApp("/library/1");
    expect(await screen.findByText("Expansions and DLC")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore IGDB art" })).toBeInTheDocument();

    await router.navigate({ to: "/settings" });
    await userEvent.click(await screen.findByRole("switch", { name: "Game lookups" }));
    expect(await screen.findByText("Saved, but not used while game lookups are off.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).not.toBeInTheDocument();
    const before = api.requests.length;

    await router.navigate({ to: "/library/$entryId", params: { entryId: "1" } });
    expect(await screen.findByText("Defy the god of the dead.")).toBeInTheDocument();
    expect(screen.getByText("25h")).toBeInTheDocument();
    expect(screen.queryByText("Expansions and DLC")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore IGDB art" })).not.toBeInTheDocument();
    expect(api.requests.slice(before).filter((r) => r.path.startsWith("/api/lookups/"))).toEqual([]);
  });

  describe("screenshots", () => {
    const hades = makeEntry({ id: 1, game: { title: "Hades", source: "igdb", sourceId: "500" } });
    const celeste = makeEntry({ id: 2, game: { title: "Celeste" } });
    const on = { configured: true, enabled: true, available: true };
    const screenshots = ["a", "b"].map((id) => ({ url: `/api/lookups/screenshot/${id}`, fullUrl: `/api/lookups/screenshot-full/${id}` }));

    it("shows a row that opens full screen", async () => {
      fakeApi({ entries: [hades], lookups: on, screenshots });
      renderAt("/library/1");
      await userEvent.click(await screen.findByRole("button", { name: "Screenshot 2 of 2" }));
      expect(within(await screen.findByRole("dialog", { name: "Hades screenshots" })).getByText("2 of 2")).toBeInTheDocument();
    });

    it("stays away when IGDB has none, while lookups are off, and for games added by hand", async () => {
      const off = { configured: true, enabled: false, available: false };
      for (const [entry, lookups, shots, asked] of [
        [hades, on, [], true],
        [hades, off, screenshots, false],
        [celeste, on, screenshots, false],
      ] as const) {
        const api = fakeApi({ entries: [entry], lookups, screenshots: [...shots] });
        renderAt(`/library/${entry.id}`);
        expect(await screen.findByText("Manage")).toBeInTheDocument();
        await waitFor(() => expect(api.requests.some((r) => r.path === (asked ? "/api/lookups/screenshots/500" : "/api/lookups"))).toBe(true));
        // Not the row, nor the space held for it.
        await waitFor(() => expect(screen.queryByTestId("screenshots-loading")).not.toBeInTheDocument());
        expect(screen.queryByText("Screenshots")).not.toBeInTheDocument();
        expect(api.requests.some((r) => r.path.includes("/screenshots/"))).toBe(asked);
        cleanup();
      }
    });
  });

  describe("related games", () => {
    const on = { configured: true, enabled: true, available: true };
    const game = (over: Partial<RelatedGame> & Pick<RelatedGame, "igdbId" | "title">): RelatedGame => ({
      relation: "similar",
      releaseYear: 2018,
      comingSoon: false,
      genres: [],
      summary: null,
      coverUrl: null,
      ...over,
    });
    const related = [
      game({ igdbId: 501, title: "Hades II", relation: "series", releaseYear: 2025 }),
      game({ igdbId: 502, title: "Dead Cells", summary: "A roguevania." }),
      game({ igdbId: 503, title: "Hades Next", releaseYear: null, comingSoon: true }),
    ];
    const row = () => screen.findByRole("region", { name: "Related games" });

    it("shows them under About, and adds one", async () => {
      const api = fakeApi({ entries: [hades], lookups: on, related });
      renderAt("/library/1");
      const section = within(await row());
      const about = screen.getByRole("heading", { name: "About" });
      expect(about.compareDocumentPosition(await row()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(section.getByText("Same series · 2025")).toBeInTheDocument();
      expect(section.queryByRole("button", { name: /Hide/ })).not.toBeInTheDocument();
      await userEvent.click(within(section.getByRole("article", { name: "Hades II" })).getByRole("button", { name: "Add" }));
      expect(await within(section.getByRole("article", { name: "Hades II" })).findByRole("button", { name: "In library" })).toBeInTheDocument();
      expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 501, status: "backlog" } });
    });

    it("keeps track of two adds at once", async () => {
      fakeApi({ entries: [hades], lookups: on, related });
      const real = globalThis.fetch;
      const waiting: (() => void)[] = [];
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") await new Promise<void>((r) => waiting.push(r));
        return real(input, init);
      });
      renderAt("/library/1");
      const card = async (name: string) => within(within(await row()).getByRole("article", { name }));
      await userEvent.click((await card("Hades II")).getByRole("button", { name: "Add" }));
      await userEvent.click((await card("Hades Next")).getByRole("button", { name: "Wishlist" }));
      await waitFor(() => expect(waiting).toHaveLength(2));
      act(() => {
        for (const go of waiting) go();
      });
      expect(await (await card("Hades II")).findByRole("button", { name: "In library" })).toBeEnabled();
      expect(await (await card("Hades Next")).findByRole("button", { name: "In library" })).toBeEnabled();
    });

    it("opens a game I own, and puts one that isn't out on the wishlist", async () => {
      const api = fakeApi({ entries: [hades, makeEntry({ id: 7, game: { title: "Dead Cells", source: "igdb", sourceId: "502" } })], lookups: on, related });
      const router = renderAt("/library/1");
      const section = within(await row());
      await userEvent.click(within(section.getByRole("article", { name: "Hades Next" })).getByRole("button", { name: "Wishlist" }));
      await waitFor(() =>
        expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 503, status: "wishlist" } }),
      );
      await userEvent.click(within(section.getByRole("article", { name: "Dead Cells" })).getByRole("button", { name: "In library" }));
      await waitFor(() => expect(router.state.location.pathname).toBe("/library/7"));
    });

    it("offers to add a remake with the same title anyway", async () => {
      const api = fakeApi({ entries: [hades], lookups: on, related: [game({ igdbId: 600, title: "Hades" })] });
      renderAt("/library/1");
      await userEvent.click(within(await row()).getByRole("button", { name: "Add" }));
      await userEvent.click(await screen.findByRole("button", { name: "Add anyway" }));
      await waitFor(() =>
        expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 600, status: "backlog", force: true } }),
      );
    });

    it("adds a same-title remake from its page", async () => {
      fakeApi({
        entries: [hades],
        lookups: on,
        related: [game({ igdbId: 600, title: "Hades" })],
        igdbGames: [makeDetails(600, { title: "Hades", summary: "The remake." })],
      });
      const router = renderAt("/library/1");
      const section = within(await row());
      const remake = section.getByRole("article", { name: "Hades" });
      await userEvent.click(within(remake).getAllByRole("button")[0]!);
      expect(await screen.findByText("The remake.")).toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Add to backlog" }));
      await userEvent.click(await screen.findByText("Add anyway"));
      await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/library\/\d+$/));
      expect(await screen.findByRole("button", { name: "Log session" })).toBeInTheDocument();
    });

    it("keeps the row when reloading the library fails", async () => {
      fakeApi({ entries: [hades], lookups: on, related });
      renderAt("/library/1");
      const section = await row();
      const real = globalThis.fetch;
      let failed = 0;
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        if ((init?.method ?? "GET") !== "GET" || !url.endsWith("/api/library")) return real(input, init);
        failed++;
        return Promise.reject(new TypeError("Failed to fetch"));
      });
      await userEvent.click(within(within(section).getByRole("article", { name: "Hades II" })).getByRole("button", { name: "Add" }));
      await waitFor(() => expect(failed).toBeGreaterThan(0));
      await act(() => new Promise((r) => setTimeout(r, 50)));
      expect(within(await row()).getByRole("button", { name: "In library" })).toBeInTheDocument();
    });

    it("opens my page of a game that was added in another tab", async () => {
      const api = fakeApi({
        entries: [hades],
        lookups: on,
        related: [game({ igdbId: 601, title: "Bastion" })],
        igdbGames: [makeDetails(601, { title: "Bastion" })],
      });
      const router = renderAt("/library/1");
      await userEvent.click(within(within(await row()).getByRole("article", { name: "Bastion" })).getAllByRole("button")[0]!);
      const add = await screen.findByRole("button", { name: "Add to backlog" });
      const bastion = makeEntry({ id: 61, game: { title: "Bastion", source: "igdb", sourceId: "601" } });
      api.entries.push(bastion);
      const real = globalThis.fetch;
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
        init?.method === "POST"
          ? Promise.resolve(Response.json({ error: "Already there", duplicate: bastion, exact: true }, { status: 409 }))
          : real(input, init),
      );
      await userEvent.click(add);
      await waitFor(() => expect(router.state.location.pathname).toBe("/library/61"));
      expect(screen.queryByText("Add anyway")).not.toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("button", { name: "Add to backlog" })).not.toBeInTheDocument());
    });

    it("doesn't ask for related games again after logging a session", async () => {
      const api = fakeApi({ entries: [hades], lookups: on, related });
      renderAt("/library/1");
      await row();
      await userEvent.click(screen.getByRole("button", { name: "Log session" }));
      await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^(Save|Log)/ }));
      await waitFor(() => expect(api.sessions).toHaveLength(1));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(api.requests.filter((r) => r.path.includes("/related/"))).toHaveLength(1);
    });

    it("stays away while lookups are off, and for games added by hand", async () => {
      const off = fakeApi({ entries: [hades], lookups: { configured: true, enabled: false, available: false }, related });
      renderAt("/library/1");
      expect(await screen.findByText("Manage")).toBeInTheDocument();
      await waitFor(() => expect(off.requests.some((r) => r.path === "/api/lookups")).toBe(true));
      expect(screen.queryByText("Related games")).not.toBeInTheDocument();
      cleanup();

      const byHand = fakeApi({ entries: [celeste], lookups: on, related });
      renderAt("/library/2");
      expect(await screen.findByText("Manage")).toBeInTheDocument();
      await waitFor(() => expect(byHand.requests.some((r) => r.path === "/api/lookups")).toBe(true));
      expect(screen.queryByText("Related games")).not.toBeInTheDocument();
      expect([...off.requests, ...byHand.requests].some((r) => r.path.includes("/related/"))).toBe(false);
    });
  });

  it("lets me add my own estimate when IGDB has none", async () => {
    const api = fakeApi({ entries: [celeste] });
    renderAt("/library/2");
    await userEvent.click(await screen.findByRole("button", { name: "Add" }));
    await userEvent.type(screen.getByLabelText("Estimated hours"), "8.5");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library/2", body: { customTtbMinutes: 510 } }));
    expect(await screen.findByText("8h 30m")).toBeInTheDocument();
  });

  it("shows Steam's hours as Played when they count, unless I entered more", async () => {
    const steam = { appId: 1, minutes: 600, counted: true };
    fakeApi({
      entries: [
        makeEntry({ id: 21, status: "playing", minutesPlayed: 600, minutesLogged: 60, steam, game: { title: "Hades" } }),
        makeEntry({ id: 22, status: "playing", minutesPlayed: 700, steam, game: { title: "Celeste" } }),
        makeEntry({ id: 23, status: "playing", minutesPlayed: 600, earlier: { minutes: 600, until: "2026-12-01" }, steam, game: { title: "Tunic" } }),
      ],
    });
    const router = renderAt("/library/21");
    expect(await screen.findByText("From Steam")).toBeInTheDocument();
    expect(screen.queryByText("On Steam")).not.toBeInTheDocument();
    // Hours from another platform can still be more than Steam's, so they can be added; Steam's own need no copying.
    await userEvent.click(await screen.findByRole("button", { name: /Played elsewhere/ }));
    expect(await screen.findByRole("dialog", { name: "Earlier playtime" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /From Steam/ })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await userEvent.keyboard("{Escape}");
    await router.navigate({ to: "/library/$entryId", params: { entryId: "22" } });
    expect(await screen.findByText("11h 40m")).toBeInTheDocument();
    expect(screen.getByText("On Steam")).toBeInTheDocument();
    expect(screen.queryByText("From Steam")).not.toBeInTheDocument();

    // The same number twice says nothing.
    await router.navigate({ to: "/library/$entryId", params: { entryId: "23" } });
    expect(await screen.findByRole("heading", { name: "Tunic" })).toBeInTheDocument();
    expect(screen.queryByText("On Steam")).not.toBeInTheDocument();
  });

  it("adds no time by itself to a session of a game Steam counts", async () => {
    const steam = { appId: 1, minutes: 600, counted: true };
    const api = fakeApi({ entries: [makeEntry({ id: 21, status: "playing", minutesPlayed: 600, steam, game: { title: "Hades" } })] });
    renderAt("/library/21");
    await userEvent.click(await screen.findByRole("button", { name: "Log session" }));
    const dialog = await screen.findByRole("dialog", { name: "Log session" });
    expect(within(dialog).getByText(/Your Steam hours already count/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Note"), "Got out");
    await userEvent.click(within(dialog).getByRole("button", { name: "Log session" }));
    await waitFor(() => expect(api.sessions).toHaveLength(1));
    expect(api.sessions[0]).toMatchObject({ note: "Got out", minutes: null });
  });

  it("backfills earlier playtime without logging a session", async () => {
    const gta = makeEntry({
      id: 9,
      status: "playing",
      minutesPlayed: 180,
      steam: { appId: 271590, minutes: 112 * 60, counted: false },
      game: { title: "Grand Theft Auto V" },
    });
    const api = fakeApi({
      entries: [gta],
      sessions: [
        {
          id: 1,
          entryId: 9,
          playedOn: "2026-12-19",
          minutes: 180,
          note: null,
          finished: false,
          fromSteam: false,
          game: { title: "Grand Theft Auto V", coverUrl: null },
        },
      ],
    });
    renderAt("/library/9");
    await userEvent.click(await screen.findByRole("button", { name: /Add earlier hours/ }));
    const dialog = await screen.findByRole("dialog", { name: "Earlier playtime" });
    // Steam's 112h, less the 3h already logged here.
    await userEvent.click(within(dialog).getByRole("button", { name: "From Steam: 109h" }));
    await userEvent.clear(within(dialog).getByRole("textbox", { name: "Hours played before ZETA" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Hours played before ZETA" }), "108");
    // Left blank: the server counts up to the day before the first logged session.
    expect(within(dialog).getByLabelText("Counted up to")).toHaveValue("");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PUT", path: "/api/library/9/earlier", body: { minutes: 108 * 60 } }));
    expect(await screen.findByText("108h earlier + 3h logged")).toBeInTheDocument();
    expect(await screen.findByText("111h")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit earlier playtime" })).toHaveTextContent(/Before ZETA/);
    expect(api.sessions).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Edit earlier playtime" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit earlier playtime" })).not.toBeInTheDocument());
    expect(screen.queryByText(/earlier \+/)).not.toBeInTheDocument();
  });

  it("says older sessions exist before Before ZETA only when there are some", async () => {
    const sessions = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        entryId: 11,
        playedOn: `2026-11-${String(i + 1).padStart(2, "0")}`,
        minutes: 60,
        note: null,
        finished: false,
        fromSteam: false,
        game: { title: "GTA", coverUrl: null },
      }));
    const gta = makeEntry({ id: 11, status: "playing", earlier: { minutes: 6480, until: "2026-10-31" }, game: { title: "GTA" } });
    fakeApi({ entries: [gta], sessions: sessions(10) });
    renderAt("/library/11");
    expect(await screen.findByRole("button", { name: "Edit earlier playtime" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Older sessions/ })).not.toBeInTheDocument();
    cleanup();
    fakeApi({ entries: [gta], sessions: sessions(11) });
    renderAt("/library/11");
    expect(await screen.findByRole("button", { name: /Older sessions/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Edit session/ })).toHaveLength(10);
  });

  it("offers no earlier hours for a wishlist game", async () => {
    fakeApi({ entries: [makeEntry({ id: 10, status: "wishlist", game: { title: "Silksong" } })] });
    renderAt("/library/10");
    expect(await screen.findByText("No sessions logged yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add earlier hours/ })).not.toBeInTheDocument();
  });

  it("changes status", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderAt("/library/3");
    await userEvent.click(await screen.findByRole("button", { name: "Change status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Playing/ }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library/3", body: { status: "playing" } }));
  });

  it("deletes a game after asking", async () => {
    const api = fakeApi({ entries: [{ ...tunic }] });
    const { router, queryClient } = renderApp("/library/3");
    queryClient.setQueryData(keys.discoverHidden, []);
    await userEvent.click(await screen.findByRole("button", { name: "Delete game" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Tunic?" });
    await settled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/library"));
    expect(api.entries).toHaveLength(0);
    // Its Discover hide went with it, so Settings asks for the list again.
    expect(queryClient.getQueryState(keys.discoverHidden)?.isInvalidated).toBe(true);
  });

  for (const kind of ["cover", "hero"] as const) {
    const name = kind === "cover" ? "cover" : "hero image";
    const Name = `${name[0]!.toUpperCase()}${name.slice(1)}`;
    const igdbArt = `/api/images/igdb-${kind}.png`;
    it(`uploads a custom ${name} with progress, confirms it, and removing it brings IGDB's back`, async () => {
      const api = fakeApi({
        entries: [makeEntry({ id: 4, game: { title: "Hollow Knight", source: "igdb", sourceId: "14593", [`${kind}Url`]: igdbArt } })],
      });
      const scrollTo = vi.fn();
      vi.stubGlobal("scrollTo", scrollTo);
      renderAt("/library/4");
      await userEvent.upload(await screen.findByLabelText(`${Name} file`), new File(["png"], "art.png", { type: "image/png" }));
      expect(await screen.findByText(`${Name} updated`)).toBeInTheDocument();
      expect(api.requests).toContainEqual({ method: "PUT", path: `/api/library/4/${kind}`, body: { name: "art.png" } });
      expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
      expect(document.querySelector(`img[src="${igdbArt}"]`)).toBeNull();

      await userEvent.click(await screen.findByRole("button", { name: `Remove custom ${name}` }));
      expect(await screen.findByText(`Custom ${name} removed`)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: `Remove custom ${name}` })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: `Change ${name}` })).toBeInTheDocument();
      expect(document.querySelector(`img[src="${igdbArt}"]`)).not.toBeNull();
    });
  }

  it("refuses an image over 10 MB without uploading it", async () => {
    const api = fakeApi({ entries: [makeEntry({ id: 6, game: { title: "Gris" } })] });
    renderAt("/library/6");
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    await userEvent.upload(await screen.findByLabelText("Cover file"), big);
    expect(await screen.findByRole("alert")).toHaveTextContent("Image is larger than 10 MB");
    expect(api.requests.some((r) => r.method === "PUT")).toBe(false);
  });

  it("restores IGDB art for IGDB games only", async () => {
    fakeApi({
      lookups: { configured: true, enabled: true, available: true },
      entries: [
        makeEntry({ id: 7, game: { title: "Hades", source: "igdb", sourceId: "113112", coverUrl: "/api/images/old.png" } }),
        makeEntry({ id: 8, game: { title: "Mine" } }),
      ],
    });
    vi.stubGlobal("scrollTo", vi.fn());
    renderAt("/library/7");
    await userEvent.click(await screen.findByRole("button", { name: "Restore IGDB art" }));
    expect(await screen.findByText("IGDB art restored")).toBeInTheDocument();
    expect(document.querySelector('img[src="/api/images/igdb-cover.png"]')).not.toBeNull();
    cleanup();
    renderAt("/library/8");
    expect(await screen.findByRole("button", { name: "Upload cover" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Restore IGDB art" })).not.toBeInTheDocument();
  });

  it("shows progress and Saving… while uploading", async () => {
    fakeApi({ entries: [makeEntry({ id: 5, game: { title: "Inside" } })] });
    vi.stubGlobal("scrollTo", vi.fn());
    // Hold the upload at its first progress report.
    let finish = () => {};
    vi.stubGlobal(
      "XMLHttpRequest",
      class {
        upload = { onprogress: null as ((e: object) => void) | null };
        open() {}
        abort() {}
        send() {
          this.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 });
          finish = () => this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
        }
      },
    );
    renderAt("/library/5");
    await userEvent.upload(await screen.findByLabelText("Cover file"), new File(["png"], "art.png", { type: "image/png" }));
    expect(await screen.findByText("Uploading cover… 40%")).toBeInTheDocument();
    expect(screen.getByText("Uploading cover", { selector: "[role=status]" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Uploading cover" })).toHaveAttribute("aria-valuenow", "40");
    expect(screen.getByRole("button", { name: "Upload cover" })).toBeDisabled();
    act(finish);
    expect(await screen.findByText("Saving cover…")).toBeInTheDocument();
  });

  it("says when a game doesn't exist", async () => {
    fakeApi();
    renderAt("/library/999");
    expect(await screen.findByText("Game not found")).toBeInTheDocument();
  });
});

describe("add game", () => {
  const hit = (igdbId: number, title: string) => ({ igdbId, title, releaseYear: 2019, platforms: [], coverUrl: null, inLibrary: null });
  const openAdd = async () => {
    await userEvent.click((await screen.findAllByRole("button", { name: "Add game" }))[0]!);
    return screen.findByRole("dialog");
  };

  it("adds by hand when lookups are off, and warns about duplicates", async () => {
    const api = fakeApi({ entries: [celeste] });
    renderAt("/library");
    await screen.findByRole("button", { name: /Celeste/ });
    const dialog = await openAdd();
    expect(await within(dialog).findByText(/Add an IGDB key in Settings/)).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText("Title"), "CELESTE");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    expect(await within(dialog).findByText("Possible duplicate")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Add anyway" }));
    await waitFor(() => expect(api.entries).toHaveLength(2));
    expect(api.requests.at(-2)?.body).toMatchObject({ source: "manual", title: "CELESTE", status: "backlog", force: true });
    expect(await screen.findByText("Added CELESTE")).toBeInTheDocument();
  });

  it("searches IGDB and adds a result", async () => {
    const api = fakeApi({
      lookups: { configured: true, enabled: true, available: true },
      searchResults: [
        { igdbId: 7, title: "Outer Wilds", releaseYear: 2019, platforms: ["PC", "PS4"], coverUrl: null, inLibrary: null },
        { igdbId: 8, title: "Hades", releaseYear: 2020, platforms: ["PC"], coverUrl: null, inLibrary: 1 },
      ],
    });
    renderAt("/");
    const dialog = await openAdd();
    await userEvent.type(await within(dialog).findByRole("searchbox"), "outer");
    const list = await within(dialog).findByRole("list", { name: "Search results" });
    expect(within(list).getByText("In library")).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("button", { name: /Outer Wilds/ }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Playing" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({ method: "POST", path: "/api/library", body: { source: "igdb", igdbId: 7, status: "playing", force: false } }),
    );
    expect(api.requests.some((r) => r.path === "/api/lookups/search")).toBe(true);
  });

  it("goes to adding by hand when lookups go off, also from a picked result and when a recheck fails", async () => {
    const api = fakeApi({ lookups: { configured: true, enabled: true, available: true }, searchResults: [hit(7, "Outer Wilds")] });
    const { queryClient } = renderApp("/library");
    await userEvent.click((await screen.findAllByRole("button", { name: "Add game" }))[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Add game" });
    await userEvent.type(await within(dialog).findByRole("searchbox"), "outer");
    await userEvent.click(await within(dialog).findByRole("button", { name: /Outer Wilds/ }));

    // Turned off on another device.
    api.lookups = { configured: true, enabled: false, available: false };
    await queryClient.invalidateQueries({ queryKey: keys.lookups, exact: true });
    expect(await screen.findByText("Game lookups are off, so search is unavailable.")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("outer");

    api.down = true;
    await queryClient.invalidateQueries({ queryKey: keys.lookups, exact: true });
    expect(queryClient.getQueryState(keys.lookups)?.status).toBe("error");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

    // On again: what I typed stays, and search is a step back.
    await userEvent.type(screen.getByLabelText("Title"), " wilds");
    api.down = false;
    api.lookups = { configured: true, enabled: true, available: true };
    await queryClient.invalidateQueries({ queryKey: keys.lookups, exact: true });
    const back = await screen.findByRole("button", { name: /Back(?!log)/ });
    expect(screen.getByLabelText("Title")).toHaveValue("outer wilds");
    await userEvent.click(back);
    expect(await screen.findByRole("searchbox")).toHaveValue("outer");
  });

  it("shows the IGDB key form only while lookups are on", async () => {
    fakeApi({ lookups: { configured: false, enabled: false, available: false } });
    renderAt("/settings");
    expect(await screen.findByText("Not set. Turn on game lookups to add one.")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Client ID/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Game lookups" }));
    expect(await screen.findByLabelText(/Client ID/i)).toBeInTheDocument();
  });

  it("keeps the search when I go back from a result, and as the title to add by hand", async () => {
    fakeApi({ lookups: { configured: true, enabled: true, available: true }, searchResults: [hit(7, "Outer Wilds")] });
    renderAt("/library");
    await userEvent.click((await screen.findAllByRole("button", { name: "Add game" }))[0]!);
    const dialog = await screen.findByRole("dialog", { name: "Add game" });
    await userEvent.type(await within(dialog).findByRole("searchbox"), "outer");
    await userEvent.click(await within(dialog).findByRole("button", { name: /Outer Wilds/ }));
    await userEvent.click(await within(dialog).findByRole("button", { name: /Back(?!log)/ }));
    expect(await within(dialog).findByRole("searchbox")).toHaveValue("outer");
    await userEvent.click(within(dialog).getByRole("button", { name: /by hand/i }));
    expect(await within(dialog).findByLabelText("Title")).toHaveValue("outer");
  });

  it("sends the yearly stats switch only for a game added as completed", async () => {
    const api = fakeApi({ lookups: { configured: true, enabled: true, available: true }, searchResults: [hit(7, "Outer Wilds"), hit(8, "Tunic")] });
    renderAt("/");
    const addAs = async (title: string, thenStatus?: string) => {
      const dialog = await openAdd();
      await userEvent.type(await within(dialog).findByRole("searchbox"), "game");
      await userEvent.click(await within(dialog).findByRole("button", { name: new RegExp(title) }));
      await userEvent.click(within(dialog).getByRole("button", { name: "Completed" }));
      await userEvent.click(within(dialog).getByRole("switch", { name: /Completed this year/ }));
      if (thenStatus) await userEvent.click(within(dialog).getByRole("button", { name: thenStatus }));
      await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
      expect(await screen.findByText(`Added ${title}`)).toBeInTheDocument();
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
    };
    await addAs("Outer Wilds");
    await addAs("Tunic", "Backlog");
    expect(api.requests.filter((r) => r.method === "POST" && r.path === "/api/library").map((r) => r.body)).toEqual([
      { source: "igdb", igdbId: 7, status: "completed", finishCounts: false, force: false },
      { source: "igdb", igdbId: 8, status: "backlog", force: false },
    ]);
  });

  it("takes hours already played when adding, except for the wishlist", async () => {
    const api = fakeApi();
    renderAt("/library");
    const dialog = await openAdd();
    await userEvent.type(within(dialog).getByLabelText("Title"), "Grand Theft Auto V");
    await userEvent.click(within(dialog).getByRole("button", { name: "Wishlist" }));
    expect(within(dialog).queryByLabelText(/Already played some/)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Playing" }));
    await userEvent.type(within(dialog).getByLabelText(/Already played some/), "108");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    await waitFor(() =>
      expect(api.requests.find((r) => r.method === "POST" && r.path === "/api/library")?.body).toMatchObject({ status: "playing", earlierMinutes: 108 * 60 }),
    );
  });

  it("picks the one platform I own", async () => {
    const api = fakeApi({
      lookups: { configured: true, enabled: true, available: true },
      settings: {
        theme: null,
        libraryView: "grid",
        platforms: ["PlayStation 4"],
        storefronts: [],
        discoverUnreleased: true,
        hideVersions: false,
        timeZone: "UTC",
      },
      searchResults: [{ igdbId: 7, title: "Outer Wilds", releaseYear: 2019, platforms: ["PC", "PlayStation 4"], coverUrl: null, inLibrary: null }],
    });
    renderAt("/");
    const dialog = await openAdd();
    await userEvent.type(await within(dialog).findByRole("searchbox"), "outer");
    await userEvent.click(await within(dialog).findByRole("button", { name: /Outer Wilds/ }));
    await userEvent.type(within(dialog).getByLabelText("Store or format (optional)"), "Steam");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual(
        expect.objectContaining({ method: "POST", path: "/api/library", body: expect.objectContaining({ platform: "PlayStation 4", storefront: "Steam" }) }),
      ),
    );
  });

  const settings = {
    theme: null,
    libraryView: "grid",
    platforms: ["PlayStation 4"],
    storefronts: ["GOG", "Humble"],
    discoverUnreleased: true,
    hideVersions: false,
    timeZone: "UTC",
  } as const;

  it("offers the common stores to tap before I pick mine", async () => {
    const api = fakeApi();
    renderAt("/library");
    const dialog = await openAdd();
    await userEvent.type(within(dialog).getByLabelText("Title"), "Tunic");
    const stores = await within(dialog).findByRole("group", { name: "Stores and formats" });
    await userEvent.click(within(stores).getByRole("button", { name: "Physical" }));
    expect(within(dialog).getByLabelText("Store or format (optional)")).toHaveValue("Physical");
    // A second tap clears it; another store replaces it.
    await userEvent.click(within(stores).getByRole("button", { name: "Physical" }));
    expect(within(dialog).getByLabelText("Store or format (optional)")).toHaveValue("");
    await userEvent.click(within(stores).getByRole("button", { name: "Physical" }));
    await userEvent.click(within(stores).getByRole("button", { name: "Steam" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    await waitFor(() => expect(api.requests.find((r) => r.method === "POST" && r.path === "/api/library")?.body).toMatchObject({ storefront: "Steam" }));
  });

  it("offers only my stores and platforms once picked in Settings", async () => {
    fakeApi({ settings: { ...settings, platforms: [...settings.platforms], storefronts: [...settings.storefronts] } });
    renderAt("/library");
    const dialog = await openAdd();
    const stores = await within(dialog).findByRole("group", { name: "Stores and formats" });
    expect(
      within(stores)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["GOG", "Humble"]);
    await userEvent.click(within(dialog).getByRole("button", { name: "PlayStation 4" }));
    expect(within(dialog).getByLabelText("Platform")).toHaveValue("PlayStation 4");

    // Other spellings light up the same chip.
    await userEvent.clear(within(dialog).getByLabelText("Platform"));
    await userEvent.type(within(dialog).getByLabelText("Platform"), "ps4");
    expect(within(dialog).getByRole("button", { name: "PlayStation 4" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(within(dialog).getByLabelText("Store or format (optional)"), "gog");
    expect(within(stores).getByRole("button", { name: "GOG" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("library filters", () => {
  it("validates search params", () => {
    expect(validateLibrarySearch({ status: "bogus", sort: "title", view: "list", q: "  " })).toEqual({
      status: undefined,
      q: undefined,
      sort: "title",
      platform: undefined,
      view: "list",
    });
  });

  it("sorts and filters", () => {
    const list = [hades, celeste, tunic];
    expect(filterLibrary(list, { sort: "title" }).map((e) => e.game.title)).toEqual(["Celeste", "Hades", "Tunic"]);
    expect(filterLibrary(list, { platform: "PC" }).map((e) => e.id)).toEqual([3, 2]);
    expect(filterLibrary(list, { q: "HAD" }).map((e) => e.id)).toEqual([1]);
  });
});

describe("about", () => {
  const about = async () => within((await screen.findByRole("heading", { name: "About" })).closest("section")!);

  it("shows the studio, exact release date and game modes", async () => {
    const game = { ...hades.game, releasedOn: "2020-09-17", studios: ["Supergiant Games"], gameModes: ["Single player", "Co-operative"] };
    fakeApi({ entries: [{ ...hades, game }] });
    renderAt("/library/1");
    const section = await about();
    expect(section.getByText("Studio").nextSibling).toHaveTextContent("Supergiant Games");
    expect(section.getByText("Release date").nextSibling).toHaveTextContent("Sep 17, 2020");
    expect(section.getByText("Game modes").nextSibling).toHaveTextContent("Single player, Co-operative");
  });

  it("shows just the year when the day isn't known, and leaves out what's missing", async () => {
    fakeApi({ entries: [hades] });
    renderAt("/library/1");
    const section = await about();
    expect(section.getByText("Release date").nextSibling).toHaveTextContent(/^2020$/);
    expect(section.queryByText(/Studio|Game modes/)).not.toBeInTheDocument();
  });
});

describe("ratings", () => {
  const show = (ratings: GameRatings) => {
    fakeApi({ entries: [{ ...hades, game: { ...hades.game, ratings } }] });
    renderAt("/library/1");
  };

  it("shows critics and players, each with how many rated it", async () => {
    show({ critics: { score: 93, count: 61 }, players: { score: 88, count: 1734 } });
    const section = within(await screen.findByRole("region", { name: "Ratings" }));
    expect(section.getByText("Critics").nextSibling).toHaveTextContent("93 out of 100, 61 reviews");
    expect(section.getByText("Players").nextSibling).toHaveTextContent("88 out of 100, 1,734 ratings");
  });

  it("says so when only one side has rated it", async () => {
    show({ critics: null, players: { score: 70, count: 1 } });
    const section = within(await screen.findByRole("region", { name: "Ratings" }));
    expect(section.getByText("Critics").nextSibling).toHaveTextContent("No reviews yet");
    expect(section.getByText("1 rating")).toBeInTheDocument();
  });

  it("greys a score made of fewer than 5", async () => {
    show({ critics: { score: 91, count: 4 }, players: { score: 72, count: 5 } });
    const section = within(await screen.findByRole("region", { name: "Ratings" }));
    expect(section.getByText("91")).toHaveClass("text-muted");
    expect(section.getByText("72")).not.toHaveClass("text-muted");
  });

  it("is left out when nobody has", async () => {
    show({ critics: null, players: null });
    await screen.findByRole("region", { name: "Time to beat" });
    expect(screen.queryByRole("region", { name: "Ratings" })).not.toBeInTheDocument();
  });
});
