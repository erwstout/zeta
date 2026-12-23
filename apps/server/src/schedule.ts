import { errorMessage } from "./errors.ts";
import { log } from "./log.ts";

/**
 * Runs `check` now and then every `everyMs`, without keeping the process
 * alive. `check` decides whether anything is due; its errors are logged as
 * "`what` failed". Returns how to stop.
 */
export function repeat(what: string, everyMs: number, check: () => Promise<unknown>): () => void {
  const tick = () => void check().catch((err: unknown) => log.warn(`${what} failed: ${errorMessage(err)}`));
  tick();
  const timer = setInterval(tick, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}
