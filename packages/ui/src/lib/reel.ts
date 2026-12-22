/** The least a cover needs to ride the reel. */
export interface ReelGame {
  id: string;
  title: string;
  coverUrl?: string | null;
  /** Picks the placeholder scene when there is no art (see GameSummary.artSeed). */
  artSeed?: string;
}

/** One spin: the covers in a row, where the reel starts, and where it lands. At rest `start` equals `end`. */
export interface ReelRun {
  covers: ReelGame[];
  start: number;
  end: number;
}

/** Covers drawn on each side of the center one. */
export const REEL_SIDE = 3;
/** Covers that fly past in one spin. */
const REEL_TRAVEL = 24;

export type Rng = () => number;

/** A shuffled copy (Fisher–Yates). */
export function shuffled<T>(list: readonly T[], rng: Rng = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** `n` covers from the games, going round again when there are too few. */
function fill(games: readonly ReelGame[], n: number, rng: Rng): ReelGame[] {
  const deck = shuffled(games, rng);
  return deck.length ? Array.from({ length: n }, (_, i) => deck[i % deck.length]!) : [];
}

/** A reel at rest, on a cover of its own choosing. */
export function restingReel(games: readonly ReelGame[], rng?: Rng): ReelRun {
  return { covers: fill(games, REEL_SIDE * 2 + 1, rng ?? Math.random), start: REEL_SIDE, end: REEL_SIDE };
}

/** The next spin: starts on the covers `from` shows now, so nothing jumps, and lands on `winner`. */
export function spinReel(games: readonly ReelGame[], winner: ReelGame, from: ReelRun, rng: Rng = Math.random): ReelRun {
  const showing = from.covers.slice(Math.max(0, from.end - REEL_SIDE), from.end + REEL_SIDE + 1);
  // The winner shows up once, at the end, unless it is the only game.
  const others = games.filter((g) => g.id !== winner.id);
  const deck = fill(others.length ? others : [winner], REEL_TRAVEL - REEL_SIDE - 1 + REEL_SIDE, rng);
  const before = deck.slice(0, REEL_TRAVEL - REEL_SIDE - 1);
  const start = Math.min(REEL_SIDE, from.end);
  return {
    covers: [...showing, ...before, winner, ...deck.slice(before.length)],
    start,
    end: showing.length + before.length,
  };
}

/** A reel at rest where a spin landed. */
export const landedReel = (run: ReelRun): ReelRun => ({ ...run, start: run.end });

/** Fast off the mark, then a long, slow last few covers. */
export const reelEase = (t: number) => 1 - (1 - t) ** 4;

/**
 * Where a cover sits when it is `d` covers from the center: like records in a
 * crate, the center one facing you. It is full size and the rest are smaller,
 * so no cover is ever scaled up (that would blur it).
 */
export function reelPose(d: number) {
  const a = Math.abs(d);
  const near = Math.min(a, 1);
  const far = Math.max(0, a - 1);
  const side = Math.sign(d);
  return {
    transform: `translateX(${(side * (near * 77 + far * 48)).toFixed(2)}%) rotateY(${(-side * near * 42).toFixed(2)}deg) scale(${(1 - near * 0.27 - far * 0.05).toFixed(3)})`,
    opacity: Math.max(0, Math.min(1, REEL_SIDE + 0.5 - a)) * (1 - near * 0.3),
    zIndex: 100 - Math.round(a * 10),
  };
}
