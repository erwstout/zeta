import { retryPictures } from "@zeta/ui";
import { BASE } from "./base.ts";
import { SIGN_OF_LIFE } from "./reach.ts";

/**
 * Through Home Assistant (BASE), a 401 can be Home Assistant's own: its pass
 * for this page ran out. Its page renews that every minute, but not while a
 * phone sleeps, so right after waking everything is refused for a while.
 * ZETA's 401 ("Log in first") says why in JSON; Home Assistant's is plain text.
 */
export const isReconnecting = (status: number, zetaSays?: string) => BASE !== "" && status === 401 && !zetaSays;

/** The second half is for a ZETA opened outside Home Assistant's page, where nothing renews the pass. */
export const RECONNECTING = "Home Assistant is reconnecting. Try again in a minute, or open ZETA from Home Assistant again.";

/** How long to wait for the new pass: it takes up to a minute. */
export const RECONNECT_MS = 90_000;
const ASK_EVERY_MS = 2_000;
/** A phone that just woke can get no answer and no error for minutes: stop waiting for one after this long. */
const ANSWER_MS = 5_000;

/** Whether Home Assistant refuses us now: ZETA itself gives this file to anyone. No answer isn't a refusal: what comes next finds out, as it does at ZETA's own address. */
async function isRefused(): Promise<boolean> {
  // Not AbortSignal.timeout: older iPhones don't have it.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    return isReconnecting((await fetch(SIGN_OF_LIFE, { cache: "no-store", signal: stop.signal })).status);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let waiting: Promise<"in" | "back in" | "refused"> | null = null;

/** Waits until Home Assistant lets us in. "back in": it didn't at first. "refused": it took too long. Everything that waits shares one wait. */
function letIn() {
  waiting ??= (async () => {
    const giveUpAt = Date.now() + RECONNECT_MS;
    for (let asked = 0; ; asked++) {
      if (!(await isRefused())) return asked ? "back in" : "in";
      if (Date.now() >= giveUpAt) return "refused";
      await new Promise((done) => setTimeout(done, ASK_EVERY_MS));
    }
  })().finally(() => {
    waiting = null;
  });
  return waiting;
}

/**
 * Runs an `import()` of a part of the app. Through Home Assistant, only once
 * it lets us in: browsers can remember a failed import, and the router
 * answers one by reloading, which would leave nothing but Home Assistant's 401.
 */
export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  if (BASE && (await letIn()) === "refused") throw new Error(RECONNECTING);
  return load();
}

/** Through Home Assistant: gives pictures it refused another try once it lets us in again. Called once, when the app starts. */
export function retryRefusedPictures() {
  if (!BASE) return;
  // The pass can be back before we ask. So a picture gets one try then too, but only one: it may really be gone.
  const tried = new Set<string>();
  const retry = async ({ src }: HTMLImageElement) => {
    const answer = await letIn();
    if (answer === "refused" || (answer === "in" && tried.has(src))) return;
    tried.add(src);
    retryPictures();
  };
  // Errors of pictures don't bubble, but can be caught on their way down.
  window.addEventListener(
    "error",
    (e) => {
      if (e.target instanceof HTMLImageElement) void retry(e.target);
    },
    { capture: true },
  );
}
