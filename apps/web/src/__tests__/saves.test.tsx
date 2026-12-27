import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keys } from "../lib/api.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderApp } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const tunic = makeEntry({ id: 1, status: "backlog", game: { title: "Tunic" } });
const celeste = makeEntry({ id: 2, status: "backlog", game: { title: "Celeste" } });

/**
 * Answers matching requests only when told to. The server handles them right
 * away, so a held answer is an old one, as on a slow network.
 */
function holdAnswers(method: string, path: string) {
  const real = globalThis.fetch;
  const held: (() => void)[] = [];
  let on = true;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const answer = await real(input, init);
    if (!on || (init?.method ?? "GET") !== method || new URL(String(input), "http://zeta.test").pathname !== path) return answer;
    await new Promise<void>((resolve, reject) => {
      held.push(resolve);
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
    return answer;
  });
  return {
    held,
    release: () => {
      on = false;
      for (const go of held) go();
    },
  };
}

const patches = (api: ReturnType<typeof fakeApi>) => api.requests.filter((r) => r.method === "PATCH").map((r) => r.body);

describe("saves on a slow network", () => {
  it("doesn't put the old value back when a reload from before the save lands late", async () => {
    const api = fakeApi({ entries: [tunic] });
    const { queryClient } = renderApp("/library/1");
    await screen.findByRole("heading", { name: "Tunic" });
    const slow = holdAnswers("GET", "/api/library/1");
    void queryClient.invalidateQueries({ queryKey: keys.entry(1) });
    await waitFor(() => expect(slow.held).toHaveLength(1));

    await userEvent.type(screen.getByRole("textbox", { name: "Notes" }), "Check the well");
    await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save notes" })).not.toBeInTheDocument());
    await act(async () => {
      slow.release();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
    expect(api.entries[0]!.notes).toBe("Check the well");
  });

  it("keeps the last of two quick ratings", async () => {
    const api = fakeApi({ entries: [tunic] });
    renderApp("/library/1");
    const stars = await screen.findByRole("slider", { name: "My rating" });
    const slow = holdAnswers("PATCH", "/api/library/1");
    stars.focus();
    fireEvent.keyDown(stars, { key: "ArrowRight" });
    // Goes on from the rating being saved, not from the old one.
    await waitFor(() => expect(stars).toHaveAttribute("aria-valuenow", "0.5"));
    fireEvent.keyDown(stars, { key: "ArrowRight" });
    await waitFor(() => expect(stars).toHaveAttribute("aria-valuenow", "1"));
    slow.release();
    await waitFor(() => expect(patches(api)).toEqual([{ rating: 1 }, { rating: 2 }]));
    await waitFor(() => expect(api.entries[0]!.rating).toBe(2));
    expect(stars).toHaveAttribute("aria-valuenow", "1");
  });

  it("says so when a save fails after I left the page", async () => {
    const api = fakeApi({ entries: [tunic] });
    const { router } = renderApp("/library/1");
    await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Check the well");
    const real = globalThis.fetch;
    let fail = () => {};
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PATCH"
        ? new Promise((resolve) => {
            fail = () => resolve(Response.json({ error: "Disk is full" }, { status: 500 }));
          })
        : real(input, init),
    );
    await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
    await act(() => router.navigate({ to: "/log" }));
    await screen.findByRole("heading", { name: "Play log", level: 1 });
    fail();
    expect(await screen.findByText("Couldn't save: Disk is full")).toBeInTheDocument();
    // And they're still there to save again.
    await act(() => router.navigate({ to: "/library/$entryId", params: { entryId: "1" } }));
    expect(await screen.findByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
    expect(api.entries[0]!.notes).toBeNull();
  });

  it("keeps a setting I changed when a reload from before it lands late", async () => {
    const api = fakeApi();
    const { queryClient } = renderApp("/settings");
    const unreleased = await screen.findByRole("switch", { name: "Show unreleased games in Discover" });
    await waitFor(() => expect(unreleased).toBeEnabled());
    const slow = holdAnswers("GET", "/api/settings");
    void queryClient.invalidateQueries({ queryKey: keys.settings });
    await waitFor(() => expect(slow.held).toHaveLength(1));

    await userEvent.click(unreleased);
    await waitFor(() => expect(unreleased).not.toBeChecked());
    await act(async () => {
      slow.release();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(unreleased).not.toBeChecked();
    expect(api.settings.discoverUnreleased).toBe(false);
  });

  it("says so when a setting fails to save after I left Settings", async () => {
    fakeApi();
    const { router } = renderApp("/settings");
    const unreleased = await screen.findByRole("switch", { name: "Show unreleased games in Discover" });
    await waitFor(() => expect(unreleased).toBeEnabled());
    const real = globalThis.fetch;
    let fail = () => {};
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PATCH"
        ? new Promise((resolve) => {
            fail = () => resolve(Response.json({ error: "Disk is full" }, { status: 500 }));
          })
        : real(input, init),
    );
    await userEvent.click(unreleased);
    await act(() => router.navigate({ to: "/log" }));
    await screen.findByRole("heading", { name: "Play log", level: 1 });
    fail();
    expect(await screen.findByText("Couldn't save: Disk is full")).toBeInTheDocument();
  });

  it("doesn't close an add sheet opened since", async () => {
    fakeApi();
    renderApp("/library");
    const add = async (title: string) => {
      await userEvent.click((await screen.findAllByRole("button", { name: "Add game" }))[0]!);
      await userEvent.type(await screen.findByLabelText("Title"), title);
    };
    await add("Doom");
    const slow = holdAnswers("POST", "/api/library");
    await userEvent.click(screen.getByRole("button", { name: "Add to library" }));
    await waitFor(() => expect(slow.held).toHaveLength(1));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await add("Quake");
    slow.release();
    expect(await screen.findByText("Added Doom")).toBeInTheDocument();
    expect(screen.getByLabelText("Title")).toHaveValue("Quake");
  });
});

/** Holds the first matching request until `fail` is called, which answers it with an error. */
function failLater(method: string) {
  const real = globalThis.fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === method ? new Promise((resolve) => held.push(() => resolve(Response.json({ error: "Disk is full" }, { status: 500 })))) : real(input, init),
  );
  return {
    fail: async () => {
      await waitFor(() => expect(held).toHaveLength(1));
      held[0]!();
    },
  };
}

describe("saves that end after I left", () => {
  it("say so when restoring a hidden pick fails", async () => {
    fakeApi({ entries: [tunic], hidden: [{ key: "entry:1", title: "Tunic", reason: "notInterested", genre: null, hiddenAt: "2026-12-20T10:00:00.000Z" }] });
    const { router } = renderApp("/settings");
    const restore = await screen.findByRole("button", { name: "Restore" });
    const slow = failLater("DELETE");
    await userEvent.click(restore);
    await act(() => router.navigate({ to: "/log" }));
    await slow.fail();
    expect(await screen.findByText("Couldn't restore the pick: Disk is full")).toBeInTheDocument();
  });

  it("say so when removing a custom cover fails", async () => {
    fakeApi({ entries: [makeEntry({ id: 1, game: { title: "Tunic", coverUrl: "/api/images/a", customCover: true } })] });
    const { router } = renderApp("/library/1");
    const remove = await screen.findByRole("button", { name: "Remove custom cover" });
    const slow = failLater("DELETE");
    await userEvent.click(remove);
    await act(() => router.navigate({ to: "/log" }));
    await slow.fail();
    expect(await screen.findByText("Couldn't remove the custom cover: Disk is full")).toBeInTheDocument();
  });

  it("still reload Discover and related games", async () => {
    fakeApi({ entries: [tunic] });
    const { router, queryClient } = renderApp("/settings");
    const versions = await screen.findByRole("switch", { name: "Hide other versions of my games" });
    await waitFor(() => expect(versions).toBeEnabled());
    queryClient.setQueryData(keys.discover, null);
    queryClient.setQueryData(keys.related(1), []);
    const slow = holdAnswers("PATCH", "/api/settings");
    await userEvent.click(versions);
    await act(() => router.navigate({ to: "/log" }));
    slow.release();
    await waitFor(() => expect(queryClient.getQueryState(keys.discover)?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(keys.related(1))?.isInvalidated).toBe(true);
  });

  it("say so when an add fails after I closed the Up next picker", async () => {
    fakeApi({ entries: [tunic] });
    renderApp("/up-next");
    await userEvent.click((await screen.findAllByRole("button", { name: "Add from backlog" }))[0]!);
    const slow = failLater("POST");
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Add to Up next" })).getByRole("button", { name: /Tunic/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await slow.fail();
    expect(await screen.findByText("Couldn't add Tunic: Disk is full")).toBeInTheDocument();
  });
});

describe("unsaved notes", () => {
  it("are there again when I come back to the game", async () => {
    fakeApi({ entries: [tunic, celeste] });
    const { router } = renderApp("/library/1");
    await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Check the well");
    await act(() => router.navigate({ to: "/library/$entryId", params: { entryId: "2" } }));
    await screen.findByRole("heading", { name: "Celeste" });
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("");
    await act(() => router.navigate({ to: "/library/$entryId", params: { entryId: "1" } }));
    await screen.findByRole("heading", { name: "Tunic" });
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
    expect(screen.getByRole("button", { name: "Save notes" })).toBeInTheDocument();
  });

  it("outlive a login that ran out", async () => {
    const api = fakeApi({ entries: [tunic], auth: { enabled: true, authenticated: true, onboarded: true } });
    renderApp("/library/1");
    await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Check the well");
    api.auth.authenticated = false;
    await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
    await userEvent.type(await screen.findByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("textbox", { name: "Notes" })).toHaveValue("Check the well");
  });
});

describe("answers and networks that aren't quite right", () => {
  it("shows an error, not a broken page, when an answer is cut off", async () => {
    fakeApi({ entries: [tunic] });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/api/library") ? Promise.resolve(new Response('[{"id":1,', { status: 200 })) : real(input, init),
    );
    renderApp("/library");
    expect(await screen.findByText("Couldn't load your library")).toBeInTheDocument();
    expect(screen.getByText(/didn't arrive in full/)).toBeInTheDocument();
  });

  it("still saves while the browser says it's offline: ZETA may be on my own network", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent(window, new Event("offline"));
    try {
      const api = fakeApi({ entries: [tunic] });
      renderApp("/library/1");
      await userEvent.type(await screen.findByRole("textbox", { name: "Notes" }), "Well");
      await userEvent.click(screen.getByRole("button", { name: "Save notes" }));
      await waitFor(() => expect(patches(api)).toEqual([{ notes: "Well" }]));
    } finally {
      online.mockRestore();
      fireEvent(window, new Event("online"));
    }
  });
});

it("adds only once when a game in the Up next picker is tapped twice", async () => {
  const api = fakeApi({ entries: [tunic, celeste] });
  renderApp("/up-next");
  await userEvent.click((await screen.findAllByRole("button", { name: "Add from backlog" }))[0]!);
  const sheet = within(await screen.findByRole("dialog", { name: "Add to Up next" }));
  await userEvent.dblClick(sheet.getByRole("button", { name: /Tunic/ }));
  await sheet.findByText("Added");
  expect(api.requests.filter((r) => r.method === "POST")).toHaveLength(1);
});
