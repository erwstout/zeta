import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { localIsoDate, type PlaySession } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDate } from "../lib/format.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderAt, settled } from "../test/renderAt.tsx";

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
  id: 1,
  entryId: 1,
  playedOn: localIsoDate(),
  minutes: 60,
  note: null,
  finished: false,
  fromSteam: false,
  game: { title: "Hades", coverUrl: null },
  ...over,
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
    const moment = await screen.findByRole("dialog", { name: "Hades Finished" });
    await settled();
    await userEvent.click(within(moment).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(moment).not.toBeInTheDocument());
  });

  it("just says so when the game was already finished", async () => {
    fakeApi({ entries: [makeEntry({ id: 8, status: "completed", game: { title: "Braid" } })] });
    renderAt("/library/8");
    await userEvent.click(await screen.findByRole("button", { name: "Log session" }));
    const sheet = await screen.findByRole("dialog", { name: "Log session" });
    await userEvent.click(within(sheet).getByRole("checkbox"));
    await userEvent.click(within(sheet).getByRole("button", { name: "Log session" }));
    expect(await screen.findByText("Marked Braid completed")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Braid Finished" })).not.toBeInTheDocument();
  });

  it("doesn't celebrate again when an old finish is edited during a replay", async () => {
    fakeApi({ entries: [hades], sessions: [session({ id: 7, finished: true, note: "Frist clear" })] });
    renderAt("/library/1");
    await userEvent.click(await screen.findByRole("button", { name: /^Edit session on/ }));
    const sheet = await screen.findByRole("dialog", { name: "Edit session" });
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Session updated")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Hades Finished" })).not.toBeInTheDocument();
  });

  it("celebrates a game set to Completed on its page", async () => {
    fakeApi({ entries: [hades] });
    renderAt("/library/1");
    await userEvent.click(await screen.findByRole("button", { name: "Change status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Completed/ }));
    expect(await screen.findByRole("dialog", { name: "Hades Finished" })).toBeInTheDocument();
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

  it("puts a removed game back in its place with Undo", async () => {
    const api = fakeApi({ entries: [tunic, celeste] });
    renderAt("/up-next");
    await userEvent.click(await screen.findByRole("button", { name: "Remove Tunic from Up next" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Tunic from Up next" })).not.toBeInTheDocument());
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Remove Tunic from Up next" })).toBeInTheDocument();
    expect(api.entries.map((e) => e.upNextPosition)).toEqual([1, 2]);
  });

  it("offers Undo for the last game too", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderAt("/up-next");
    await userEvent.click(await screen.findByRole("button", { name: "Remove Tunic from Up next" }));
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Remove Tunic from Up next" })).toBeInTheDocument();
    expect(api.entries[0]!.upNextPosition).toBe(1);
  });

  it("keeps an order I made after removing a game when I undo that", async () => {
    const third = makeEntry({ id: 5, upNextPosition: 3, game: { title: "Braid" } });
    const api = fakeApi({ entries: [tunic, celeste, third] });
    renderAt("/up-next");
    await userEvent.click(await screen.findByRole("button", { name: "Remove Tunic from Up next" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    await userEvent.click(screen.getByRole("button", { name: "Move Braid up" }));
    await waitFor(() => expect(api.requests).toContainEqual({ method: "PUT", path: "/api/up-next", body: { ids: [5, 3] } }));
    await userEvent.click(undo);
    await screen.findByRole("button", { name: "Remove Tunic from Up next" });
    expect(api.entries.map((e) => [e.game.title, e.upNextPosition])).toEqual([
      ["Tunic", 3],
      ["Celeste", 2],
      ["Braid", 1],
    ]);
  });

  it("ignores the second tap of a double tap on Remove", async () => {
    const api = fakeApi({ entries: [tunic, celeste] });
    renderAt("/up-next");
    await userEvent.click(await screen.findByRole("button", { name: "Remove Tunic from Up next" }));
    // Celeste moved up, under my thumb.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Tunic from Up next" })).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "Remove Celeste from Up next" }));
    expect(api.requests.filter((r) => r.method === "DELETE")).toHaveLength(1);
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
    expect(screen.getByRole("button", { name: /Hades/ })).toBeInTheDocument();

    await router.navigate({ to: "/log", search: { game: 1 } });
    await waitFor(() => expect(screen.queryByText(/Fox time/)).not.toBeInTheDocument());

    await userEvent.click(await screen.findByRole("button", { name: /Hades/ }));
    const sheet = await screen.findByRole("dialog", { name: "Edit session" });
    await userEvent.click(within(sheet).getByRole("button", { name: /Less time/ }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.requests).toContainEqual({
        method: "PATCH",
        path: "/api/sessions/1",
        body: { playedOn: "2026-12-10", minutes: 45, note: null, finished: false },
      }),
    );
  });

  it("marks Steam's sessions, and counts the same play once", async () => {
    fakeApi({
      entries: [hades],
      sessions: [session({ id: 2, minutes: 95, fromSteam: true }), session({ id: 1, minutes: 60, note: "Beat Hydra" })],
    });
    const router = renderAt("/log");
    const day = await screen.findByRole("region", { name: formatDate(localIsoDate()) });
    expect(within(within(day).getByRole("heading")).getByText("1h 35m")).toBeInTheDocument();
    await userEvent.click(within(day).getByText("From Steam"));
    expect(await screen.findByText(/Added by Steam playtime sync/)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await router.navigate({ to: "/" });
    const stats = await screen.findByRole("region", { name: "Quick stats" });
    expect(await within(stats).findByText("1h 35m")).toBeInTheDocument();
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
    const confirm = await screen.findByRole("dialog", { name: "Delete this session?" });
    expect(api.requests.some((r) => r.method === "DELETE")).toBe(false);
    await settled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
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

  const ignore = { name: "Ignore in “Completed this year” stats" };

  it("leaves a game out with the switch when adding it as completed", async () => {
    const api = fakeApi();
    const router = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Add a game" }));
    const dialog = await screen.findByRole("dialog", { name: /Add game/ });
    await userEvent.type(await within(dialog).findByLabelText("Title"), "Doom");
    // Only a completed game can be in the yearly number.
    expect(within(dialog).queryByRole("switch", ignore)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Completed" }));
    const toggle = within(dialog).getByRole("switch", ignore);
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(within(dialog).getByRole("button", { name: "Add to library" }));
    expect(await screen.findByText("Added Doom")).toBeInTheDocument();
    expect(api.requests).toContainEqual(
      expect.objectContaining({ method: "POST", path: "/api/library", body: expect.objectContaining({ status: "completed", finishCounts: false }) }),
    );
    await router.navigate({ to: "/" });
    await stat(0);
  });

  it("changes it later in Edit details", async () => {
    const api = fakeApi({ entries: [makeEntry({ id: 8, status: "completed", finishedOn: today, game: { title: "Braid" } })] });
    const router = renderAt("/library/8");
    await userEvent.click(await screen.findByRole("button", { name: "Edit details" }));
    const toggle = await screen.findByRole("switch", ignore);
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Ignored in yearly stats")).toBeInTheDocument();
    expect(api.entries[0]!.finishCounts).toBe(false);
    await router.navigate({ to: "/" });
    await stat(0);
  });
});
