import { useRef } from "react";

/** What it needs of a useMutation result. */
interface Save {
  error: Error | null;
  /** When it was last sent. 0: never. */
  submittedAt: number;
}

/**
 * The error to show when several saves share one message. An error is old once
 * anything was sent after it showed: the message is then about the newer save.
 */
export function useSaveError(...saves: Save[]): Error | null {
  /** The last send when each error first showed. */
  const shownAt = useRef(new WeakMap<Error, number>());
  const lastSent = Math.max(...saves.map((s) => s.submittedAt));
  const errors = saves.flatMap((s) => s.error ?? []);
  for (const err of errors) if (!shownAt.current.has(err)) shownAt.current.set(err, lastSent);
  return errors.find((err) => shownAt.current.get(err) === lastSent) ?? null;
}
