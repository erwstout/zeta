import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SensorsStatus } from "@zeta/shared";
import { describe, expect, it } from "vitest";
import { fakeApi } from "../test/fakeApi.ts";
import { renderAt } from "../test/renderAt.tsx";

const status = (over: Partial<SensorsStatus> = {}): SensorsStatus => ({
  enabled: false,
  removing: false,
  available: true,
  homeAssistant: true,
  connection: "off",
  error: null,
  ...over,
});

describe("Home Assistant sensors in Settings", () => {
  it("says who can see them before they're turned on, then where to find them", async () => {
    const state = fakeApi({ sensors: status() });
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Sensors" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/Off by default.*cover.*last session.*finished.*Anyone who can see your Home Assistant/);
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeChecked());
    expect(toggle).toHaveAccessibleDescription(/^Connected\./);
    expect(state.requests.filter((r) => r.path === "/api/sensors/enabled").map((r) => r.body)).toEqual([{ enabled: true }]);
  });

  it.each([
    [true, "Needs the Mosquitto broker app"],
    [false, "Needs an MQTT broker"],
  ])("can't be turned on without a broker (as a Home Assistant app: %s)", async (homeAssistant, title) => {
    fakeApi({ sensors: status({ available: false, homeAssistant }) });
    renderAt("/settings");
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Sensors" })).toBeDisabled();
  });

  it("says when they're off but still in Home Assistant", async () => {
    fakeApi({ sensors: status({ removing: true, connection: "failed", error: "Couldn't reach the MQTT broker" }) });
    renderAt("/settings");
    const toggle = await screen.findByRole("switch", { name: "Sensors" });
    await waitFor(() => expect(toggle).toHaveAccessibleDescription(/still in Home Assistant/));
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("Couldn't reach the MQTT broker")).toBeInTheDocument();
  });

  it("can be turned off when the broker is gone, and says why it isn't connected", async () => {
    fakeApi({ sensors: status({ enabled: true, connection: "failed", error: "Couldn't reach the MQTT broker" }) });
    renderAt("/settings");
    expect(await screen.findByText("Couldn't reach the MQTT broker")).toBeInTheDocument();
    const toggle = screen.getByRole("switch", { name: "Sensors" });
    expect(toggle).toBeEnabled();
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(screen.queryByText("Couldn't reach the MQTT broker")).not.toBeInTheDocument();
  });
});
