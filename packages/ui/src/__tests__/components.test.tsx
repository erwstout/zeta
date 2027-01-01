import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AppNav,
  Art,
  Button,
  DurationStepper,
  HoursInput,
  GameHero,
  HeroSheet,
  IconButton,
  LibraryGrid,
  NativeSelect,
  NowPlayingHero,
  OptionCard,
  OptionGroup,
  PasswordInput,
  PasswordStrengthMeter,
  QueueCard,
  Sheet,
  StarRating,
  StatusPill,
  UpNextStrip,
  Wordmark,
  formatMinutes,
  hoursText,
  parseHours,
  type GameSummary,
  retryPictures,
} from "../index";

const games: GameSummary[] = [
  { id: "1", title: "Hollow Tide", status: "playing", platform: "Switch", ownership: "Physical", minutesPlayed: 1430 },
  { id: "2", title: "Neon Meridian", status: "playing", platform: "PC" },
  { id: "3", title: "Ashen Crown", status: "backlog" },
];

describe("atoms", () => {
  it("Wordmark reads as ZETA", () => {
    render(<Wordmark />);
    expect(screen.getByRole("img", { name: "ZETA" })).toHaveTextContent("ZETA");
  });

  it("Button defaults to type=button and calls onClick", async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Save
      </Button>,
    );
    const b = screen.getByRole("button", { name: "Save" });
    expect(b).toHaveAttribute("type", "button");
    await userEvent.click(b);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("IconButton always has an accessible name", () => {
    render(<IconButton icon="plus" label="Add game" />);
    expect(screen.getByRole("button", { name: "Add game" })).toBeInTheDocument();
  });

  it("StatusPill shows the status label", () => {
    render(<StatusPill status="completed" />);
    expect(screen.getByText("Completed")).toBeInTheDocument();
  });

  it("Art falls back to a placeholder scene when its image is gone", () => {
    const { container } = render(<Art src="/api/images/gone.png" title="Tunic" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(screen.getByTestId("placeholder-art")).toBeInTheDocument();
    // Whatever kept it from loading is over.
    act(() => retryPictures());
    expect(container.querySelector("img")).toBeInTheDocument();
    expect(screen.queryByTestId("placeholder-art")).not.toBeInTheDocument();
  });

  it("NativeSelect shows a placeholder that can't be picked, then reports a pick", async () => {
    const onValueChange = vi.fn();
    render(
      <NativeSelect
        aria-label="Game"
        placeholder="Pick a game"
        value=""
        onValueChange={onValueChange}
        groups={[{ label: "Playing", options: [{ value: "1", label: "Tunic" }] }]}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Game" });
    expect(select).toHaveDisplayValue("Pick a game");
    expect(screen.getByText("Pick a game")).toBeDisabled();
    await userEvent.selectOptions(select, "Tunic");
    expect(onValueChange).toHaveBeenCalledWith("1");
  });

  it("formats minutes", () => {
    expect(formatMinutes(1430)).toBe("23h 50m");
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(120)).toBe("2h");
  });
});

describe("passwords", () => {
  it("PasswordInput toggles between hidden and shown", async () => {
    render(<PasswordInput aria-label="Password" defaultValue="hunter22" />);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Show password" })).toHaveAttribute("aria-pressed", "true");
  });

  it("PasswordInput can be controlled", async () => {
    const onRevealedChange = vi.fn();
    render(<PasswordInput aria-label="Password" revealed onRevealedChange={onRevealedChange} />);
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(onRevealedChange).toHaveBeenCalledWith(false);
  });

  it("PasswordStrengthMeter lights a bar per score, at least one", () => {
    const { rerender } = render(<PasswordStrengthMeter score={0} label="Very weak" hint="Too common" />);
    const meter = screen.getByRole("meter", { name: "Password strength" });
    expect(meter).toHaveAttribute("aria-valuetext", "Very weak");
    expect(meter.querySelectorAll(".bg-status-dropped")).toHaveLength(1);
    rerender(<PasswordStrengthMeter score={3} label="Good" />);
    expect(meter.querySelectorAll(".bg-status-completed")).toHaveLength(3);
    expect(screen.getByText("Good")).toBeInTheDocument();
  });
});

describe("molecules", () => {
  it("StarRating: tap = full, again = half, again = clear; arrows step by half", async () => {
    function Harness() {
      const [v, setV] = useState(0);
      return <StarRating value={v} onChange={setV} />;
    }
    const { container } = render(<Harness />);
    const slider = screen.getByRole("slider");
    const stars = container.querySelectorAll("[data-star]");
    await userEvent.click(stars[2]!);
    expect(slider).toHaveAttribute("aria-valuenow", "3");
    await userEvent.click(stars[2]!);
    expect(slider).toHaveAttribute("aria-valuenow", "2.5");
    await userEvent.click(stars[2]!);
    expect(slider).toHaveAttribute("aria-valuenow", "0");
    slider.focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(slider).toHaveAttribute("aria-valuenow", "1.5");
  });

  it("DurationStepper steps by 15 and never goes below 0", async () => {
    const onChange = vi.fn();
    render(<DurationStepper minutes={0} onChange={onChange} />);
    expect(screen.getByRole("button", { name: /Less time/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /More time/ }));
    expect(onChange).toHaveBeenCalledWith(15);
  });

  it("DurationStepper stops at its limit", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<DurationStepper minutes={50} max={60} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: /More time/ }));
    expect(onChange).toHaveBeenCalledWith(60);
    rerender(<DurationStepper minutes={60} max={60} onChange={onChange} />);
    expect(screen.getByRole("button", { name: /More time/ })).toBeDisabled();
  });
});

describe("HoursInput", () => {
  it("takes typed hours, steps by one and picks presets", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<HoursInput label="Hours" minutes={0} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "One hour less" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "Hours" }), "1.5");
    expect(onChange).toHaveBeenLastCalledWith(90);
    rerender(<HoursInput label="Hours" minutes={90} onChange={onChange} />);
    // Typing isn't overwritten by its own value coming back.
    expect(screen.getByRole("textbox", { name: "Hours" })).toHaveValue("1.5");
    await userEvent.click(screen.getByRole("button", { name: "One hour more" }));
    expect(onChange).toHaveBeenLastCalledWith(120);
    await userEvent.click(screen.getByRole("button", { name: "25h" }));
    expect(onChange).toHaveBeenLastCalledWith(1500);
    rerender(<HoursInput label="Hours" minutes={1500} onChange={onChange} />);
    expect(screen.getByRole("textbox", { name: "Hours" })).toHaveValue("25");
  });

  it("steps to the next whole hour", async () => {
    const onChange = vi.fn();
    render(<HoursInput label="Hours" minutes={90} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "One hour more" }));
    expect(onChange).toHaveBeenLastCalledWith(120);
    await userEvent.click(screen.getByRole("button", { name: "One hour less" }));
    expect(onChange).toHaveBeenLastCalledWith(60);
  });

  it("reports 0, not a capped value, for too many hours", async () => {
    const onChange = vi.fn();
    render(<HoursInput label="Hours" minutes={0} max={600} onChange={onChange} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Hours" }), "20");
    expect(onChange).toHaveBeenLastCalledWith(0);
    expect(screen.getByRole("textbox", { name: "Hours" })).toHaveAttribute("aria-invalid", "true");
  });
});

describe("organisms", () => {
  it("NowPlayingHero cycles games and logs the current one", async () => {
    const onLog = vi.fn();
    render(<NowPlayingHero games={games.slice(0, 2)} onLog={onLog} />);
    expect(screen.getByText("1 of 2 playing")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next game" }));
    expect(screen.getByRole("heading", { name: "Neon Meridian" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Log session/ }));
    expect(onLog).toHaveBeenCalledWith(games[1]);
  });

  it("NowPlayingHero empty state offers Up next", async () => {
    const onOpenUpNext = vi.fn();
    render(<NowPlayingHero games={[]} onLog={() => {}} onOpenUpNext={onOpenUpNext} />);
    await userEvent.click(screen.getByRole("button", { name: /Open Up next/ }));
    expect(onOpenUpNext).toHaveBeenCalled();
  });

  it("UpNextStrip ignores a second tap that lands on the next game's Start", async () => {
    const onStart = vi.fn();
    const { rerender } = render(<UpNextStrip games={games} onStart={onStart} />);
    await userEvent.click(screen.getByRole("button", { name: "Start Hollow Tide" }));
    rerender(<UpNextStrip games={games.slice(1)} onStart={onStart} />);
    await userEvent.click(screen.getByRole("button", { name: "Start Neon Meridian" }));
    expect(onStart).toHaveBeenCalledOnce();
    await new Promise((r) => setTimeout(r, 650));
    await userEvent.click(screen.getByRole("button", { name: "Start Neon Meridian" }));
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it("HeroSheet renders its children and merges className", () => {
    render(
      <HeroSheet className="px-5">
        <p>Details</p>
      </HeroSheet>,
    );
    const sheet = screen.getByText("Details").parentElement!;
    expect(sheet).toHaveClass("-mt-sheet-overlap", "px-5");
    expect(sheet.style.borderTopLeftRadius).toContain("--hero-p");
  });

  it("GameHero shows a label in place of the status", () => {
    const { status: _, ...game } = games[0]!;
    render(<GameHero game={game} label="Not in your library" />);
    expect(screen.getByText("Not in your library")).toBeInTheDocument();
    expect(screen.queryByText("Playing")).not.toBeInTheDocument();
  });

  it("GameHero collapse pins the hero and keeps one title heading", () => {
    const { container } = render(<GameHero game={games[0]!} overlap collapse />);
    expect(container.querySelector("section")).toHaveClass("sticky", "top-0");
    expect(screen.getAllByRole("heading", { name: "Hollow Tide" })).toHaveLength(1);
  });

  it("GameHero collapse turns movement off under reduced motion and pads page scroll", () => {
    const matchMedia = vi.fn((query: string) => ({ matches: true, media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("matchMedia", matchMedia);
    try {
      const { container, unmount } = render(<GameHero game={games[0]!} overlap collapse />);
      expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
      expect(container.querySelector("section")!.style.getPropertyValue("--hero-motion")).toBe("0");
      expect(document.documentElement.style.scrollPaddingTop).toBe("0px");
      unmount();
      expect(document.documentElement.style.scrollPaddingTop).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("QueueCard disables moves past the ends", () => {
    render(<QueueCard game={games[2]!} position={1} total={1} onMove={() => {}} />);
    expect(screen.getByRole("button", { name: "Move Ashen Crown up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Ashen Crown down" })).toBeDisabled();
  });

  it("QueueCard keeps its buttons out of drag starts", () => {
    render(<QueueCard game={games[2]!} position={1} total={2} onMove={() => {}} onStart={() => {}} onRemove={() => {}} handleRef={() => {}} />);
    for (const name of ["Start", "Remove Ashen Crown from Up next", "Move Ashen Crown up", "Move Ashen Crown down"]) {
      expect(screen.getByRole("button", { name }).closest("[data-drag-ignore]")).not.toBeNull();
    }
    // The title opens the game on a click but still drags.
    expect(screen.getByRole("button", { name: /^Ashen Crown/ }).closest("[data-drag-ignore]")).toBeNull();
  });

  it("LibraryGrid toggles selection in select mode", async () => {
    const onToggle = vi.fn();
    render(<LibraryGrid games={games} selecting selectedIds={new Set(["1"])} onToggleSelect={onToggle} />);
    const first = screen.getByRole("button", { name: /Hollow Tide/ });
    expect(first).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: /Ashen Crown/ }));
    expect(onToggle).toHaveBeenCalledWith(games[2]);
  });

  it("Sheet renders an accessible dialog and closes", async () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange} title="Log a session">
        <p>body</p>
      </Sheet>,
    );
    expect(screen.getByRole("dialog", { name: "Log a session" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("review fixes", () => {
  it("LibraryGrid list view exposes selection state", () => {
    render(<LibraryGrid games={games} view="list" selecting selectedIds={new Set(["1"])} onToggleSelect={() => {}} />);
    expect(screen.getByRole("button", { name: /Hollow Tide/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Ashen Crown/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("Sheet portal carries the active theme", async () => {
    const { ThemeProvider } = await import("../theme/ThemeProvider");
    render(
      <ThemeProvider theme={{ color: { accent: "#00ffcc" } }}>
        <Sheet open onOpenChange={() => {}} title="Themed">
          <p>x</p>
        </Sheet>
      </ThemeProvider>,
    );
    expect(screen.getByRole("dialog").style.getPropertyValue("--zeta-color-accent")).toBe("#00ffcc");
  });
});

describe("AppNav", () => {
  it("renders buttons that call onNavigate by default", async () => {
    const onNavigate = vi.fn();
    render(<AppNav layout="bottom" active="home" onNavigate={onNavigate} onAdd={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Library" }));
    expect(onNavigate).toHaveBeenCalledWith("library");
    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });

  it("renders real links with renderLink, and no current item when active is null", () => {
    render(<AppNav layout="sidebar" active={null} onAdd={() => {}} renderLink={({ destination, ...props }) => <a href={`/${destination}`} {...props} />} />);
    expect(screen.getByRole("link", { name: "Library" })).toHaveAttribute("href", "/library");
    expect(screen.getAllByRole("link").filter((a) => a.hasAttribute("aria-current"))).toHaveLength(0);
  });

  it("requires renderLink or onNavigate", () => {
    // @ts-expect-error neither renderLink nor onNavigate
    const nav = <AppNav active="home" onAdd={() => {}} />;
    expect(nav).toBeTruthy();
  });
});

describe("OptionGroup", () => {
  it("moves focus with the arrow keys, and only picks on Enter", async () => {
    const onSelect = vi.fn();
    render(
      <OptionGroup aria-label="Start">
        {["One", "Two", "Three"].map((title) => (
          <OptionCard key={title} title={title} onSelect={() => onSelect(title)} />
        ))}
      </OptionGroup>,
    );
    screen.getByRole("radio", { name: "One" }).focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("radio", { name: "Three" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("radio", { name: "Two" })).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledExactlyOnceWith("Two");
  });
});

describe("hours", () => {
  it("shows red for hours that could mean thousands", async () => {
    const onChange = vi.fn();
    render(<HoursInput label="Hours" minutes={0} onChange={onChange} />);
    const box = screen.getByRole("textbox", { name: "Hours" });
    await userEvent.type(box, "1,000");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(onChange).toHaveBeenLastCalledWith(0);
  });

  it("reads typed hours, with a point or a comma", () => {
    expect(parseHours("1.5")).toBe(90);
    expect(parseHours("1,5")).toBe(90);
    for (const bad of ["", " ", "0", "-2", "abc", "1,2,3", "1,000"]) expect(parseHours(bad)).toBeNull();
  });

  it("writes minutes back as hours", () => {
    expect(hoursText(90)).toBe("1.5");
    expect(hoursText(0)).toBe("");
  });
});
