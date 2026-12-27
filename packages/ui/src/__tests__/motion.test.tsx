import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountUp } from "../components/atoms/CountUp";
import { FinishMoment } from "../components/organisms/FinishMoment";
import { NowPlayingHero } from "../components/organisms/NowPlayingHero";
import { Sheet } from "../components/organisms/Sheet";
import { sampleGames } from "../stories/fixtures";

afterEach(() => vi.unstubAllGlobals());

describe("pulling a Sheet down", () => {
  // jsdom only captures pointers it knows, and these are made up.
  beforeEach(() => {
    // A phone: jsdom's window is wide enough for the centered dialog.
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  /** jsdom has no layout: the sheet is 400px tall. */
  const open = (onOpenChange = vi.fn()) => {
    render(
      <Sheet open onOpenChange={onOpenChange} title="Log session">
        <p>Body</p>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");
    Object.defineProperty(sheet, "offsetHeight", { value: 400 });
    return { sheet, header: screen.getByRole("heading", { name: "Log session" }), onOpenChange };
  };
  const point = (type: "down" | "move" | "up", on: Element, clientY: number) =>
    fireEvent(on, new PointerEvent(`pointer${type}`, { clientY, button: 0, pointerId: 1, isPrimary: true, bubbles: true }));
  const rest = () => act(() => new Promise((done) => setTimeout(done, 120)));

  it("follows the finger, and springs back when let go early", async () => {
    const { sheet, header, onOpenChange } = open();
    point("down", header, 100);
    point("move", header, 160);
    expect(sheet.style.transform).toBe("translateY(60px)");
    await rest();
    point("up", header, 160);
    expect(sheet.style.transform).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes past a third of its height, and comes back if it isn't allowed to", async () => {
    const { sheet, header, onOpenChange } = open();
    point("down", header, 100);
    point("move", header, 300);
    await rest();
    point("up", header, 300);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Its owner kept it open.
    await waitFor(() => expect(sheet.style.transform).toBe(""));
  });

  it("doesn't start from the close button, or go up", () => {
    const { sheet, header } = open();
    const close = screen.getByRole("button", { name: "Close" });
    point("down", close, 100);
    point("move", close, 300);
    expect(sheet.style.transform).toBe("");
    point("down", header, 100);
    point("move", header, 40);
    expect(sheet.style.transform).toBe("");
  });
});

describe("NowPlayingHero", () => {
  const [a, b, c] = sampleGames;
  it("has only the game in front for the keyboard and screen readers", async () => {
    const onLog = vi.fn();
    render(<NowPlayingHero games={[a!, b!]} onLog={onLog} />);
    const hero = screen.getByRole("region", { name: "Now playing" });
    expect(within(hero).getAllByRole("heading")).toHaveLength(1);
    expect(within(hero).getByText("1 of 2 playing")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next game" }));
    expect(within(hero).getByRole("heading")).toHaveTextContent(b!.title);
    await userEvent.click(screen.getByRole("button", { name: "Log session" }));
    expect(onLog).toHaveBeenCalledWith(b);
    // Round again.
    await userEvent.click(screen.getByRole("button", { name: "Next game" }));
    expect(within(hero).getByRole("heading")).toHaveTextContent(a!.title);
  });

  it("goes to the first game when another takes its place", async () => {
    const { rerender } = render(<NowPlayingHero games={[a!, b!]} onLog={() => {}} />);
    const hero = screen.getByRole("region", { name: "Now playing" });
    await userEvent.click(screen.getByRole("button", { name: "Next game" }));
    // Played: it moves to the front, and stays in view.
    rerender(<NowPlayingHero games={[b!, a!]} onLog={() => {}} />);
    expect(within(hero).getByRole("heading")).toHaveTextContent(b!.title);
    expect(within(hero).getByText("1 of 2 playing")).toBeInTheDocument();
  });

  it("stays on the game in view when the others change places", async () => {
    const { rerender } = render(<NowPlayingHero games={[a!, b!, c!]} onLog={() => {}} />);
    const hero = screen.getByRole("region", { name: "Now playing" });
    await userEvent.click(screen.getByRole("button", { name: "Previous game" }));
    expect(within(hero).getByRole("heading")).toHaveTextContent(c!.title);
    rerender(<NowPlayingHero games={[a!, c!, b!]} onLog={() => {}} />);
    expect(within(hero).getByRole("heading")).toHaveTextContent(c!.title);
    expect(within(hero).getByText("2 of 3 playing")).toBeInTheDocument();
    // Finished: the next one takes its place.
    rerender(<NowPlayingHero games={[a!, b!]} onLog={() => {}} />);
    expect(within(hero).getByRole("heading")).toHaveTextContent(b!.title);
  });
});

describe("CountUp", () => {
  it("counts to a new value, but not to its first one", async () => {
    const { container, rerender } = render(<CountUp value={10} />);
    expect(container).toHaveTextContent("10");
    rerender(<CountUp value={90} />);
    expect(container).toHaveTextContent("10");
    await waitFor(() => expect(container).toHaveTextContent("90"), { timeout: 2000 });
  });

  it("goes straight there under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { container, rerender } = render(<CountUp value={90} from={10} />);
    expect(container).toHaveTextContent("90");
    rerender(<CountUp value={120} from={10} />);
    expect(container).toHaveTextContent("120");
  });
});

describe("FinishMoment", () => {
  it("closes on a tap anywhere", async () => {
    const onOpenChange = vi.fn();
    render(<FinishMoment game={sampleGames[0]!} open onOpenChange={onOpenChange} stats={[{ label: "Played", value: 5, from: 0 }]} />);
    // The second tap of a double tap on "Log session".
    await userEvent.click(screen.getByText("Played"));
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(() => new Promise((done) => setTimeout(done, 650)));
    await userEvent.click(screen.getByText("Played"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
