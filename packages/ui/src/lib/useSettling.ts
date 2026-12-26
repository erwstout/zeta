import { useLayoutEffect, useRef } from "react";

/** Long enough to outlast the second tap of a double tap. */
export const SETTLE_MS = 600;

/**
 * True for a moment after `value` changes. For a button that turns into another
 * one in the same place (Start this game, then Start the next): a late second
 * tap would hit the wrong one, so ignore presses while it settles. `counts`
 * says which changes matter, when not all do.
 */
export function useSettling<T>(value: T, counts: (before: T, after: T) => boolean = () => true): () => boolean {
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const last = useRef(value);
  useLayoutEffect(() => {
    const before = last.current;
    if (before === value) return;
    last.current = value;
    if (counts(before, value)) changedAt.current = performance.now();
  }, [value, counts]);
  return () => performance.now() - changedAt.current < SETTLE_MS;
}
