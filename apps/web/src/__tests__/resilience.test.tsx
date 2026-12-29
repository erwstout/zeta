import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LibraryEntry } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys } from "../lib/api.ts";
import { reachingFetch } from "../lib/reach.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderApp } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const tunic = makeEntry({ id: 1, status: "backlog", upNextPosition: 1, game: { title: "Tunic" } });
const celeste = makeEntry({ id: 2, status: "backlog", upNextPosition: 2, game: { title: "Celeste" } });

/** Reloads everything while the server is down, like coming back to the tab before the Wi-Fi does. */
async function failedReload(api: ReturnType<typeof fakeApi>, queryClient: ReturnType<typeof renderApp>["queryClient"]) {
  api.down = true;
  await act(async () => {
    await queryClient.invalidateQueries();
    // React Query tells the screen on the next tick.
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(
    queryClient
      .getQueryCache()
      .getAll()
      .some((q) => q.state.status === "error"),
  ).toBe(true);
}

describe("when a reload fails", () => {
  it("keeps the game page and the notes being typed", async () => {
    const api = fakeApi({ entries: [tunic] });
    const { queryClient } = renderApp("/library/1");
    await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Check the well");
    await failedReload(api, queryClient);
    expect(screen.queryByText("Game not found")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
  });

  it.each([
    ["/", "Start Tunic"],
    ["/library", /Tunic/],
    ["/up-next", "Move Tunic down"],
  ])("keeps the games on %s", async (path, name) => {
    const api = fakeApi({ entries: [tunic, celeste] });
    const { queryClient } = renderApp(path);
    await screen.findByRole("button", { name });
    await failedReload(api, queryClient);
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
  });
});

describe("when a save gets no answer", () => {
  it("reloads later, since it may have been saved", async () => {
    const api = fakeApi({ entries: [tunic] });
    const { queryClient } = renderApp("/library");
    await screen.findByRole("button", { name: /Tunic/ });
    api.down = true;
    const save = queryClient.getMutationCache().build(queryClient, { mutationFn: () => reachingFetch("/api/library", { method: "POST" }) });
    await expect(save.execute(undefined)).rejects.toThrow(/may have gone through/);
    expect(queryClient.getQueryState(keys.library)?.isInvalidated).toBe(true);
  });
});

describe("when the first load fails", () => {
  it.each([
    ["/", "Couldn't load your library"],
    ["/library", "Couldn't load your library"],
    ["/up-next", "Couldn't load Up next"],
    ["/log", "Couldn't load the play log"],
    ["/stats", "Couldn't load your stats"],
    ["/library/1", "Couldn't load this game"],
    ["/import/1", "Couldn't load this import"],
  ])("says so on %s, and tries again", async (path, title) => {
    const api = fakeApi({ entries: [tunic] });
    api.down = true;
    renderApp(path);
    expect(await screen.findByText(title)).toBeInTheDocument();
    api.down = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument());
  });

  it("says so in the log sheet's game picker, and tries again", async () => {
    const api = fakeApi({ entries: [tunic] });
    api.down = true;
    renderApp("/log");
    const log = (await screen.findAllByRole("button", { name: "Log session" }))[0]!;
    await userEvent.click(log);
    const sheet = within(await screen.findByRole("dialog", { name: "Log session" }));
    const retry = await sheet.findByRole("button", { name: "Try again" }, { timeout: 4000 });
    expect(sheet.queryByText("Your library is empty")).not.toBeInTheDocument();
    api.down = false;
    await userEvent.click(retry);
    expect(await sheet.findByRole("combobox", { name: "Game" })).toBeInTheDocument();
  });

  it.each(["/library/99", "/library/nope", "/import/99", "/import/nope"])("says not found on %s", async (path) => {
    fakeApi({ entries: [tunic] });
    renderApp(path);
    expect(await screen.findByText(/not found/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(document.title).toMatch(/not found/i);
  });
});

describe("failed saves", () => {
  it("drops the error when the notes are discarded", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderApp("/library/1");
    const notes = await screen.findByRole("textbox", { name: "Notes" });
    await userEvent.type(notes, "Check the well");
    api.down = true;
    await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
    await screen.findByText("Couldn't save your notes");
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    await userEvent.type(notes, "New text");
    expect(screen.queryByText("Couldn't save your notes")).not.toBeInTheDocument();
  });

  it("says when notes aren't saved, and keeps them", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderApp("/library/1");
    await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Check the well");
    api.down = true;
    await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
    expect(await screen.findByText("Couldn't save your notes")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
  });

  it("says when a game can't be started from Home", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderApp("/");
    const start = await screen.findByRole("button", { name: "Start Tunic" });
    api.down = true;
    await userEvent.click(start);
    expect(await screen.findByText(/Couldn't start Tunic/)).toBeInTheDocument();
  });
});

describe("keeping cached lists in step", () => {
  it("forgets filtered Discover results when lookups go off", async () => {
    fakeApi({ lookups: { enabled: true, configured: true, available: true } });
    const { queryClient } = renderApp("/settings");
    queryClient.setQueryData(["discover", "browse", "x"], {});
    await userEvent.click(await screen.findByRole("switch", { name: "Game lookups" }));
    // Dropped, not just reloaded: what came from IGDB must not show once more.
    await waitFor(() => expect(queryClient.getQueryState(["discover", "browse", "x"])).toBeUndefined());
  });

  it("moves the queue up when a game leaves it from its page", async () => {
    fakeApi({ entries: [tunic, celeste] });
    const { router, queryClient } = renderApp("/up-next");
    await screen.findByRole("button", { name: "Move Tunic down" });
    await act(() => router.navigate({ to: "/library/$entryId", params: { entryId: "1" } }));
    await userEvent.click(await screen.findByRole("button", { name: "Change status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Playing/ }));
    await act(() => router.navigate({ to: "/up-next" }));
    await waitFor(() => {
      const list = queryClient.getQueryData<LibraryEntry[]>(keys.library);
      expect(list?.map((e) => [e.game.title, e.upNextPosition])).toEqual([
        ["Tunic", null],
        ["Celeste", 1],
      ]);
    });
  });

  it("forgets search results after adding a pick from Discover", async () => {
    fakeApi({
      discover: {
        rows: [
          {
            id: "loved",
            title: "Because you loved Tunic",
            picks: [
              {
                key: "igdb:7",
                igdbId: 7,
                entryId: null,
                title: "Death's Door",
                releaseYear: 2021,
                coverUrl: null,
                heroUrl: null,
                genres: [],
                summary: null,
                why: "Like Tunic",
                comingSoon: false,
              },
            ],
          },
        ],
        refreshedAt: "2026-12-19T08:00:00.000Z",
        refreshing: false,
        error: null,
        lookups: true,
        rated: 5,
        ratedNeeded: 5,
      },
    });
    const { queryClient } = renderApp("/discover");
    queryClient.setQueryData(["lookups", "search", "door"], []);
    await userEvent.click(within(await screen.findByRole("article", { name: "Death's Door" })).getByRole("button", { name: "Add" }));
    await screen.findByText(/Added Death's Door/);
    expect(queryClient.getQueryState(["lookups", "search", "door"])?.isInvalidated).toBe(true);
  });
});

describe("theme", () => {
  it("colors the page behind the app too", async () => {
    fakeApi({
      settings: {
        theme: { color: { bg: "#ffffff" }, scheme: "light" },
        libraryView: "grid",
        platforms: [],
        storefronts: [],
        discoverUnreleased: true,
        hideVersions: false,
        timeZone: "UTC",
      },
    });
    renderApp("/");
    await screen.findByText("Welcome to ZETA");
    await waitFor(() => expect(document.documentElement.style.getPropertyValue("--zeta-color-bg")).toBe("#ffffff"));
  });

  it("starts with the theme this browser showed last, then follows the saved one", async () => {
    localStorage.setItem("zeta-theme", JSON.stringify({ base: "cartridge" }));
    fakeApi();
    renderApp("/");
    expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Cartridge");
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "ZETA Default"));
    expect(localStorage.getItem("zeta-theme")).toBeNull();
  });

  it.each(["{", "7", "null"])("starts with the default when what it remembers is broken: %s", (saved) => {
    localStorage.setItem("zeta-theme", saved);
    fakeApi();
    renderApp("/");
    expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "ZETA Default");
  });
});
