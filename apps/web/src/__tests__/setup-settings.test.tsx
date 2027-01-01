import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { canonicalTimeZone, localTimeZone } from "@zeta/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatBytes } from "../lib/format.ts";
import { fakeApi, makeEntry } from "../test/fakeApi.ts";
import { renderAt } from "../test/renderAt.tsx";

afterEach(() => vi.unstubAllGlobals());

const sent = (state: ReturnType<typeof fakeApi>, method: string, path: string) =>
  state.requests.filter((r) => r.method === method && r.path === path).map((r) => r.body);

/** Settings saves wait until the returned function is called. */
function holdSettings() {
  const real = globalThis.fetch;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH" && String(input).endsWith("/api/settings")) await released;
    return real(input, init);
  });
  return release;
}

describe("login", () => {
  it("asks for the password, then shows the app", async () => {
    fakeApi({ auth: { enabled: true, authenticated: false, onboarded: true } });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Password"));
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("heading", { name: "Home", level: 1 })).toBeInTheDocument();
  });

  it("goes back to the login screen when the session ends", async () => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true } });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  const devices = [
    { id: "a", name: "Chrome on Android", loggedInAt: "2026-12-01T10:00:00.000Z", lastSeenAt: "2026-12-20T10:00:00.000Z", current: true },
    { id: "b", name: "Firefox on Windows", loggedInAt: "2026-12-02T10:00:00.000Z", lastSeenAt: "2026-12-19T10:00:00.000Z", current: false },
    { id: "c", name: null, loggedInAt: "2026-11-02T10:00:00.000Z", lastSeenAt: null, current: false },
  ];

  it("lists logged-in devices and logs one out", async () => {
    const state = fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true }, devices });
    renderAt("/settings");
    expect(await screen.findByText(/^Chrome on Android\. Logged in/)).toBeInTheDocument();
    expect(screen.getByText("Older login")).toBeInTheDocument();
    expect(screen.getByText(/Gets a name when that device next opens ZETA/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Log out Firefox on Windows" }));
    expect(await screen.findByText("Firefox on Windows is logged out")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log out Firefox on Windows" })).not.toBeInTheDocument();
    expect(sent(state, "DELETE", "/api/auth/devices/b")).toHaveLength(1);
    // One other left: its own button is enough.
    expect(screen.queryByRole("button", { name: "Log out all" })).not.toBeInTheDocument();
    expect(screen.getByText("Don't recognize a device?")).toBeInTheDocument();
  });

  it("says why a device couldn't be logged out, and shows what's true now", async () => {
    const state = fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true }, devices });
    renderAt("/settings");
    const button = await screen.findByRole("button", { name: "Log out Firefox on Windows" });
    state.devices = state.devices.filter((d) => d.id !== "b"); // logged out somewhere else meanwhile
    await userEvent.click(button);
    expect(await screen.findByText("That device is already logged out")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Log out Firefox on Windows" })).not.toBeInTheDocument());
    // The next one that works clears the message.
    await userEvent.click(screen.getByRole("button", { name: "Log out Older login" }));
    expect(await screen.findByText("Older login is logged out")).toBeInTheDocument();
    expect(screen.queryByText("That device is already logged out")).not.toBeInTheDocument();
  });

  it("logs out all other devices", async () => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true }, devices });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Log out all" }));
    expect(await screen.findByText("Every other device is logged out")).toBeInTheDocument();
    expect(screen.queryByText("Older login")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("asks for the password in Home Assistant too, until told to skip it there", async () => {
    const state = fakeApi({ auth: { enabled: true, authenticated: false, onboarded: true, homeAssistant: true }, devices });
    renderAt("/settings");
    await userEvent.type(await screen.findByLabelText("Password"), state.password);
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    const skip = await screen.findByRole("switch", { name: "Skip the password in Home Assistant" });
    expect(skip).not.toBeChecked();
    expect(screen.getByText("This device")).toBeInTheDocument();
    await userEvent.click(skip);
    expect(await screen.findByText(/Here, Home Assistant's login is enough/)).toBeInTheDocument();
    expect(skip).toBeChecked();
    expect(screen.queryByText("This device")).not.toBeInTheDocument();
  });

  it("has nothing to log out of when the password is skipped, and asks for it once that is turned off", async () => {
    fakeApi({
      auth: { enabled: true, authenticated: true, onboarded: true, homeAssistant: true, skipPassword: true },
      devices: devices.map((d) => ({ ...d, current: false })),
    });
    renderAt("/settings");
    expect(await screen.findByRole("button", { name: "Log out Firefox on Windows" })).toBeInTheDocument();
    expect(screen.queryByText("This device")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Log out all" }));
    expect(await screen.findByText("Every device is logged out")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("switch", { name: "Skip the password in Home Assistant" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("offers to skip the password only in Home Assistant, with a password set", async () => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true }, devices });
    renderAt("/settings");
    await screen.findByText("This device");
    expect(screen.queryByText("Skip the password in Home Assistant")).not.toBeInTheDocument();
  });

  it("links to ZETA's own address through Home Assistant", async () => {
    fakeApi({ auth: { enabled: false, authenticated: true, onboarded: true, homeAssistant: true, ownAddress: "http://192.168.1.5:9382" } });
    renderAt("/settings");
    const link = await screen.findByRole("link", { name: "Open" });
    expect(link).toHaveAttribute("href", "http://192.168.1.5:9382");
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("has no such link when that address is off or unknown", async () => {
    fakeApi({ auth: { enabled: false, authenticated: true, onboarded: true, homeAssistant: true } });
    renderAt("/settings");
    await screen.findByText("Sensors");
    expect(screen.queryByText("Open in your browser")).not.toBeInTheDocument();
  });

  it("shows the login screen when any call gets a 401", async () => {
    const state = fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true } });
    renderAt("/");
    await screen.findByRole("heading", { name: "Home", level: 1 });
    state.auth.authenticated = false; // expired on the server
    await userEvent.click(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });
});

describe("first-run setup", () => {
  it("walks through login and lookups, then opens the library", async () => {
    const state = fakeApi({ auth: { enabled: false, authenticated: true, onboarded: false } });
    const router = renderAt("/");
    expect(await screen.findByRole("heading", { name: "Your games, your server" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Get started" }));

    // Login: a password, typed twice.
    expect(await screen.findByRole("heading", { name: "Login" })).toHaveFocus();
    const setPw = screen.getByRole("button", { name: "Set password" });
    expect(setPw).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Password"), "correct horse");
    await userEvent.type(screen.getByLabelText("Confirm password"), "correct horsf");
    expect(screen.getByText("Passwords don't match")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Confirm password"), "{Backspace}e");
    await waitFor(() => expect(setPw).toBeEnabled());
    await userEvent.click(setPw);

    // Time zone: starts on this device's.
    expect(await screen.findByRole("heading", { name: "Time zone" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Time zone")).toHaveValue(localTimeZone());
    await userEvent.selectOptions(screen.getByLabelText("Time zone"), "America/Chicago");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Lookups: stay offline.
    expect(await screen.findByRole("heading", { name: "Game info" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /Fully offline/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    // Bring your games: start fresh.
    expect(await screen.findByRole("heading", { name: "Bring your games" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "You're set" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Go to my library" }));
    expect(await screen.findByRole("heading", { name: "Library", level: 1 })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/library");

    expect(sent(state, "PUT", "/api/auth/password")).toEqual([{ password: "correct horse" }]);
    expect(sent(state, "PATCH", "/api/settings")).toEqual([{ timeZone: "America/Chicago" }]);
    expect(sent(state, "PUT", "/api/lookups/enabled")).toEqual([{ enabled: false }]);
    expect(state.auth).toMatchObject({ enabled: true, onboarded: true });
  });

  it("can leave login off, with a warning", async () => {
    const state = fakeApi({ auth: { enabled: false, authenticated: true, onboarded: false } });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Get started" }));
    await userEvent.click(await screen.findByRole("radio", { name: /No login/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Anyone who can reach this server");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByLabelText("Time zone")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Game info" })).toBeInTheDocument();
    expect(sent(state, "PUT", "/api/auth/password")).toEqual([]);
  });
});

describe("time zone in setup", () => {
  it("keeps the saved zone after a reload", async () => {
    const state = fakeApi({ auth: { enabled: true, authenticated: true, onboarded: false } });
    state.settings.timeZone = "Asia/Tokyo";
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Get started" }));
    await userEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("combobox", { name: "Time zone" })).toHaveValue("Asia/Tokyo");
  });
});

describe("login step in setup", () => {
  it.each([false, true])("says the password can be changed only when it can (locked: %s)", async (locked) => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: false, locked } });
    renderAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Get started" }));
    const note = await screen.findByText(/A password is already set/);
    expect(note.textContent?.includes("Change it any time in Settings")).toBe(!locked);
  });
});

describe("password strength", () => {
  it("meters the password, blocks weak ones and suggests a passphrase", async () => {
    const state = fakeApi();
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    const save = screen.getByRole("button", { name: "Turn on login" });
    const input = screen.getByLabelText("New password");

    await userEvent.type(input, "password1");
    await userEvent.type(screen.getByLabelText("Confirm password"), "password1");
    const meter = await screen.findByRole("meter", { name: "Password strength" });
    expect(meter).toHaveAttribute("aria-valuetext", "Very weak");
    expect(screen.getByText(/heavily used password/)).toBeInTheDocument();
    expect(save).toBeDisabled();

    // Show/hide flips both fields.
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getAllByRole("button", { name: "Show password" })[0]!);
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("type", "text");

    await userEvent.click(screen.getByRole("button", { name: "Suggest a passphrase" }));
    await waitFor(() => expect((input as HTMLInputElement).value).toMatch(/^[a-z]+(-[a-z]+){4}$/));
    const phrase = (input as HTMLInputElement).value;
    expect(screen.getByLabelText("Confirm password")).toHaveValue(phrase);
    expect(screen.getByText(/password manager/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("meter", { name: "Password strength" })).toHaveAttribute("aria-valuetext", "Strong"));
    await userEvent.click(save);
    await waitFor(() => expect(state.password).toBe(phrase));
  });
});

describe("password strength while typing", () => {
  it("keeps the meter on screen between keystrokes", async () => {
    fakeApi();
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await userEvent.type(screen.getByLabelText("New password"), "violin");
    const meter = await screen.findByRole("meter", { name: "Password strength" });
    let unmounts = 0;
    const watch = new MutationObserver(() => {
      if (!meter.isConnected) unmounts++;
    });
    watch.observe(document.body, { childList: true, subtree: true });
    await userEvent.type(screen.getByLabelText("New password"), " ember dusk");
    watch.disconnect();
    expect(unmounts).toBe(0);
    await waitFor(() => expect(meter).toHaveAttribute("aria-valuetext", "Strong"));
  });
});

describe("settings", () => {
  it.each([
    ["/api/auth", "Couldn't check whether login is on"],
    ["/api/updates", "Couldn't load update info"],
  ])("says so when %s doesn't load, and tries again", async (path, title) => {
    fakeApi();
    const real = globalThis.fetch;
    let broken = true;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      broken && new URL(String(input), "http://zeta.test").pathname === path
        ? Promise.resolve(Response.json({ error: "Disk is full" }, { status: 500 }))
        : real(input, init),
    );
    renderAt("/settings");
    const banner = (await screen.findByText(title)).closest("[role=status], [role=alert]") as HTMLElement;
    expect(within(banner).getByText("Disk is full")).toBeInTheDocument();
    // Not a guess, such as "Login is off".
    expect(screen.queryByText("Login is off")?.isConnected ?? false).toBe(path !== "/api/auth");
    broken = false;
    await userEvent.click(within(banner).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(title)).not.toBeInTheDocument());
  });

  it("forgets typed passwords on Cancel, and gives the button focus back", async () => {
    fakeApi();
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect(screen.getByLabelText("New password")).toHaveFocus();
    await userEvent.type(screen.getByLabelText("New password"), "half a pass");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Turn on" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(screen.getByLabelText("New password")).toHaveValue("");
  });

  it("turns login on and changes the password", async () => {
    const state = fakeApi();
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await userEvent.type(screen.getByLabelText("New password"), "correct horse");
    await userEvent.type(screen.getByLabelText("Confirm password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Turn on login" }));
    expect(await screen.findByText("Password is on")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Change" }));
    await userEvent.type(screen.getByLabelText("Current password"), "wrong one");
    await userEvent.type(screen.getByLabelText("New password"), "battery staple");
    await userEvent.type(screen.getByLabelText("Confirm password"), "battery staple");
    await waitFor(() => expect(screen.getByRole("button", { name: "Change password" })).toBeEnabled());
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();
    // A wrong current password must not log me out.
    expect(screen.getByRole("heading", { name: "Settings", level: 1 })).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText("Current password"));
    await userEvent.type(screen.getByLabelText("Current password"), "correct horse");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => expect(state.password).toBe("battery staple"));
  });

  it("offers no password changes when login is locked", async () => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true, locked: true } });
    renderAt("/settings");
    expect(await screen.findByText(/password can't be changed or turned off here/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Turn off" })).not.toBeInTheDocument();
    // Logging out still works.
    expect(await screen.findByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("saves the library view and opens the library in it", async () => {
    const state = fakeApi({ entries: [makeEntry({ game: { title: "Tunic" } })] });
    const router = renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "List" }));
    await waitFor(() => expect(sent(state, "PATCH", "/api/settings")).toEqual([{ libraryView: "list" }]));
    await router.navigate({ to: "/library" });
    await screen.findByText("Tunic");
    expect(screen.getByRole("button", { name: "Show as grid" })).toBeInTheDocument();
  });

  it("saves the time zone only on Save, and offers this device's", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const select = await screen.findByRole("combobox", { name: "Server time zone" });
    expect(select).toHaveAccessibleDescription(/start and finish dates/);
    expect(screen.queryByRole("button", { name: /Use this device's/ })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, "Asia/Seoul");
    await userEvent.selectOptions(select, "Asia/Tokyo");
    expect(sent(state, "PATCH", "/api/settings")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Save time zone" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save time zone" })).not.toBeInTheDocument());
    await waitFor(() => expect(select).toHaveFocus());
    await userEvent.click(screen.getByRole("button", { name: /Use this device's/ }));
    await waitFor(() => expect(select).toHaveValue(localTimeZone()));
    expect(sent(state, "PATCH", "/api/settings")).toEqual([{ timeZone: "Asia/Tokyo" }, { timeZone: localTimeZone() }]);
  });

  it("knows a zone the server spells another way", async () => {
    // This runtime's own spelling is one of the two; the server sends the other.
    const mine = canonicalTimeZone("Asia/Kolkata")!;
    const other = mine === "Asia/Kolkata" ? "Asia/Calcutta" : "Asia/Kolkata";
    const state = fakeApi();
    state.settings.timeZone = other;
    renderAt("/settings");
    const select = await screen.findByRole("combobox", { name: "Server time zone" });
    expect(select).toHaveValue(mine);
    expect(screen.queryByRole("button", { name: "Save time zone" })).not.toBeInTheDocument();
    expect(within(select).getAllByRole("option", { name: "Kolkata" })).toHaveLength(1);
    expect(within(select).queryByRole("option", { name: "Calcutta" })).not.toBeInTheDocument();
  });

  it("applies a custom theme and resets it", async () => {
    const state = fakeApi();
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
    const box = screen.getByLabelText("Theme JSON");
    await userEvent.clear(box);
    await userEvent.type(box, "not json");
    await userEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    expect(screen.getByText("That isn't valid JSON")).toBeInTheDocument();

    await userEvent.clear(box);
    // Braces are special characters for userEvent.type, so paste instead.
    box.focus();
    await userEvent.paste('{"name":"Mine","color":{"accent":"#ff0066","bg":"url(http://evil)"}}');
    await userEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Mine"));
    // Only what it changes, and the unsafe value was dropped.
    expect(sent(state, "PATCH", "/api/settings")).toEqual([{ theme: { base: "zeta", name: "Mine", color: { accent: "#ff0066" } } }]);

    // Back to a shipped theme. Mine is only a tap on Undo away.
    await userEvent.click(screen.getByRole("button", { name: "ZETA Default" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "ZETA Default"));
    expect(screen.queryByRole("button", { name: "Mine (custom)" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Mine"));
    expect(screen.getByRole("button", { name: "Mine (custom)" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the theme on the login screen after logging out", async () => {
    fakeApi({ auth: { enabled: true, authenticated: true, onboarded: true } });
    renderAt("/settings");
    await userEvent.click(await screen.findByRole("button", { name: "Cartridge" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Cartridge"));
    await userEvent.click(await screen.findByRole("button", { name: "Log out" }));
    await screen.findByRole("heading", { name: "Welcome back" });
    expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Cartridge");
  });

  it("switches between the themes ZETA ships with, saving only which one", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const themes = within(await screen.findByRole("group", { name: "Theme" }));
    await waitFor(() => expect(themes.getByRole("button", { name: "ZETA Default" })).toHaveAttribute("aria-pressed", "true"));
    await userEvent.click(themes.getByRole("button", { name: "Cartridge" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "Cartridge"));
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(themes.getByRole("button", { name: "Cartridge" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    await userEvent.click(themes.getByRole("button", { name: "ZETA Default" }));
    await waitFor(() => expect(document.querySelector("[data-zeta-theme]")).toHaveAttribute("data-zeta-theme", "ZETA Default"));
    expect(sent(state, "PATCH", "/api/settings")).toEqual([{ theme: { base: "cartridge" } }, { theme: null }]);
  });

  it("keeps a theme's base, and knows a shipped theme when it's pasted", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const apply = async (edit: (json: string) => string) => {
      await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
      const box = screen.getByLabelText<HTMLTextAreaElement>("Theme JSON");
      const text = edit(box.value);
      await userEvent.clear(box);
      box.focus();
      await userEvent.paste(text);
      await userEvent.click(screen.getByRole("button", { name: "Apply theme" }));
      await waitFor(() => expect(screen.queryByLabelText("Theme JSON")).not.toBeInTheDocument());
    };
    await apply(() => '{"base":"cartridge"}');
    expect(screen.getByRole("button", { name: "Cartridge" })).toHaveAttribute("aria-pressed", "true");
    // Unchanged: still the shipped one.
    await apply((json) => json);
    expect(screen.getByRole("button", { name: "Cartridge" })).toHaveAttribute("aria-pressed", "true");
    await apply((json) => json.replace("#B81D5B", "#004488"));
    expect(screen.getByRole("button", { name: "My theme (custom)" })).toHaveAttribute("aria-pressed", "true");
    expect(sent(state, "PATCH", "/api/settings")).toEqual([
      { theme: { base: "cartridge" } },
      { theme: { base: "cartridge" } },
      { theme: { base: "cartridge", name: "My theme", color: { accent: "#004488" } } },
    ]);
  });

  it("takes a second tap on a theme while the first is saving", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const themes = within(await screen.findByRole("group", { name: "Theme" }));
    await waitFor(() => expect(themes.getByRole("button", { name: "ZETA Default" })).toHaveAttribute("aria-pressed", "true"));
    const release = holdSettings();
    await userEvent.click(themes.getByRole("button", { name: "Cartridge" }));
    expect(themes.getByRole("button", { name: "Cartridge" })).toHaveAttribute("aria-pressed", "true");
    // Customize starts from the theme that's on its way, not a mix of both.
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Theme JSON").value).toContain('"bg": "#E3E2DC"');
    await userEvent.click(themes.getByRole("button", { name: "ZETA Default" }));
    release();
    await waitFor(() => expect(sent(state, "PATCH", "/api/settings")).toEqual([{ theme: { base: "cartridge" } }, { theme: null }]));
    await waitFor(() => expect(state.settings.theme).toBeNull());
    expect(themes.getByRole("button", { name: "ZETA Default" })).toHaveAttribute("aria-pressed", "true");
  });

  it("offers Undo for my theme even after I've left Settings", async () => {
    const state = fakeApi();
    const mine = { base: "zeta", name: "Mine", color: { accent: "#ff0066" } };
    state.settings.theme = mine;
    renderAt("/settings");
    const chip = await screen.findByRole("button", { name: "Cartridge" });
    await screen.findByRole("button", { name: "Mine (custom)" });
    const release = holdSettings();
    await userEvent.click(chip);
    await userEvent.click(screen.getAllByRole("link", { name: "Library" })[0]!);
    await waitFor(() => expect(chip).not.toBeInTheDocument());
    release();
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(state.settings.theme).toEqual(mine));
  });

  it("saves the platforms and storefronts I own", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const platforms = await screen.findByRole("group", { name: "Platforms" });
    await userEvent.click(within(platforms).getByRole("button", { name: "PC" }));
    await waitFor(() => expect(sent(state, "PATCH", "/api/settings")).toEqual([{ platforms: ["PC"] }]));
    await userEvent.type(screen.getByLabelText("Add to storefronts and formats"), "Humble{Enter}");
    await waitFor(() => expect(sent(state, "PATCH", "/api/settings")).toContainEqual({ storefronts: ["Humble"] }));
  });

  it("offers the export and backs up on demand", async () => {
    fakeApi();
    renderAt("/settings");
    expect(await screen.findByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/data/export");
    expect(await screen.findByText(/No backup yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back up now" }));
    expect(await screen.findByText(/Last backup/)).toBeInTheDocument();
  });

  it("shows the space ZETA takes, and measures it again after a backup", async () => {
    const state = fakeApi();
    renderAt("/settings");
    const storage = await screen.findByTestId("storage");
    await waitFor(() => expect(storage).toHaveTextContent("1.3 GB"));
    expect(
      within(storage)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Game art1.3 GB", "Image cache60 MB", "Backups2 MB", "Database400 kB"]);
    state.storage = { ...state.storage, total: 1_500_000_000 };
    await userEvent.click(screen.getByRole("button", { name: "Back up now" }));
    await waitFor(() => expect(storage).toHaveTextContent("1.5 GB"));
  });

  it("says why the space couldn't be measured, and tries again", async () => {
    const state = fakeApi();
    state.storageError = "Couldn't read ZETA's files: EACCES: permission denied, scandir '/data/backups'";
    renderAt("/settings");
    const banner = (await screen.findByText("Couldn't measure storage", undefined, { timeout: 4000 })).closest<HTMLElement>("[role]")!;
    expect(banner).toHaveTextContent(state.storageError);
    expect(screen.getByTestId("server-status")).toHaveTextContent("Running");
    expect(screen.getByText("1.2.3")).toBeInTheDocument();
    state.storageError = null;
    await userEvent.click(within(banner).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("storage")).toHaveTextContent("1.3 GB"));
    expect(screen.queryByText("Couldn't measure storage")).not.toBeInTheDocument();
  });

  it("writes sizes the way people read them", () => {
    const sizes = [0, 2, 177_000, 9_440_000, 312_400_000, 999_600_000, 12_300_000_000];
    expect(sizes.map(formatBytes)).toEqual(["0 kB", "1 kB", "177 kB", "9.4 MB", "312 MB", "1 GB", "12 GB"]);
  });

  it("says there is no telemetry", async () => {
    fakeApi();
    renderAt("/settings");
    expect(await screen.findByText(/No telemetry/)).toBeInTheDocument();
  });
});
