import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DiscoverPick, DiscoverState } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { updatedLabel } from "../routes/DiscoverPage.tsx";
import { createAppRouter, createQueryClient } from "../router.tsx";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";

function renderAt(path: string) {
  const queryClient = createQueryClient({ retry: false });
  const router = createAppRouter({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) });
  render(<App router={router} queryClient={queryClient} />);
  return router;
}

afterEach(() => vi.unstubAllGlobals());

const pick = (over: Partial<DiscoverPick> & Pick<DiscoverPick, "key" | "title" | "why">): DiscoverPick => ({
  igdbId: null, entryId: null, releaseYear: 2024, coverUrl: null, genres: [], summary: null, comingSoon: false, ...over,
});

const tunic = makeEntry({ id: 2, status: "backlog", game: { title: "Tunic" } });

const full: DiscoverState = {
  rows: [
    { id: "backlog", title: "From your backlog", picks: [pick({ key: "entry:2", entryId: 2, title: "Tunic", why: "About 12 hours to beat" })] },
    {
      id: "loved",
      title: "Because you loved…",
      picks: [pick({ key: "igdb:201", igdbId: 201, title: "Dead Cells", why: "Because you rated Hades 5 stars", genres: ["Roguelike", "Platform"], summary: "Roguelite metroidvania." })],
    },
    { id: "series", title: "Series and studios", picks: [pick({ key: "igdb:300", igdbId: 300, title: "Hades III", why: "More in the Hades series", comingSoon: true })] },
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

  it("queues a backlog pick", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const backlog = await screen.findByRole("region", { name: "From your backlog" });
    await userEvent.click(within(backlog).getByRole("button", { name: "Up next" }));
    expect(await screen.findByText("Added Tunic to Up next")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/up-next", body: { entryId: 2 } });
  });

  it("opens a new game's details and hides it with a genre reason", async () => {
    const api = fakeApi({ entries: [tunic], discover: full });
    renderAt("/discover");
    const loved = await screen.findByRole("region", { name: "Because you loved…" });
    await userEvent.click(within(loved).getByRole("button", { name: /^Dead Cells/ }));
    const sheet = await screen.findByRole("dialog", { name: "Dead Cells" });
    expect(within(sheet).getByText("Roguelite metroidvania.")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Hide" }));

    const hide = await screen.findByRole("dialog", { name: "Hide Dead Cells?" });
    await userEvent.click(within(hide).getByRole("radio", { name: /Not into Roguelike/ }));
    await userEvent.click(within(hide).getByRole("button", { name: "Hide" }));
    expect(await screen.findByText("Hid Dead Cells")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "POST", path: "/api/discover/hidden", body: { key: "igdb:201", reason: "genre", genre: "Roguelike" } });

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

  it("lists hidden picks in Settings, restores them, and saves the unreleased switch", async () => {
    const api = fakeApi({
      hidden: [{ key: "igdb:9", title: "Doom", reason: "genre", genre: "Shooter", hiddenAt: "2026-12-19T09:00:00.000Z" }],
    });
    renderAt("/settings");
    expect(await screen.findByText("Not into Shooter")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Show unreleased games in Discover" }));
    await waitFor(() => expect(api.settings.discoverUnreleased).toBe(false));
    await userEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Nothing hidden.")).toBeInTheDocument();
  });

  it("labels how old the picks are", () => {
    const now = Date.parse("2026-12-19T12:00:00Z");
    expect(updatedLabel("2026-12-19T11:59:40Z", now)).toBe("Updated just now");
    expect(updatedLabel("2026-12-19T11:30:00Z", now)).toBe("Updated 30 min ago");
    expect(updatedLabel("2026-12-17T12:00:00Z", now)).toBe("Updated 2 days ago");
  });
});
