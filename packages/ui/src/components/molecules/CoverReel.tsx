import { type PointerEvent, useEffect, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "../../lib/reducedMotion";
import { type ReelRun, reelEase, reelPose, REEL_SIDE } from "../../lib/reel";
import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";

const SPIN_MS = 3000;
/** Sideways travel (px) that counts as a flick, and the most a tap may wander. */
const FLICK = 28;
const TAP = 8;

export interface CoverReelProps {
  /** A new run with a different start and end spins the reel. At rest otherwise. */
  run: ReelRun;
  /** The reel has stopped on a pick: rings the center cover. */
  landed?: boolean;
  /** The spin stopped on `run.end`. With reduced motion this comes at once. */
  onLanded: () => void;
  /** A cover reached the center (its index), while spinning. */
  onPass?: (index: number) => void;
  /** Flicked sideways. */
  onFlick?: () => void;
  /** Tapped. */
  onTap?: () => void;
  className?: string;
}

/**
 * A reel of covers that spins and slows down onto one. For touch and mouse
 * only: it is hidden from screen readers, so pair it with real buttons and say
 * where it landed.
 */
export function CoverReel({ run, landed, onLanded, onPass, onFlick, onTap, className }: CoverReelProps) {
  const track = useRef<HTMLDivElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const callbacks = useRef({ onLanded, onPass });
  useEffect(() => {
    callbacks.current = { onLanded, onPass };
  });

  // Covers are posed straight on the DOM: a spin is 60 frames a second, too many for React renders.
  useLayoutEffect(() => {
    const items = [...(track.current?.children ?? [])] as HTMLElement[];
    const place = (at: number) => {
      for (const [i, el] of items.entries()) {
        const d = i - at;
        const seen = Math.abs(d) < REEL_SIDE + 0.5;
        el.style.visibility = seen ? "visible" : "hidden";
        if (!seen) continue;
        const pose = reelPose(d);
        el.style.transform = pose.transform;
        el.style.opacity = String(pose.opacity);
        el.style.zIndex = String(pose.zIndex);
      }
    };
    place(run.start);
    if (run.start === run.end) return;

    const still = reducedMotion();
    let began: number | null = null;
    let center = run.start;
    let frame = requestAnimationFrame(function step(now) {
      began ??= now;
      const t = still ? 1 : Math.min(1, (now - began) / SPIN_MS);
      const at = run.start + (run.end - run.start) * reelEase(t);
      place(at);
      if (t === 1) return callbacks.current.onLanded();
      const next = Math.round(at);
      if (next !== center) callbacks.current.onPass?.(next);
      center = next;
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [run]);

  const onPointerUp = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    const from = down.current;
    down.current = null;
    if (!from) return;
    const dx = Math.abs(e.clientX - from.x);
    const dy = Math.abs(e.clientY - from.y);
    if (dx >= FLICK && dx > dy) onFlick?.();
    else if (dx <= TAP && dy <= TAP) onTap?.();
  };

  return (
    <div
      aria-hidden
      data-testid="cover-reel"
      // pan-y: scrolling the page past the reel still works; sideways is ours.
      className={cn("relative h-[190px] squat:h-[150px] cursor-pointer touch-pan-y select-none overflow-clip roomy:h-[300px]", className)}
      onPointerDown={(e) => {
        // Only the main button, and the first finger.
        if (e.button !== 0 || !e.isPrimary) return;
        down.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        down.current = null;
      }}
    >
      {/* No preserve-3d: covers stack by z-index, so a turned neighbor never cuts into the center one. */}
      <div ref={track} className="pointer-events-none absolute inset-0 [perspective:900px]">
        {run.covers.map((g, i) => (
          <span
            // The same game can ride by more than once, and covers never move within a run.
            // biome-ignore lint/suspicious/noArrayIndexKey: the position is the identity
            key={i}
            className="absolute inset-0 m-auto h-fit w-[130px] squat:w-[100px] will-change-transform roomy:w-[206px]"
          >
            <Art src={g.coverUrl} title={g.title} seed={g.artSeed} shape="cover" showTitle className="w-full shadow-float" />
            {landed && i === run.end && (
              <>
                <span className="absolute inset-0 rounded-lg ring-3 ring-accent" />
                <span className="absolute inset-0 animate-reel-land rounded-lg ring-4 ring-accent" />
              </>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
