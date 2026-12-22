import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { landedReel, RandomPick, type ReelGame, restingReel, spinReel } from "../index";

const games: ReelGame[] = Array.from({ length: 6 }, (_, i) => ({ id: String(i), title: `Game ${i}` }));
const ids = (list: ReelGame[]) => list.map((g) => g.id);

afterEach(() => vi.unstubAllGlobals());

describe("reel", () => {
  it("lands on the winner, which rides by only once", () => {
    const rest = restingReel(games);
    const winner = games[2]!;
    const run = spinReel(games, winner, rest);
    expect(run.covers[run.end]).toBe(winner);
    // Past the covers already showing, the winner is only at the end; covers follow it.
    expect(ids(run.covers.slice(rest.covers.length)).filter((id) => id === winner.id)).toHaveLength(1);
    expect(run.covers.length).toBeGreaterThan(run.end + 1);
  });

  it("starts the next spin on the covers already showing", () => {
    const first = landedReel(spinReel(games, games[1]!, restingReel(games)));
    const next = spinReel(games, games[4]!, first);
    expect(ids(next.covers.slice(0, 7))).toEqual(ids(first.covers.slice(first.end - 3, first.end + 4)));
    expect(next.covers[next.start]).toBe(first.covers[first.end]);
  });

  it("works with one game, and with none", () => {
    const one = spinReel(games.slice(0, 1), games[0]!, restingReel(games.slice(0, 1)));
    expect(one.covers[one.end]).toBe(games[0]);
    expect(restingReel([]).covers).toEqual([]);
  });
});

describe("RandomPick", () => {
  const rest = restingReel(games);
  const base = { count: 6, result: null, onLanded: () => {}, onOpen: () => {} };
  const flick = (dx: number, dy = 0) => {
    const reel = screen.getByTestId("cover-reel");
    fireEvent(reel, new MouseEvent("pointerdown", { bubbles: true, clientX: 200, clientY: 100 }));
    fireEvent(reel, new MouseEvent("pointerup", { bubbles: true, clientX: 200 + dx, clientY: 100 + dy }));
  };

  it("spins on a flick or a tap, but not on a scroll", () => {
    const onSpin = vi.fn();
    render(<RandomPick {...base} run={rest} onSpin={onSpin} />);
    flick(10, 90);
    expect(onSpin).not.toHaveBeenCalled();
    flick(-80, 5);
    flick(1, 1);
    expect(onSpin).toHaveBeenCalledTimes(2);
  });

  it("opens the pick on a tap, and spins again on a flick", () => {
    const onSpin = vi.fn();
    const onOpen = vi.fn();
    render(<RandomPick {...base} run={rest} result={games[3]!} onSpin={onSpin} onOpen={onOpen} />);
    expect(screen.getByRole("status")).toHaveTextContent("Picked Game 3");
    flick(0);
    expect(onOpen).toHaveBeenCalledWith(games[3]);
    expect(onSpin).not.toHaveBeenCalled();
    flick(80);
    expect(onSpin).toHaveBeenCalledOnce();
  });

  it("ignores more spins while spinning, and lands at once with reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const onSpin = vi.fn();
    const onLanded = vi.fn();
    render(<RandomPick {...base} run={spinReel(games, games[0]!, rest)} onSpin={onSpin} onLanded={onLanded} />);
    fireEvent.click(screen.getByRole("button", { name: "Spinning…" }));
    flick(80);
    expect(onSpin).not.toHaveBeenCalled();
    await waitFor(() => expect(onLanded).toHaveBeenCalledOnce());
  });
});
