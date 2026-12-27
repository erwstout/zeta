import { useCallback, useState } from "react";

const NONE: ReadonlySet<never> = new Set();

/** Picking rows of a list to change together. `toggle`, `select`, `start` and `stop` never change, so memoized rows stay as they are. */
export function useSelection<T>() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<T>>(NONE);
  const toggle = useCallback(
    (id: T) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    [],
  );
  /** Adds these to what is selected. */
  const select = useCallback((ids: T[]) => setSelected((prev) => new Set([...prev, ...ids])), []);
  const start = useCallback(() => setSelecting(true), []);
  /** Done: nothing stays selected. */
  const stop = useCallback(() => {
    setSelecting(false);
    setSelected(NONE);
  }, []);
  return { selecting, selected, toggle, select, start, stop };
}
