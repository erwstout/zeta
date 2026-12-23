import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReleaseInfo } from "@zeta/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MANUAL_STEPS, page, updateTiming } from "../components/settings/UpdateSettings.tsx";
import { fakeApi } from "../test/fakeApi.ts";
import { renderAt } from "../test/renderAt.tsx";

const release: ReleaseInfo = {
  version: "1.3.0",
  name: "v1.3.0",
  notes: "## Features\n\n* <b>Updates</b> from Settings",
  url: "https://github.com/erwstout/zeta/releases/tag/v1.3.0",
  publishedAt: "2026-12-20T08:00:00.000Z",
};

const sent = (state: ReturnType<typeof fakeApi>, method: string, path: string) =>
  state.requests.filter((r) => r.method === method && r.path === path).map((r) => r.body);

const saved = { ...updateTiming };
beforeEach(() => Object.assign(updateTiming, { pollMs: 20, reloadMs: 20 }));
afterEach(() => {
  Object.assign(updateTiming, saved);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("updates in Settings", () => {
  it("checks on request and says when it's up to date", async () => {
    const state = fakeApi({ release: { ...release, version: "1.2.3" } });
    renderAt("/settings");
    expect(await screen.findByText("You're on 1.2.3. Not checked yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check now" }));
    expect(await screen.findByText(/You're on 1.2.3, the newest version/)).toBeInTheDocument();
    expect(sent(state, "POST", "/api/updates/check")).toHaveLength(1);
  });

  it("shows a new release with plain-text notes and copy-paste steps without Watchtower", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    fakeApi({ release });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Check now" }));
    expect(await screen.findByText(/1.3.0 is available/)).toBeInTheDocument();
    // Never rendered as HTML.
    expect(screen.getByText(/<b>Updates<\/b> from Settings/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Release notes on GitHub" })).toHaveAttribute("href", release.url);
    expect(screen.queryByRole("button", { name: /Update to/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "the update guide" })).toHaveAttribute("href", "/guides/updating");
    await userEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(MANUAL_STEPS);
  });

  it("points to Home Assistant when ZETA runs as its app", async () => {
    fakeApi({ updates: { method: "home-assistant", latest: release, available: true } });
    renderAt("/settings");
    expect(await screen.findByText(/Update ZETA in Home Assistant/)).toBeInTheDocument();
    expect(screen.queryByText(/docker compose/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Update to/ })).not.toBeInTheDocument();
  });

  it("turns the daily check on", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Check daily" });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(sent(state, "PUT", "/api/updates/auto-check")).toEqual([{ enabled: true }]);
  });

  it("updates through Watchtower after a confirm, then reloads on the new version", async () => {
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const state = fakeApi({ updates: { method: "watchtower", latest: release, available: true, checkedAt: "2026-12-20T09:00:00.000Z" } });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Update to 1.3.0" }));
    expect(screen.getByText(/backs up your data first/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Update now" }));
    expect(await screen.findByText(/Downloading 1.3.0/)).toBeInTheDocument();
    expect(sent(state, "POST", "/api/updates/apply")).toHaveLength(1);

    state.down = true;
    expect(await screen.findByText("Restarting ZETA…")).toBeInTheDocument();

    Object.assign(state.updates, { current: "1.3.0", available: false, job: { state: "idle", error: null, target: null } });
    state.down = false;
    expect(await screen.findByText("Updated to 1.3.0. Reloading…")).toBeInTheDocument();
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it("shows why an update failed", async () => {
    const state = fakeApi({ updates: { method: "watchtower", latest: release, available: true } });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Update to 1.3.0" }));
    await userEvent.click(screen.getByRole("button", { name: "Update now" }));
    await screen.findByText(/Downloading 1.3.0/);
    state.updates.job = { state: "failed", error: "Watchtower refused the token", target: "1.3.0" };
    expect(await screen.findByText("Watchtower refused the token")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update to 1.3.0" })).toBeInTheDocument();
  });

  it("picks up an update that was started before the page opened", async () => {
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const state = fakeApi({
      updates: { method: "watchtower", latest: release, available: true, job: { state: "backing-up", error: null, target: "1.3.0" } },
    });
    renderAt("/settings");
    expect(await screen.findByText("Backing up your data…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update to 1.3.0" })).not.toBeInTheDocument();
    Object.assign(state.updates, { current: "1.3.0", available: false, job: { state: "idle", error: null, target: null } });
    await waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it("selects the steps when the browser has no clipboard, as on plain http", async () => {
    fakeApi({ updates: { latest: release, available: true } });
    renderAt("/settings");
    const copy = await screen.findByRole("button", { name: "Copy" });
    vi.stubGlobal("navigator", new Proxy(navigator, { get: (t, k) => (k === "clipboard" ? undefined : Reflect.get(t, k, t)) }));
    fireEvent.click(copy);
    expect(await screen.findByText(/doesn't allow copying here/)).toBeInTheDocument();
    expect(window.getSelection()?.toString()).toBe(MANUAL_STEPS);
  });

  it("says so when ZETA comes back on the same version", async () => {
    const state = fakeApi({ updates: { method: "watchtower", latest: release, available: true } });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Update to 1.3.0" }));
    await userEvent.click(screen.getByRole("button", { name: "Update now" }));
    await screen.findByText(/Downloading 1.3.0/);
    state.down = true;
    await screen.findByText("Restarting ZETA…");
    state.updates.job = { state: "idle", error: null, target: null };
    state.down = false;
    expect(await screen.findByText(/ZETA restarted but is still on 1.2.3/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update to 1.3.0" })).toBeInTheDocument();
  });

  it("serves the update guide", async () => {
    fakeApi();
    renderAt("/guides/updating");
    expect(await screen.findByRole("heading", { name: "Updating ZETA", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Settings" })).toHaveAttribute("href", "/settings");
  });
});
