import { errorMessage } from "./errors.ts";
import { log } from "./log.ts";

/**
 * Runs `check` now (or after `firstAfterMs`) and then every `everyMs`, without keeping the process
 * alive. `check` decides whether anything is due; its errors are logged as
 * "`what` failed". Returns how to stop.
 */
export function repeat(what: string, everyMs: number, check: () => Promise<unknown>, firstAfterMs = 0): () => void {
  const tick = () => void check().catch((err: unknown) => log.warn(`${what} failed: ${errorMessage(err)}`));
  if (!firstAfterMs) tick();
  const first = firstAfterMs ? setTimeout(tick, firstAfterMs).unref() : undefined;
  const timer = setInterval(tick, everyMs).unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
