import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { reducedMotion } from "./reducedMotion";

/** Tells each slide how far it is from the middle when the track is at slide `at`. */
function pose(track: HTMLElement, at: number) {
  const still = reducedMotion();
  for (const [i, slide] of ([...track.children] as HTMLElement[]).entries()) {
    slide.style.setProperty("--slide-p", still ? "0" : Math.max(-1, Math.min(1, at - i)).toFixed(4));
  }
}

/**
 * Drives a row of full-width slides that scrolls sideways and snaps (CSS scroll snap does the swiping).
 * Keeps `index` and the scroll position in step, and writes `--slide-p` on each slide as it moves: how far
 * it is from the middle, in slide widths (0 in place, 1 gone to the left, -1 waiting on the right).
 * Under reduced motion it stays 0.
 */
export function useSwipeTrack(
  track: RefObject<HTMLElement | null>,
  index: number,
  count: number,
  /** What the first slide shows: another one there means they changed places. */
  first: string | undefined,
  onIndex: (index: number) => void,
) {
  /** The slide a button is taking us to. The ones passed on the way don't count. */
  const heading = useRef<number | null>(null);
  const latest = useRef({ index, onIndex });
  useEffect(() => {
    latest.current = { index, onIndex };
  });

  const hasSlides = count > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: hasSlides stands for the element behind the ref
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const width = el.clientWidth;
      if (!width) return;
      const at = el.scrollLeft / width;
      pose(el, at);
      if (heading.current !== null) {
        if (Math.abs(at - heading.current) < 0.02) heading.current = null;
        return;
      }
      const nearest = Math.round(at);
      if (nearest !== latest.current.index) latest.current.onIndex(nearest);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    // A finger or wheel takes over from a button.
    const takeOver = () => {
      heading.current = null;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", takeOver, { passive: true });
    el.addEventListener("wheel", takeOver, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", takeOver);
      el.removeEventListener("wheel", takeOver);
    };
    // The track is only on the page while there are slides.
  }, [track, hasSlides]);

  // The slides changed (a game was finished, started, or played again): stay on the one we say we're on.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the slides change; swipes and buttons move it themselves
  useLayoutEffect(() => {
    heading.current = null;
    const el = track.current;
    if (!el) return;
    el.scrollLeft = index * el.clientWidth;
    pose(el, index);
  }, [count, first, track]);

  /** Glide to a slide. */
  return useCallback(
    (to: number) => {
      const el = track.current;
      if (!el) return;
      heading.current = to;
      el.scrollTo?.({ left: to * el.clientWidth, behavior: reducedMotion() ? "instant" : "smooth" });
    },
    [track],
  );
}
