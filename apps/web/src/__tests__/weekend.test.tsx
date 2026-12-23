import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { LibraryEntry } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys } from "../lib/api.ts";
import { finishable, fitsWeekend, weekendWhy } from "../lib/weekend.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderApp, renderAt } from "../test/renderAt.tsx";

type Over = Partial<Omit<LibraryEntry, "game">>;
const entry = (id: number, title: string, status: LibraryEntry["status"], h: number | null, over: Over = {}) =>
  makeEntry({ id, status, ...over, game: { title, timeToBeat: h ? { rushed: null, normal: h * 60, complete: null } : null } });

const library = [
  entry(1, "Tunic", "backlog", 12),
  entry(2, "Celeste", "backlog", 8),
  entry(3, "Hades", "paused", 22, { minutesPlayed: 20 * 60 }),
  entry(4, "Doom", "completed", 5),
  entry(5, "Silksong", "wishlist", 5),
  entry(6, "Elden Ring", "playing", 60, { minutesPlayed: 53 * 60 }),
  entry(7, "Anthem", "dropped", 5),
  entry(8, "Gris", "backlog", 4),
  entry(9, "Inside", "backlog", 4, { upNextPosition: 1 }),
  entry(10, "Mystery", "backlog", null),
  entry(11, "Tetris", "playing", 3, { minutesPlayed: 90 * 60 }),
];
const ids = (entries: LibraryEntry[], hours: "5" | "10" | "15" | "20", hidden: `entry:${number}`[] = []) =>
  fitsWeekend(finishable(entries, new Set(hidden)), hours).map((g) => g.entry.id);

describe("what fits a weekend", () => {
  it("goes by the time left, and puts started games first, then Up next, then the fullest weekend", () => {
    expect(ids(library, "10")).toEqual([6, 3, 9, 2, 8]);
    expect(ids(library, "5")).toEqual([3, 9, 8]);
    expect(ids(library, "15")).toEqual([6, 3, 9, 1, 2, 8]);
  });

  it("fits a game that takes exactly the time, and not a minute more", () => {
    const [exact, over] = [entry(1, "A", "backlog", 5), entry(2, "B", "backlog", 5 + 1 / 60)];
    expect(ids([exact, over], "5")).toEqual([1]);
  });

  it("leaves out games hidden from Discover", () => {
    expect(ids(library, "5", ["entry:8"])).toEqual([3, 9]);
  });

  it("says how much is left, and whose estimate it is", () => {
    const why = (e: LibraryEntry) => weekendWhy(finishable([e], new Set())[0]!);
    expect(why(library[5]!)).toBe("Playing, ~7h left");
    expect(why(library[2]!)).toBe("Paused, ~2h left");
    expect(why(library[1]!)).toBe("~8h to beat");
    expect(why(library[8]!)).toBe("Up next, ~4h to beat");
    expect(why(entry(1, "Mine", "backlog", null, { customTtbMinutes: 180 }))).toBe("~3h to beat (your est.)");
    // Rounded up to the half hour once over an hour, so "~5h" always fits in 5h.
    expect(why(entry(1, "A", "playing", 10, { minutesPlayed: 301 }))).toBe("Playing, ~5h left");
    expect(why(entry(1, "A", "playing", 10, { minutesPlayed: 290 }))).toBe("Playing, ~5h 30m left");
    expect(why(entry(1, "A", "playing", 10, { minutesPlayed: 555 }))).toBe("Playing, ~45m left");
  });
});

describe("Finish this weekend on Discover", () => {
  afterEach(() => void vi.unstubAllGlobals());
  const section = () => screen.findByRole("region", { name: "Finish this weekend" });
  const titles = (s: HTMLElement) =>
    within(s)
      .queryAllByRole("article")
      .map((a) => a.getAttribute("aria-label"));

  it("changes with the free time, and remembers it after a visit to a game", async () => {
    fakeApi({ entries: library });
    const router = renderAt("/discover");
    let s = await section();
    expect(titles(s)).toEqual(["Elden Ring", "Hades", "Inside", "Celeste", "Gris"]);
    await userEvent.click(within(s).getByRole("button", { name: "5h" }));
    expect(titles(s)).toEqual(["Hades", "Inside", "Gris"]);
    expect(within(s).getByText(/^3 games you could finish in 5h/)).toBeInTheDocument();
    await router.navigate({ to: "/library/$entryId", params: { entryId: "8" } });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Finish this weekend" })).not.toBeInTheDocument());
    await router.navigate({ to: "/discover" });
    s = await section();
    expect(titles(s)).toEqual(["Hades", "Inside", "Gris"]);
  });

  it("starts a waiting game, and logs one I'm playing", async () => {
    const api = fakeApi({ entries: library });
    renderAt("/discover");
    const s = await section();
    await userEvent.click(within(within(s).getByRole("article", { name: "Celeste" })).getByRole("button", { name: "Play" }));
    expect(await screen.findByText("Now playing Celeste")).toBeInTheDocument();
    expect(api.requests).toContainEqual({ method: "PATCH", path: "/api/library/2", body: { status: "playing" } });
    await userEvent.click(within(within(s).getByRole("article", { name: "Elden Ring" })).getByRole("button", { name: "Log" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Elden Ring");
  });

  it("keeps a game I start in its place until the hours change", async () => {
    fakeApi({ entries: library });
    renderAt("/discover");
    const s = await section();
    const celeste = () => within(s).getByRole("article", { name: "Celeste" });
    await userEvent.click(within(celeste()).getByRole("button", { name: "Play" }));
    expect(await within(celeste()).findByRole("button", { name: "Log" })).toBeInTheDocument();
    expect(titles(s)).toEqual(["Elden Ring", "Hades", "Inside", "Celeste", "Gris"]);
    // Tapping the same hours again changes nothing.
    await userEvent.click(within(s).getByRole("button", { name: "10h" }));
    expect(titles(s)).toEqual(["Elden Ring", "Hades", "Inside", "Celeste", "Gris"]);
    await userEvent.click(within(s).getByRole("button", { name: "15h" }));
    expect(titles(s)).toEqual(["Elden Ring", "Celeste", "Hades", "Inside", "Tunic", "Gris"]);
  });

  it("stops saying started games come first once none are left", async () => {
    fakeApi({ entries: [library[2]!, library[1]!] });
    const { queryClient } = renderApp("/discover");
    const s = await section();
    expect(within(s).getByText(/Ones you've started come first/)).toBeInTheDocument();
    act(() => void queryClient.setQueryData<LibraryEntry[]>(keys.library, (list) => list?.map((e) => (e.id === 3 ? { ...e, status: "completed" } : e))));
    expect(await within(s).findByText("1 game you could finish in 10h.")).toBeInTheDocument();
  });

  it("starts the list over when the hours change", async () => {
    fakeApi({ entries: library });
    renderAt("/discover");
    const s = await section();
    const list = within(s).getByRole("list");
    list.scrollLeft = 900;
    await userEvent.click(within(s).getByRole("button", { name: "15h" }));
    expect(within(s).getByRole("list").scrollLeft).toBe(0);
    // The chips stay put, and keep focus.
    expect(within(s).getByRole("button", { name: "15h" })).toHaveFocus();
  });

  it("reports each failed start, and keeps each button busy until its own answer", async () => {
    fakeApi({ entries: library });
    const answers: (() => void)[] = [];
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PATCH"
        ? new Promise<Response>((resolve) => answers.push(() => resolve(Response.json({ error: "Disk full" }, { status: 500 }))))
        : real(input, init),
    );
    renderAt("/discover");
    const s = await section();
    const play = (name: string) => within(within(s).getByRole("article", { name })).getByRole("button", { name: "Play" });
    await userEvent.click(play("Celeste"));
    await userEvent.click(play("Gris"));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(play("Celeste")).toBeDisabled();
    expect(play("Gris")).toBeDisabled();
    answers[0]!();
    expect(await screen.findByText("Couldn't start Celeste: Disk full")).toBeInTheDocument();
    expect(play("Celeste")).toBeEnabled();
    expect(play("Gris")).toBeDisabled();
    answers[1]!();
    expect(await screen.findByText("Couldn't start Gris: Disk full")).toBeInTheDocument();
  });

  it("says when nothing fits, without a count", async () => {
    fakeApi({ entries: [entry(1, "Persona 5", "backlog", 100)] });
    renderAt("/discover");
    expect(await within(await section()).findByText("Nothing fits in 10h. Try more time.")).toBeInTheDocument();
    expect(screen.queryByText(/you could finish in/)).not.toBeInTheDocument();
  });

  it("goes away when no game has time left to beat", async () => {
    fakeApi({ entries: [entry(1, "Mystery", "backlog", null)] });
    renderAt("/discover");
    expect(await screen.findByRole("region", { name: "Random pick" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Finish this weekend" })).not.toBeInTheDocument();
  });

  it("shows the first dozen, then all", async () => {
    fakeApi({ entries: Array.from({ length: 15 }, (_, i) => entry(i + 1, `Short ${i + 1}`, "backlog", 3)) });
    renderAt("/discover");
    const s = await section();
    expect(titles(s)).toHaveLength(12);
    await userEvent.click(screen.getByRole("button", { name: "Show all 15" }));
    expect(titles(s)).toHaveLength(15);
    // The button is gone: focus is on the first card it added.
    expect(within(s).getAllByRole("article")[12]).toContainElement(document.activeElement as HTMLElement);
    // None are started, so the hint doesn't say so.
    expect(within(s).getByText("15 games you could finish in 10h.")).toBeInTheDocument();
  });
});
