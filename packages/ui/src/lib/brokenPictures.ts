import { useState, useSyncExternalStore } from "react";

/** Goes up each time broken pictures get another try. */
let round = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Pictures that didn't load are tried again: call it when the reason they didn't is gone. */
export function retryPictures() {
  round++;
  for (const listener of listeners) listener();
}

/** Whether the picture at `src` failed to load, and what to call when it does. A new `src` starts over. */
export function useBrokenPicture(src: string | null | undefined): [broken: boolean, onError: () => void] {
  const now = useSyncExternalStore(
    subscribe,
    () => round,
    () => round,
  );
  const [failed, setFailed] = useState<{ src: typeof src; round: number } | null>(null);
  return [failed !== null && failed.src === src && failed.round === now, () => setFailed({ src, round: now })];
}
