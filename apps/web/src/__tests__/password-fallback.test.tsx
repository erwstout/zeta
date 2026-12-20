import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { createAppRouter, createQueryClient } from "../router.tsx";
import { fakeApi } from "../test/fakeApi.ts";

// The checker's chunk fails to load (stale tab after an upgrade, flaky Wi-Fi).
vi.mock("@zeta/shared/password", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

describe("password strength check that won't load", () => {
  it("says so and falls back to the server's check instead of hanging on Checking…", async () => {
    const state = fakeApi();
    const queryClient = createQueryClient({ retry: false });
    const router = createAppRouter({ queryClient, history: createMemoryHistory({ initialEntries: ["/settings"] }) });
    render(<App router={router} queryClient={queryClient} />);
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await userEvent.type(screen.getByLabelText("New password"), "violin ember dusk");
    await userEvent.type(screen.getByLabelText("Confirm password"), "violin ember dusk");
    expect(await screen.findByText(/Couldn't load the strength check/)).toBeInTheDocument();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Turn on login" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() => expect(state.password).toBe("violin ember dusk"));
  });
});
