import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ImportItem, ImportJob, ImportJobStatus } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderAt, settled } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const sent = (state: ReturnType<typeof fakeApi>, method: string, path: string) =>
  state.requests.filter((r) => r.method === method && r.path === path).map((r) => r.body);

/** A paragraph whose whole text matches (text split by <strong>). */
const para = (re: RegExp) => (_: string, el: Element | null) => el?.tagName === "P" && re.test(el.textContent ?? "");

/** Polling waits up to a second between checks. */
const slow = { timeout: 4000 };

const items: ImportItem[] = [
  {
    index: 0,
    row: { title: "Hades", status: "completed", rating: 9 },
    state: "auto",
    reason: null,
    target: { type: "entry", entryId: 7 },
    candidates: [{ type: "entry", entryId: 7, title: "Hades", releaseYear: 2020, platforms: ["PC"], coverUrl: null }],
  },
  {
    index: 1,
    row: { title: "Doom" },
    state: "review",
    reason: "Several IGDB games have this title",
    target: { type: "igdb", igdbId: 3 },
    candidates: [
      { type: "igdb", igdbId: 3, title: "Doom", releaseYear: 1993, platforms: [], coverUrl: null },
      { type: "igdb", igdbId: 4, title: "Doom", releaseYear: 2016, platforms: [], coverUrl: null },
    ],
  },
  { index: 2, row: { title: "Mystery" }, state: "notFound", reason: "Not found on IGDB", target: { type: "manual" }, candidates: [] },
];

const job = (status: ImportJobStatus): ImportJob => ({
  id: 7,
  source: "csv",
  status,
  label: "mine.csv",
  error: null,
  notice: null,
  items,
  progress: { done: 0, total: items.length },
  counts: { auto: 1, review: 1, notFound: 1 },
  createdAt: "2026-12-19T08:00:00.000Z",
  finishedAt: null,
});

const syncOff = { enabled: false, syncedAt: null, error: null, moved: null };
const autoImport = { enabled: false, checkedAt: null, error: null, added: null, review: null };

describe("Steam settings", () => {
  it("is off by default and warns about privacy before turning on", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Steam import" });
    expect(toggle).not.toBeChecked();

    await userEvent.click(toggle);
    expect(await screen.findByText("Privacy is slightly reduced")).toBeInTheDocument();
    expect(sent(state, "PUT", "/api/steam/enabled")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("switch", { name: "Steam import" })).not.toBeChecked();

    await userEvent.click(screen.getByRole("switch", { name: "Steam import" }));
    await userEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Turn on" }));
    expect(sent(state, "PUT", "/api/steam/enabled")).toEqual([{ enabled: true }]);

    await userEvent.type(await screen.findByLabelText("Steam Web API key"), "0123456789ABCDEF0123456789ABCDEF");
    await userEvent.type(screen.getByLabelText("SteamID64"), "76561197960287930");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved for SteamID 76561197960287930.")).toBeInTheDocument();
  });

  it("leads from a saved key to the import, and says sync adds no games", async () => {
    fakeApi({ steam: { enabled: true, configured: true, steamId: "76561197960287930", sync: syncOff, autoImport } });
    renderAt("/settings");
    expect(await screen.findByText(/It never adds games\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Import library" }));
    expect(await screen.findByRole("button", { name: "Import from Steam" })).toBeInTheDocument();
  });

  it("syncs playtime only once switched on, and says what it moved", async () => {
    const state = fakeApi({ steam: { enabled: true, configured: true, steamId: "76561197960287930", sync: syncOff, autoImport } });
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Sync playtime" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(/Off by default. Counts.*Steam then sees a request every 6 hours/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sync now" })).not.toBeInTheDocument();

    await userEvent.click(toggle);
    const syncNow = await screen.findByRole("button", { name: "Sync now" });
    expect(sent(state, "PUT", "/api/steam/sync")).toEqual([{ enabled: true }]);

    state.steam.sync.moved = { at: "2026-12-22T20:00:00.000Z", titles: ["Hades", "Celeste", "Doom", "Tunic", "Hollow Knight"] };
    await userEvent.click(syncNow);
    expect(await screen.findByText(/Moved to Playing on .*: Hades, Celeste, Doom and 2 more\./)).toBeInTheDocument();
  });

  it("auto-imports new games only once switched on, and leads to the unsure ones", async () => {
    const state = fakeApi({ steam: { enabled: true, configured: true, steamId: "76561197960287930", sync: syncOff, autoImport }, jobs: [job("review")] });
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Auto-import new games" });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    const syncNow = await screen.findByRole("button", { name: "Sync now" });
    expect(sent(state, "PUT", "/api/steam/auto-import")).toEqual([{ enabled: true }]);
    expect(sent(state, "PUT", "/api/steam/sync")).toEqual([]);
    expect(screen.queryByRole("link", { name: "Review" })).not.toBeInTheDocument();

    Object.assign(state.steam.autoImport, { added: { at: "2026-12-22T20:00:00.000Z", titles: ["Celeste"] }, review: { games: 1, jobId: 7 } });
    await userEvent.click(syncNow);
    expect(await screen.findByText(/Added on .*: Celeste\./)).toBeInTheDocument();
    expect(screen.getByText("1 new game needs a look")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Review" }));
    expect(await screen.findByRole("heading", { name: /CSV import/ })).toBeInTheDocument();
  });

  it("drops an old error once a sync works", async () => {
    const state = fakeApi({
      steam: { enabled: true, configured: true, steamId: "76561197960287930", sync: { ...syncOff, enabled: true }, autoImport },
    });
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Sync playtime" });
    state.down = true;
    await userEvent.click(toggle);
    expect(await screen.findByText("Steam sync failed")).toBeInTheDocument();
    state.down = false;
    await userEvent.click(screen.getByRole("button", { name: "Sync now" }));
    await waitFor(() => expect(screen.queryByText("Steam sync failed")).not.toBeInTheDocument());
    expect(sent(state, "POST", "/api/steam/sync")).toHaveLength(1);
  });

  it("shows why the last sync failed", async () => {
    fakeApi({
      steam: {
        enabled: true,
        configured: true,
        steamId: "76561197960287930",
        sync: { enabled: true, syncedAt: "2026-12-22T08:00:00.000Z", error: "Steam refused the API key", moved: null },
        autoImport,
      },
    });
    renderAt("/settings");
    expect(await screen.findByText("Steam refused the API key")).toBeInTheDocument();
  });
});

describe("import", () => {
  it("offers nothing from IGDB with lookups off, and adds those games by hand", async () => {
    const [mine, doom, mystery] = items as [ImportItem, ImportItem, ImportItem];
    const withCover = { ...doom, candidates: doom.candidates.map((c) => ({ ...c, coverUrl: "/api/lookups/thumb/co1" })) };
    const state = fakeApi({ importItems: [mine, withCover, mystery] });
    renderAt("/import");
    await userEvent.upload(await screen.findByLabelText("Import file"), new File(["Game\nHades\n"], "mine.csv", { type: "text/csv" }));
    await userEvent.click(screen.getByRole("button", { name: "Upload and match" }));

    expect(await screen.findByText("1 game matched on IGDB can't be added", undefined, slow)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import" })).toBeDisabled();
    expect(document.querySelector('img[src^="/api/lookups/"]')).toBeNull();
    expect(screen.getByRole("combobox", { name: "What to do with Doom" })).toHaveTextContent("Needs game lookups");
    expect(screen.queryByText("Several IGDB games have this title")).not.toBeInTheDocument();
    expect(screen.queryByText("Not found on IGDB")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add by hand" }));
    expect(sent(state, "PATCH", "/api/imports/500")).toEqual([{ changes: [{ index: 1, target: { type: "manual" } }] }]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Import" })).toBeEnabled());
  });

  it("uploads a CSV, reviews the matches and imports", async () => {
    const state = fakeApi({ importItems: items, lookups: { configured: true, enabled: true, available: true } });
    const router = renderAt("/settings");
    await userEvent.click(await screen.findByRole("link", { name: "Import games" }));
    expect(await screen.findByRole("heading", { name: "Import", level: 1 })).toBeInTheDocument();
    // Steam is off, so it points to Settings.
    expect(screen.getByText("Steam import is off. Turn it on in Settings.")).toBeInTheDocument();

    const upload = screen.getByRole("button", { name: "Upload and match" });
    expect(upload).toBeDisabled();
    await userEvent.upload(screen.getByLabelText("Import file"), new File(["Game,Rating\nHades,4.5\n"], "mine.csv", { type: "text/csv" }));
    await userEvent.click(upload);

    expect(await screen.findByRole("heading", { name: "Backloggd import · mine.csv" })).toBeInTheDocument();
    expect(sent(state, "POST", "/api/imports/file")).toEqual([{ source: "backloggd", name: "mine.csv", text: "Game,Rating\nHades,4.5\n" }]);
    expect(router.state.location.pathname).toBe("/import/500");

    // Review: grouped, the unsure one first.
    expect(await screen.findByRole("heading", { name: "Needs a look (1)" }, slow)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Not found (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Matched (1)" })).toBeInTheDocument();
    expect(screen.getByText("Several IGDB games have this title")).toBeInTheDocument();
    expect(screen.getByText("Ratings read as 0–5 stars.")).toBeInTheDocument();
    expect(screen.getByText(para(/2 to add, 1 to merge/))).toBeInTheDocument();

    // Skip the unknown game.
    await userEvent.click(screen.getByRole("combobox", { name: "What to do with Mystery" }));
    await userEvent.click(await screen.findByRole("option", { name: "Skip" }));
    expect(sent(state, "PATCH", "/api/imports/500")).toEqual([{ changes: [{ index: 2, target: { type: "skip" } }] }]);
    expect(await screen.findByText(para(/1 to add, 1 to merge into games you have, 1 to skip/))).toBeInTheDocument();

    // Merged games keep their own status, so only added ones offer one.
    expect(screen.queryByRole("combobox", { name: "Status for Hades" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Status for Doom" })).toHaveTextContent("Backlog");

    // Select all, then set a status for every game at once.
    await userEvent.click(screen.getByRole("button", { name: "Select" }));
    await userEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(within(screen.getByRole("toolbar", { name: "Selected games" })).getByText("3 selected")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("toolbar", { name: "Selected games" })).getByRole("button", { name: "Status" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Wishlist/ }));
    expect(sent(state, "PATCH", "/api/imports/500").at(-1)).toEqual({
      changes: [0, 1, 2].map((index) => ({ index, status: "wishlist" })),
    });
    expect(await screen.findByText("Set for 1 game. 1 merged game keeps its own status.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Status for Doom" })).toHaveTextContent("Wishlist");

    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(await screen.findByText(para(/^Added 1, merged 1, skipped 1\.$/), {}, slow)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to my library" })).toBeInTheDocument();
  });

  it("titles a Steam import's notice after my library, not a file", async () => {
    const notice = "1 game was left out because Steam didn't send enough about it.";
    fakeApi({ importItems: items, jobs: [{ ...job("review"), source: "steam", label: null, notice }] });
    renderAt("/import/7");
    expect(await screen.findByText("About your Steam library")).toBeInTheDocument();
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(screen.queryByText("How the file was read")).not.toBeInTheDocument();
  });

  it("asks before discarding a review", async () => {
    const state = fakeApi({ importItems: items, jobs: [job("review")] });
    const router = renderAt("/import/7");
    await userEvent.click(await screen.findByRole("button", { name: "Discard import" }));
    const confirm = await screen.findByRole("dialog", { name: "Discard this import?" });
    expect(sent(state, "DELETE", "/api/imports/7")).toHaveLength(0);
    await settled();
    await userEvent.click(within(confirm).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/import"));
    expect(sent(state, "DELETE", "/api/imports/7")).toHaveLength(1);
  });

  it("reloads the library when an import finishes while I'm on another page", async () => {
    const state = fakeApi({ jobs: [job("applying")] });
    renderAt("/library");
    await screen.findByText("Your library is empty");
    await waitFor(() => expect(sent(state, "GET", "/api/imports").length).toBeGreaterThan(0));
    state.jobs[0]!.status = "done";
    state.entries.push(makeEntry({ game: { title: "Doom" } }));
    expect(await screen.findByRole("button", { name: /Doom/ }, slow)).toBeInTheDocument();
  });

  it("explains how to export from Playnite, with a link to the guide", async () => {
    const state = fakeApi({ importItems: items });
    renderAt("/import");
    await userEvent.click(await screen.findByRole("combobox", { name: "File type" }));
    await userEvent.click(await screen.findByRole("option", { name: "Playnite (JSON or CSV)" }));
    expect(screen.getByText("Playnite needs a free add-on to export")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Step-by-step guide" })).toHaveAttribute("href", "/guides/playnite");
    expect(screen.getByLabelText("Import file")).toHaveAttribute("accept", expect.stringContaining(".json"));
    await userEvent.upload(screen.getByLabelText("Import file"), new File(['[{"Name":"Hades"}]'], "games_export.json"));
    await userEvent.click(screen.getByRole("button", { name: "Upload and match" }));
    expect(await screen.findByRole("heading", { name: "Playnite import · games_export.json" })).toBeInTheDocument();
    expect(sent(state, "POST", "/api/imports/file")).toMatchObject([{ source: "playnite" }]);
  });

  it("serves the Playnite guide inside the app", async () => {
    fakeApi({ importItems: items });
    renderAt("/guides/playnite");
    expect(await screen.findByRole("heading", { level: 1, name: "Import your Playnite library" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "1. Install the export add-on" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Playnite" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Back to Import" })).toHaveAttribute("href", "/import");
  });

  it("shows not found for an unknown guide", async () => {
    fakeApi({ importItems: items });
    renderAt("/guides/nope");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("imports from Steam once it is set up", async () => {
    const state = fakeApi({ importItems: items, steam: { enabled: true, configured: true, steamId: "76561197960287930", sync: syncOff, autoImport } });
    renderAt("/import");
    await userEvent.click(await screen.findByRole("button", { name: "Import from Steam" }));
    expect(await screen.findByRole("heading", { name: "Steam import" })).toBeInTheDocument();
    expect(sent(state, "POST", "/api/imports/steam")).toHaveLength(1);
    expect(await screen.findByRole("heading", { name: "Matched (1)" }, slow)).toBeInTheDocument();
  });

  it("can be chosen during first-run setup", async () => {
    fakeApi({ auth: { enabled: false, authenticated: true, onboarded: false } });
    const router = renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Get started" }));
    await userEvent.click(await screen.findByRole("radio", { name: /No login/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByLabelText("Time zone");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Fully offline/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("radio", { name: /Import my games/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await screen.findByRole("button", { name: "Import my games" }));
    expect(await screen.findByRole("heading", { name: "Import", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/import");
  });
});

it("can't remove an import that is still waiting to start", async () => {
  fakeApi({ jobs: [job("pending")] });
  renderAt("/import/7");
  expect(await screen.findByRole("progressbar", { name: "Import progress" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Remove from list" })).not.toBeInTheDocument();
});
