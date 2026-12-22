import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { localIsoDate, type PlaySession } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { createAppRouter, createQueryClient } from "../router.tsx";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";

function renderAt(path: string) {
  const queryClient = createQueryClient({ retry: false });
  const router = createAppRouter({ queryClient, history: createMemoryHistory({ initialEntries: [path] }) });
  render(<App router={router} queryClient={queryClient} />);
  return router;
}

afterEach(() => vi.unstubAllGlobals());

const hades = makeEntry({
  id: 1,
  status: "playing",
  platforms: ["Switch"],
  minutesPlayed: 750,
  startedOn: "2026-12-01",
  game: { title: "Hades", timeToBeat: { rushed: 1200, normal: 1500, complete: 3600 } },
});
const tunic = makeEntry({ id: 2, status: "backlog", upNextPosition: 1, game: { title: "Tunic", timeToBeat: { rushed: null, normal: 720, complete: null } } });
const celeste = makeEntry({ id: 3, status: "backlog", upNextPosition: 2, customTtbMinutes: 600, game: { title: "Celeste" } });
const inside = makeEntry({ id: 4, status: "paused", game: { title: "Inside" } });
const session = (over: Partial<PlaySession>): PlaySession => ({
  id: 1, entryId: 1, playedOn: localIsoDate(), minutes: 60, note: null, finished: false, game: { title: "Hades", coverUrl: null }, ...over,
});

describe("home", () => {
  it("shows now playing, up next, recent sessions and stats", async () => {
    fakeApi({ entries: [hades, tunic, celeste, inside], sessions: [session({ id: 7, minutes: 90, note: "Beat Hydra" })] });
    renderAt("/");
    const hero = await screen.findByRole("region", { name: "Now playing" });
    expect(within(hero).getByRole("heading", { name: "Hades" })).toBeInTheDocument();
    expect(within(hero).getByText(/~25h to beat/)).toBeInTheDocument();
    expect(within(hero).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");

    const strip = screen.getByRole("region", { name: "Up next" });
    expect(within(strip).getByRole("button", { name: "Start Tunic" })).toBeInTheDocument();

    const recent = screen.getByRole("region", { name: "Recent sessions" });
    expect(await within(recent).findByText(/Beat Hydra/)).toBeInTheDocument();
    const stats = screen.getByRole("region", { name: "Quick stats" });
    expect(await within(stats).findByText("1h 30m")).toBeInTheDocument();
  });

  it("welcomes a new user with an add button", async () => {
    fakeApi();
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Add a game" }));
    expect(await screen.findByRole("dialog", { name: /Add game/ })).toBeInTheDocument();
  });

  it("logs a session from the hero and can mark the game finished", async () => {
    const api = fakeApi({ entries: [hades] });
    renderAt("/");
    const hero = await screen.findByRole("region", { name: "Now playing" });
    await userEvent.click(within(hero).getByRole("button", { name: "Log session" }));
    const sheet = await screen.findByRole("dialog", { name: "Log session" });
    await userEvent.click(within(sheet).getByRole("button", { name: /More time/ }));
    await userEvent.type(within(sheet).getByRole("textbox"), "Final boss");
    await userEvent.click(within(sheet).getByRole("checkbox"));
    await userEvent.click(within(sheet).getByRole("button", { name: "Log session" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({
        method: "POST",
        path: "/api/library/1/sessions",
        body: { playedOn: localIsoDate(), minutes: 75, note: "Final boss", finished: true },
      }),
    );
    expect(await screen.findByText("Marked Hades completed")).toBeInTheDocument();
  });

  it("starts the next game from the Up next strip", async () => {
    const api = fakeApi({ entries: [tunic, celeste] });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Start Tunic" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library/2", body: { status: "playing" } }));
    const hero = await screen.findByRole("region", { name: "Now playing" });
    expect(await within(hero).findByRole("heading", { name: "Tunic" })).toBeInTheDocument();
  });
});

describe("up next", () => {
  it("lists the queue in order with time to beat, and reorders with arrows", async () => {
    const api = fakeApi({ entries: [hades, tunic, celeste, inside] });
    renderAt("/up-next");
    const list = await screen.findByRole("list", { name: "Up next" });
    const items = within(list).getAllByRole("listitem");
    expect(items.map((li) => within(li).getByText(/^(Tunic|Celeste)$/).textContent)).toEqual(["Tunic", "Celeste"]);
    expect(within(items[0]!).getByText(/~12h to beat/)).toBeInTheDocument();
    expect(within(items[1]!).getByText(/~10h to beat \(your est.\)/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Move Celeste up" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PUT", path: "/api/up-next", body: { ids: [3, 2] } }));
    await waitFor(() => expect(within(within(list).getAllByRole("listitem")[0]!).getByText("Celeste")).toBeInTheDocument());
  });

  it("adds from the backlog and removes", async () => {
    const api = fakeApi({ entries: [hades, tunic, inside] });
    renderAt("/up-next");
    await userEvent.click(await screen.findByRole("button", { name: "Add from backlog" }));
    const sheet = await screen.findByRole("dialog", { name: "Add to Up next" });
    expect(within(sheet).queryByText("Hades")).not.toBeInTheDocument();
    expect(within(sheet).queryByText("Tunic")).not.toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /Inside/ }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "POST", path: "/api/up-next", body: { entryId: 4 } }));
    expect(await within(sheet).findByText("Added")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(await screen.findByRole("button", { name: "Remove Tunic from Up next" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "DELETE", path: "/api/up-next/2" }));
  });

  it("nudges when the queue gets long", async () => {
    const many = Array.from({ length: 8 }, (_, i) => makeEntry({ id: 10 + i, upNextPosition: i + 1 }));
    fakeApi({ entries: many });
    renderAt("/up-next");
    expect(await screen.findByText("8 games in Up next")).toBeInTheDocument();
  });

  it("offers no Up next button for finished games", async () => {
    fakeApi({ entries: [makeEntry({ id: 9, status: "completed", game: { title: "Done" } })] });
    renderAt("/library/9");
    expect(await screen.findByRole("heading", { name: "Done" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to Up next" })).not.toBeInTheDocument();
  });

  it("says so when adding from the game page fails", async () => {
    const api = fakeApi({ entries: [inside] });
    renderAt("/library/4");
    const button = await screen.findByRole("button", { name: "Add to Up next" });
    api.entries[0]!.status = "completed"; // changed in another tab
    await userEvent.click(button);
    expect(await screen.findByText("Couldn't update Up next: Can't queue this game")).toBeInTheDocument();
  });

  it("adds to and leaves Up next from the game page", async () => {
    const api = fakeApi({ entries: [inside, tunic] });
    renderAt("/library/4");
    await userEvent.click(await screen.findByRole("button", { name: "Add to Up next" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "POST", path: "/api/up-next", body: { entryId: 4 } }));
    await userEvent.click(await screen.findByRole("button", { name: /#2 in Up next/ }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "DELETE", path: "/api/up-next/4" }));
  });
});

describe("play log", () => {
  const sessions = [
    session({ id: 1, entryId: 1, playedOn: "2026-12-10", minutes: 60 }),
    session({ id: 2, entryId: 2, playedOn: "2026-12-12", minutes: 30, note: "Fox time", game: { title: "Tunic", coverUrl: null } }),
  ];

  it("shows a timeline, filters by game, and edits a session", async () => {
    const api = fakeApi({ entries: [hades, tunic], sessions });
    const router = renderAt("/log");
    expect(await screen.findByText(/Fox time/)).toBeInTheDocument();
    expect(screen.getByText("Hades")).toBeInTheDocument();

    await router.navigate({ to: "/log", search: { game: 1 } });
    await waitFor(() => expect(screen.queryByText(/Fox time/)).not.toBeInTheDocument());

    await userEvent.click(await screen.findByRole("button", { name: /Hades/ }));
    const sheet = await screen.findByRole("dialog", { name: "Edit session" });
    await userEvent.click(within(sheet).getByRole("button", { name: /Less time/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/sessions/1", body: { playedOn: "2026-12-10", minutes: 45, note: null, finished: false } }),
    );
  });

  it("shows an error, not an empty log, when loading fails", async () => {
    fakeApi({ entries: [hades], sessions });
    renderAt("/log?game=999");
    expect(await screen.findByText("Couldn't load the play log")).toBeInTheDocument();
    expect(screen.queryByText("No sessions yet")).not.toBeInTheDocument();
  });

  it("pages with Show more, and leaves out a day's total until the day is fully loaded", async () => {
    const many = Array.from({ length: 51 }, (_, i) => session({ id: 100 + i, playedOn: "2026-12-01", minutes: 10 }));
    const api = fakeApi({ entries: [hades], sessions: many });
    renderAt("/log");
    const day = await screen.findByRole("region", { name: "Dec 1, 2026" });
    expect(within(day).getAllByRole("listitem")).toHaveLength(50);
    expect(within(day).queryByText("8h 20m")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(within(day).getAllByRole("listitem")).toHaveLength(51));
    expect(within(day).getByText("8h 30m")).toBeInTheDocument();
    expect(api.requests.map((r) => r.path)).toContain("/api/sessions");
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("deletes a session", async () => {
    const api = fakeApi({ entries: [hades, tunic], sessions });
    renderAt("/log");
    await userEvent.click(await screen.findByRole("button", { name: /Tunic/ }));
    const sheet = await screen.findByRole("dialog", { name: "Edit session" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "DELETE", path: "/api/sessions/2" }));
    await waitFor(() => expect(screen.queryByText(/Fox time/)).not.toBeInTheDocument());
  });

  it("picks a game when logging from the log page", async () => {
    fakeApi({ entries: [hades, tunic] });
    renderAt("/log");
    await userEvent.click(await screen.findByRole("button", { name: "Log session" }));
    const sheet = await screen.findByRole("dialog", { name: "Log session" });
    expect(within(sheet).getByRole("combobox", { name: "Game" })).toBeInTheDocument();
    expect(within(sheet).getByRole("button", { name: "Log session" })).toBeDisabled();
  });
});

describe("finished this year", () => {
  const today = localIsoDate();
  const year = today.slice(0, 4);
  const stat = async (n: number) => {
    const stats = await screen.findByRole("region", { name: "Quick stats" });
    await waitFor(() => expect(within(stats).getByText(`Finished in ${year}`).parentElement).toHaveTextContent(`${n}Finished in ${year}`));
  };

  it("leaves a just completed game out from the toast", async () => {
    const api = fakeApi({ entries: [hades] });
    const router = renderAt("/library/1");
    await userEvent.click(await screen.findByRole("button", { name: "Change status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Completed/ }));
    expect(await screen.findByText("Marked Hades completed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Don't count" }));
    expect(await screen.findByText(`Not counted in “Finished in ${year}”`)).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library", body: { ids: [1], finishCounts: false } });
    expect(await screen.findByText("Not in yearly total")).toBeInTheDocument();
    await router.navigate({ to: "/" });
    await stat(0);
  });

  const logFinish = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Log session" }));
    const sheet = await screen.findByRole("dialog", { name: "Log session" });
    await userEvent.click(within(sheet).getByRole("checkbox"));
    await userEvent.click(within(sheet).getByRole("button", { name: "Log session" }));
    expect(await screen.findByText("Marked Hades completed")).toBeInTheDocument();
    await waitFor(() => expect(sheet).not.toBeInTheDocument());
  };

  it("counts a logged finish if the toast is ignored", async () => {
    fakeApi({ entries: [hades] });
    const router = renderAt("/library/1");
    await logFinish();
    expect(screen.getByRole("button", { name: "Don't count" })).toBeInTheDocument();
    await router.navigate({ to: "/" });
    await stat(1);
  });

  it("leaves a logged finish out, after the sheet is gone", async () => {
    const api = fakeApi({ entries: [hades] });
    const router = renderAt("/library/1");
    await logFinish();
    await userEvent.click(screen.getByRole("button", { name: "Don't count" }));
    expect(await screen.findByText(`Not counted in “Finished in ${year}”`)).toBeInTheDocument();
    expect(api.entries[0]!.finishCounts).toBe(false);
    await router.navigate({ to: "/" });
    await stat(0);
  });

  it("doesn't offer it when the game already counted this year", async () => {
    fakeApi({ entries: [{ ...hades, status: "completed", finishedOn: today }] });
    renderAt("/library/1");
    await logFinish();
    expect(screen.queryByRole("button", { name: "Don't count" })).not.toBeInTheDocument();
  });

  it("doesn't offer it for a finish in another year", async () => {
    fakeApi({ entries: [makeEntry({ id: 9, status: "playing", finishedOn: "2020-05-01", game: { title: "Doom" } })] });
    renderAt("/library/9");
    await userEvent.click(await screen.findByRole("button", { name: "Change status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Completed/ }));
    expect(await screen.findByText("Marked Doom completed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Don't count" })).not.toBeInTheDocument();
  });

  it("covers only the newly completed games of a bulk change", async () => {
    const done = makeEntry({ id: 8, status: "completed", finishedOn: today, game: { title: "Braid" } });
    const api = fakeApi({ entries: [tunic, celeste, done] });
    renderAt("/library");
    await userEvent.click(await screen.findByRole("button", { name: "Select games" }));
    for (const name of [/Tunic/, /Celeste/, /Braid/]) await userEvent.click(screen.getByRole("button", { name }));
    await userEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: /status/i }));
    await userEvent.click(await screen.findByRole("radio", { name: /Completed/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Don't count" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library", body: { ids: [2, 3], finishCounts: false } }),
    );
  });

  it("changes it later in Edit details", async () => {
    const api = fakeApi({ entries: [makeEntry({ id: 8, status: "completed", finishedOn: today, finishCounts: false, game: { title: "Braid" } })] });
    renderAt("/library/8");
    expect(await screen.findByText("Not in yearly total")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit details" }));
    const box = await screen.findByRole("checkbox", { name: "Count in yearly finished total" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByText("Not in yearly total")).not.toBeInTheDocument());
    expect(api.entries[0]!.finishCounts).toBe(true);
  });
});
