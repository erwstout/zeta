import { BASE } from "./base.ts";

/** How long a request may go without an answer before asking whether ZETA is there at all, and how long that may take. */
export const CHECK_AFTER_MS = 8_000;

/** The same while pictures load. They can hold every free connection until the server gives up on IGDB (15 seconds). */
export const CHECK_BUSY_MS = 20_000;

/** The longest wait for any answer. One can get lost while ZETA is there: the phone left the Wi-Fi and came back. */
export const GIVE_UP_AFTER_MS = 5 * 60_000;

/**
 * Most requests at once. Over plain HTTP a browser opens 6 connections to a
 * host and queues the rest: with all 6 waiting on slow answers, the check
 * would never be sent, and ZETA would look gone.
 */
export const MAX_AT_ONCE = 4;

/** A small file, not /api/health: that waits for the database, which can be busy while ZETA is fine. */
export const SIGN_OF_LIFE = `${BASE}/favicon.svg`;

const CHECK = BASE ? "Check that it's running and that this device is online" : "Check that it's running and that this device is on your home network";

/** ZETA didn't answer: it's off, or this device is on another network. */
export class UnreachableError extends Error {
  /** It took a wait to find out, so trying again on its own would only make that longer. */
  readonly waited: boolean;

  /** `maybeDone`: more than a read was sent, and only its answer may be missing. */
  constructor({ waited, maybeDone }: { waited: boolean; maybeDone: boolean }) {
    super(
      maybeDone
        ? `ZETA isn't answering. This may have gone through anyway. ${CHECK}, then look before you try again.`
        : `ZETA isn't answering. ${CHECK}, then try again.`,
    );
    this.waited = waited;
  }
}

let checking: Promise<boolean> | null = null;

/**
 * When any upload last moved. An upload can crowd out the check, so for every
 * request it shows that ZETA is there, for as long as a silent request is
 * given: the wait before a check, and the check.
 */
let uploadMovedAt = Number.NEGATIVE_INFINITY;
const uploadMoves = () => Date.now() - uploadMovedAt < CHECK_AFTER_MS * 2;

/**
 * Resolves when anything arrives from ZETA, such as a picture: with many slow
 * pictures, the check itself can still be in the browser's line. Never does in
 * a browser that doesn't report how much was sent.
 */
function heard(signal: AbortSignal): Promise<true> {
  return new Promise((resolve) => {
    if (typeof PerformanceObserver === "undefined") return;
    const observer = new PerformanceObserver((list) => {
      const entries = list.getEntries() as PerformanceResourceTiming[];
      // Nothing transferred: from the browser's cache, or failed.
      if (entries.some((e) => e.transferSize > 0 && e.name.startsWith(`${location.origin}${BASE}/`))) resolve(true);
    });
    observer.observe({ type: "resource" });
    signal.addEventListener("abort", () => observer.disconnect());
  });
}

/** How far off the screen browsers already load lazy pictures, at most. */
const LAZY_LOAD_PX = 2_500;

/** Whether a picture is loading now. A lazy one far off the screen isn't, though it isn't complete either. */
function isLoading(img: HTMLImageElement): boolean {
  if (img.complete) return false;
  if (img.loading !== "lazy") return true;
  const { top, bottom } = img.getBoundingClientRect();
  return bottom > -LAZY_LOAD_PX && top < window.innerHeight + LAZY_LOAD_PX;
}

/** Whether ZETA answers at all, whatever it says. Requests that wait together share one check. */
function answers(): Promise<boolean> {
  checking ??= (async () => {
    const done = new AbortController();
    const timer = setTimeout(() => done.abort(), [...document.images].some(isLoading) ? CHECK_BUSY_MS : CHECK_AFTER_MS);
    const check = fetch(SIGN_OF_LIFE, { cache: "no-store", signal: done.signal }).then(
      () => true,
      () => false,
    );
    try {
      return (await Promise.race([check, heard(done.signal)])) || uploadMoves();
    } finally {
      clearTimeout(timer);
      done.abort();
      checking = null;
    }
  })();
  return checking;
}

/** A request waiting for one of the MAX_AT_ONCE places. */
interface Waiting {
  start: () => void;
  fail: (err: unknown) => void;
}

let running = 0;
const queue = new Set<Waiting>();

/** Waits for a place. Rejects if the request is cancelled first, or ZETA turns out to be gone: it was never sent. */
async function takePlace(signal: AbortSignal | null | undefined): Promise<void> {
  signal?.throwIfAborted();
  if (running < MAX_AT_ONCE) {
    running++;
    return;
  }
  let waiting: Waiting | undefined;
  const cancel = () => waiting?.fail(signal?.reason);
  try {
    await new Promise<void>((start, fail) => {
      waiting = { start, fail };
      queue.add(waiting);
      signal?.addEventListener("abort", cancel);
    });
  } finally {
    if (waiting) queue.delete(waiting);
    signal?.removeEventListener("abort", cancel);
  }
}

/** Hands the place to the next request in line. */
function leavePlace(): void {
  const [next] = queue;
  if (!next) {
    running--;
    return;
  }
  queue.delete(next);
  next.start();
}

/** ZETA is gone: those in line needn't each find that out. */
function failQueue(): void {
  for (const waiting of queue) waiting.fail(new UnreachableError({ waited: true, maybeDone: false }));
  queue.clear();
}

interface WatchOptions {
  /** The caller's cancel. */
  signal?: AbortSignal | null;
  /** Sending it twice would do harm. So without an answer, the message says it may have gone through anyway. */
  onlyOnce: boolean;
}

/**
 * Runs one request to ZETA without ever waiting on a server that isn't there.
 * A phone that left the home Wi-Fi gets no error, only silence, and a browser
 * can take minutes to give up. A short time limit would cut off requests that
 * are slow for a good reason (ZETA waiting for Steam or IGDB), so this asks a
 * waiting server for a sign of life, and gives up without one.
 *
 * `send` stops when its signal aborts, and rejects with a TypeError when there
 * is no connection, as fetch does. It calls `moving` while data still flows: a
 * slow upload is no silence.
 *
 * One controller takes both the caller's cancel and giving up: AbortSignal.any
 * is missing on iPhones before iOS 17.4.
 */
export async function whileReachable<T>({ signal, onlyOnce }: WatchOptions, send: (signal: AbortSignal, moving: () => void) => Promise<T>): Promise<T> {
  await takePlace(signal);
  const stop = new AbortController();
  const cancel = () => stop.abort(signal?.reason);
  signal?.addEventListener("abort", cancel);
  let gone = false;
  let movedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  const watch = () => {
    timer = setTimeout(async () => {
      if (Date.now() - movedAt < CHECK_AFTER_MS) return watch();
      const there = await answers();
      if (settled) return;
      if (there && Date.now() - movedAt < GIVE_UP_AFTER_MS) return watch();
      if (!there) failQueue();
      gone = true;
      stop.abort();
    }, CHECK_AFTER_MS);
  };
  watch();
  try {
    // Cancelled in the moment between getting a place and now.
    if (signal?.aborted) cancel();
    return await send(stop.signal, () => {
      movedAt = Date.now();
      uploadMovedAt = movedAt;
    });
  } catch (err) {
    if (gone) throw new UnreachableError({ waited: true, maybeDone: onlyOnce });
    // What fetch throws when there's no connection. Its own words ("Failed to fetch") say little.
    if (err instanceof TypeError) throw new UnreachableError({ waited: false, maybeDone: onlyOnce });
    throw err;
  } finally {
    settled = true;
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
    leavePlace();
  }
}

/** fetch for ZETA's own API, with whileReachable. The body is read here too: the connection can also go silent halfway through. */
export function reachingFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const onlyOnce = (init?.method ?? "GET").toUpperCase() !== "GET";
  return whileReachable({ signal: init?.signal, onlyOnce }, async (signal) => {
    const res = await fetch(input, { ...init, signal });
    const body = await res.arrayBuffer();
    // A 204 can't be given a body, not even an empty one.
    return new Response(body.byteLength ? body : null, { status: res.status, statusText: res.statusText, headers: res.headers });
  });
}
