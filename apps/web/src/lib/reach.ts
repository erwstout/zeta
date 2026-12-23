/** How long a request may go without an answer before asking whether ZETA is there at all, and how long that may take. */
export const CHECK_AFTER_MS = 8_000;

/** ZETA didn't answer: it's off, or this device is on another network. */
export class UnreachableError extends Error {
  /** It took a wait to find out, so trying again on its own would only make that longer. */
  readonly waited: boolean;

  constructor(waited: boolean) {
    super("ZETA isn't answering. Check that it's running and that this device is on your home network, then try again.");
    this.waited = waited;
  }
}

let checking: Promise<boolean> | null = null;

/** A small file, not /api/health: that waits for the database, which can be busy while ZETA is fine. */
export const SIGN_OF_LIFE = "/favicon.svg";

/** Whether ZETA answers at all, whatever it says. Requests that wait together share one check. */
function answers(): Promise<boolean> {
  checking ??= fetch(SIGN_OF_LIFE, { cache: "no-store", signal: AbortSignal.timeout(CHECK_AFTER_MS) })
    .then(
      () => true,
      () => false,
    )
    .finally(() => {
      checking = null;
    });
  return checking;
}

/**
 * fetch for ZETA's own API that never waits on a server that isn't there. A
 * phone that left the home Wi-Fi gets no error, only silence, and a browser
 * can take minutes to give up. A fixed time limit would cut off requests that
 * are slow for a good reason (ZETA waiting for Steam or IGDB), so this asks a
 * waiting server for a sign of life, and gives up only without one.
 *
 * The body is read here too: the connection can also go silent halfway through.
 */
export async function reachingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const gone = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let settled = false;
  const watch = () => {
    timer = setTimeout(async () => {
      const there = await answers();
      if (settled) return;
      if (there) watch();
      else gone.abort();
    }, CHECK_AFTER_MS);
  };
  watch();
  try {
    const signal = init?.signal ? AbortSignal.any([init.signal, gone.signal]) : gone.signal;
    const res = await fetch(input, { ...init, signal });
    const body = await res.arrayBuffer();
    // A 204 can't be given a body, not even an empty one.
    return new Response(body.byteLength ? body : null, { status: res.status, statusText: res.statusText, headers: res.headers });
  } catch (err) {
    if (gone.signal.aborted) throw new UnreachableError(true);
    // What fetch throws when there's no connection. Its own words ("Failed to fetch") say little.
    if (err instanceof TypeError) throw new UnreachableError(false);
    throw err;
  } finally {
    settled = true;
    clearTimeout(timer!);
  }
}
