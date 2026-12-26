import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { destinationFor } from "../lib/nav.ts";
import { renderAt } from "../test/renderAt.tsx";

/** The phone bottom bar (jsdom has no media queries, so both navs render). */
const bottomNav = () => screen.getByRole("navigation", { name: "Main" });

afterEach(() => vi.unstubAllGlobals());

describe("app shell", () => {
  it("renders home with the nav", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Home", level: 1 })).toBeInTheDocument();
    expect(within(bottomNav()).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Home · ZETA");
  });

  it("renders nav items as real links", async () => {
    renderAt("/");
    await screen.findByRole("heading", { name: "Home", level: 1 });
    expect(within(bottomNav()).getByRole("link", { name: "Up next" })).toHaveAttribute("href", "/up-next");
  });

  it("navigates between destinations", async () => {
    const router = renderAt("/");
    await screen.findByRole("heading", { name: "Home", level: 1 });
    await userEvent.click(within(bottomNav()).getByRole("link", { name: "Up next" }));
    expect(await screen.findByRole("heading", { name: "Up next", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/up-next");
    expect(within(bottomNav()).getByRole("link", { name: "Up next" })).toHaveAttribute("aria-current", "page");
    expect(document.title).toBe("Up next · ZETA");
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("shows a not found page for unknown paths", async () => {
    renderAt("/nope");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(
      within(bottomNav())
        .getAllByRole("link")
        .filter((a) => a.hasAttribute("aria-current")),
    ).toHaveLength(0);
  });

  it("opens the add game sheet", async () => {
    renderAt("/library");
    await screen.findByRole("heading", { name: "Library", level: 1 });
    await userEvent.click(screen.getAllByRole("button", { name: "Add game" })[0]!);
    // No server in this test: whether lookups are on can't be checked, so there is no search.
    expect(await screen.findByRole("dialog", { name: "Add game by hand" })).toBeInTheDocument();
  });

  it("shows server status and version from the typed API client", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/api/health")
        ? Response.json({ status: "ok", version: "1.2.3", db: "ok" })
        : Response.json({ error: "Not found" }, { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderAt("/settings");
    expect(await screen.findByText("1.2.3")).toBeInTheDocument();
    expect(screen.getByTestId("server-status")).toHaveTextContent("Running");
    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toContainEqual(expect.stringMatching(/\/api\/health$/));
  });

  it("says when the database is down", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ status: "error", version: "1.2.3", db: "error" }, { status: 503 })),
    );
    renderAt("/settings");
    expect(await screen.findByText("Database error")).toBeInTheDocument();
  });

  it("says when the server is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("offline"))),
    );
    renderAt("/settings");
    expect(await screen.findByText("Can't reach the server")).toBeInTheDocument();
  });
});

describe("destinationFor", () => {
  it("maps paths to nav destinations", () => {
    expect(destinationFor("/")).toBe("home");
    expect(destinationFor("/library")).toBe("library");
    expect(destinationFor("/library/42")).toBe("library");
    expect(destinationFor("/games/42")).toBe("discover");
    expect(destinationFor("/libraryx")).toBeNull();
    expect(destinationFor("/nope")).toBeNull();
  });
});
