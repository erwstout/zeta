import { type InferDataFromTag, infiniteQueryOptions, type Query, type QueryClient, type QueryKey, queryOptions } from "@tanstack/react-query";
import type { ApiRoutes } from "@zeta/server/api";
import {
  type ApiErrorBody,
  apiErrorBodySchema,
  type ArtKind,
  type FileImportSource,
  IMAGE_TOO_LARGE,
  imageTypes,
  type ImportJobSummary,
  type LibraryEntry,
  MAX_IMAGE_BYTES,
  type SessionQuery,
  workingImportStatuses,
} from "@zeta/shared";
import { type ClientResponse, hc } from "hono/client";
import type { SuccessStatusCode } from "hono/utils/http-status";
import { BASE, withBase } from "./base.ts";
import { reachingFetch, UnreachableError, whileReachable } from "./reach.ts";
import { isReconnecting, RECONNECTING } from "./reconnect.ts";

/** Where the API lives. Raw fetches (multipart, query strings) build on it too. */
const API_BASE = `${BASE}/api`;

/**
 * Typed client for the ZETA API. Request and response types come straight
 * from the server's Hono routes, so there is no codegen step.
 */
export function createApiClient(baseUrl = API_BASE, fetchImpl: typeof fetch = reachingFetch) {
  return hc<ApiRoutes>(baseUrl, { fetch: fetchImpl });
}

export type ApiClient = ReturnType<typeof createApiClient>;

export const api = createApiClient();

/** A non-2xx answer. `body` is the server's JSON error, when there is one. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody = {}) {
    super(body.error ?? `Request failed (${status})`);
    this.status = status;
    this.body = body;
  }
}

/** Home Assistant refused this, not ZETA (see isReconnecting). */
class ReconnectingError extends ApiError {
  constructor() {
    super(401, { error: RECONNECTING });
  }
}

/** ZETA refused this because this browser isn't logged in (any more). */
export const isLoggedOut = (err: unknown) => err instanceof ApiError && err.status === 401 && !(err instanceof ReconnectingError);

/** With React Query's growing delays (1 second, doubling up to 30): about RECONNECT_MS in all. */
const RECONNECT_TRIES = 7;

/**
 * Retry once, but not a refused session (401) or something that isn't there (404): those won't change on their own.
 * Home Assistant's own 401 does change on its own, so that one is tried for longer.
 * Nor after waiting for a ZETA that didn't answer: the message is overdue.
 */
export const retryOnce = (count: number, err: unknown) =>
  count < (err instanceof ReconnectingError ? RECONNECT_TRIES : 1) && !isLoggedOut(err) && !isNotFound(err) && !(err instanceof UnreachableError && err.waited);

/** The server answered that this doesn't exist (as opposed to not answering at all). */
export const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * The 2xx body of a typed client response (undefined for 204). A handler that
 * doesn't name a status answers with any status code, which counts as 2xx.
 */
export type OkBody<R> =
  R extends ClientResponse<infer T, infer S, string> ? ([S] extends [204] ? undefined : [Extract<S, SuccessStatusCode>] extends [never] ? never : T) : never;

type Endpoint = (...args: never[]) => Promise<ClientResponse<unknown, number, string>>;

/**
 * The one place JSON from the server becomes a type: the body is typed by the
 * server's own Hono route (no hand-written response types), so it isn't checked
 * again here. Error bodies are checked (apiErrorBodySchema). Throws ApiError for anything but 2xx.
 */
async function parse(r: Response | ClientResponse<unknown>): Promise<unknown> {
  if (r.status === 204) return undefined;
  if (!r.ok) {
    // An error page from a proxy isn't JSON: the status alone will do.
    const body = apiErrorBodySchema.parse(await r.json().catch(() => ({})));
    throw isReconnecting(r.status, body.error) ? new ReconnectingError() : new ApiError(r.status, body);
  }
  try {
    return JSON.parse(await r.text(), withBase);
  } catch {
    // Cut off on the way, or not from ZETA (a proxy's login page). Never pass it on as an empty answer.
    throw new Error("ZETA's answer didn't arrive in full. Check your connection and try again.");
  }
}

/** Reads a typed client call's JSON answer, typed by its route. */
export async function read<R extends ClientResponse<unknown, number, string>>(res: Promise<R>): Promise<OkBody<R>> {
  return (await parse(await res)) as OkBody<R>;
}

/**
 * Reads a raw fetch (multipart, query strings) to the route `E` names, e.g.
 * `readRaw<typeof api.sessions.$get>(reachingFetch(...))`: typed as that route's 2xx body.
 */
export async function readRaw<E extends Endpoint>(res: Response | Promise<Response>): Promise<OkBody<Awaited<ReturnType<E>>>> {
  return (await parse(await res)) as OkBody<Awaited<ReturnType<E>>>;
}

export const healthQuery = (client: ApiClient = api) =>
  queryOptions({
    queryKey: ["health"],
    // 503 still carries a Health body, so read it either way.
    queryFn: async () => (await client.health.$get()).json(),
  });

export const keys = {
  auth: ["auth"] as const,
  devices: ["devices"] as const,
  settings: ["settings"] as const,
  backups: ["backups"] as const,
  storage: ["storage"] as const,
  updates: ["updates"] as const,
  library: ["library"] as const,
  entry: (id: number) => ["library", id] as const,
  /** Every play log query (timeline, per game, this week). */
  allSessions: ["sessions"] as const,
  timeline: (filter: SessionFilter) => ["sessions", filter] as const,
  /** Under allSessions, so any change to the play log refreshes it. */
  playtime: ["sessions", "playtime"] as const,
  lookups: ["lookups"] as const,
  /** Every IGDB search. Results say which games are in the library. */
  searches: ["lookups", "search"] as const,
  search: (q: string) => ["lookups", "search", q] as const,
  /** Every add-ons list. They say which ones are in the library too. */
  allAddons: ["lookups", "addons"] as const,
  addons: (igdbId: number) => ["lookups", "addons", igdbId] as const,
  /** A game that isn't in the library. */
  game: (igdbId: number) => ["lookups", "game", igdbId] as const,
  relatedAll: ["lookups", "related"] as const,
  related: (igdbId: number) => ["lookups", "related", igdbId] as const,
  screenshots: (igdbId: number) => ["lookups", "screenshots", igdbId] as const,
  steam: ["steam"] as const,
  sensors: ["sensors"] as const,
  imports: ["imports"] as const,
  importJob: (id: number) => ["imports", id] as const,
  importStatus: (id: number) => ["imports", id, "status"] as const,
  discover: ["discover"] as const,
  discoverHidden: ["discover", "hidden"] as const,
  discoverBrowse: ["discover", "browse"] as const,
  /** Not from the server: Random pick's last spin, so it survives a visit to the game's page. */
  randomPick: ["randomPick"] as const,
  /** Not from the server either: the free time picked in Finish this weekend. */
  weekendHours: ["weekendHours"] as const,
  /** Nor this: notes typed on a game's page and not saved yet. */
  noteDrafts: ["noteDraft"] as const,
  noteDraft: (entryId: number) => ["noteDraft", entryId] as const,
};

/** Discover's rows and filtered results, without the hidden picks. */
export const discoverPicksOnly = { queryKey: keys.discover, predicate: (q: Query) => q.queryKey[1] !== keys.discoverHidden[1] };

/**
 * Discover is worked out from my library (ratings, statuses, Up next, what I
 * own), so any library change makes its rows stale. Hidden picks don't depend
 * on the library and stay cached.
 */
export const invalidateDiscover = (qc: QueryClient) => qc.invalidateQueries(discoverPicksOnly);

/** The library changed on the server: reload it and what's worked out from it. */
export const invalidateLibrary = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: keys.library }), invalidateDiscover(qc)]);

/**
 * Games joined or left the library: reload it, and the search results and
 * add-on lists that mark games as "In library". Not for edits: those keep the
 * same games, so invalidateLibrary is enough.
 */
export const invalidateOwned = (qc: QueryClient) =>
  Promise.all([invalidateLibrary(qc), qc.invalidateQueries({ queryKey: keys.searches }), qc.invalidateQueries({ queryKey: keys.allAddons })]);

/**
 * Writes a save's answer into the cached library and game pages. A reload that
 * was already on its way may have been read before the save, and would put the
 * old value back: stop it, and reload once the answer is in.
 */
export async function writeLibrary(qc: QueryClient, write: () => void) {
  const reloading = qc.isFetching({ queryKey: keys.library }) > 0;
  await qc.cancelQueries({ queryKey: keys.library });
  write();
  if (reloading) void qc.invalidateQueries({ queryKey: keys.library });
}

/**
 * Writes a save's answer into the query it belongs to, e.g.
 * `writeAnswer(qc, settingsQuery(), saved)`. As in writeLibrary, a reload that
 * was already on its way is stopped: it would put the old value back.
 */
export async function writeAnswer<K extends QueryKey>(qc: QueryClient, { queryKey }: { queryKey: K }, answer: InferDataFromTag<never, K>) {
  await qc.cancelQueries({ queryKey, exact: true });
  qc.setQueryData<unknown>(queryKey, answer);
}

/** Login and first-run state. Loaded before anything else is shown. */
export const authQuery = () => queryOptions({ queryKey: keys.auth, queryFn: () => read(api.auth.$get()), staleTime: 5 * 60_000 });

/** Devices logged in to ZETA. */
export const devicesQuery = () => queryOptions({ queryKey: keys.devices, queryFn: () => read(api.auth.devices.$get()) });

export const settingsQuery = () => queryOptions({ queryKey: keys.settings, queryFn: () => read(api.settings.$get()), staleTime: 5 * 60_000 });

export const updatesQuery = () => queryOptions({ queryKey: keys.updates, queryFn: () => read(api.updates.$get()) });

export const backupsQuery = () => queryOptions({ queryKey: keys.backups, queryFn: () => read(api.data.backups.$get()) });

/** Disk space ZETA's data takes. Always asked again: nearly any change moves it. */
export const storageQuery = () => queryOptions({ queryKey: keys.storage, queryFn: () => read(api.data.storage.$get()), staleTime: 0 });

/** Where the full JSON export downloads from. */
export const EXPORT_URL = `${API_BASE}/data/export`;

export const libraryQuery = () => queryOptions({ queryKey: keys.library, queryFn: () => read(api.library.$get()) });

export const entryQuery = (id: number) =>
  queryOptions({
    queryKey: keys.entry(id),
    queryFn: () => read(api.library[":id"].$get({ param: { id: String(id) } })),
  });

/** Play log filter: `from` is YYYY-MM-DD, inclusive. */
export type SessionFilter = Partial<SessionQuery>;

function fetchSessions(filter: SessionFilter) {
  // Plain fetch: the typed client wants the validator's output types (numbers) for a query string.
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined) query.set(k, String(v));
  return readRaw<typeof api.sessions.$get>(reachingFetch(`${API_BASE}/sessions?${query}`));
}

/** The play log across games, newest first. */
export const timelineQuery = (filter: SessionFilter) => queryOptions({ queryKey: keys.timeline(filter), queryFn: () => fetchSessions(filter) });

/** The play log added up per game and month, for Stats. */
export const playtimeQuery = () => queryOptions({ queryKey: keys.playtime, queryFn: () => read(api.stats.playtime.$get()) });

/** The play log a page at a time (offset paging), for the log screen. */
export const timelinePagesQuery = (filter: Omit<SessionFilter, "limit" | "offset">, pageSize: number) =>
  infiniteQueryOptions({
    queryKey: [...keys.timeline(filter), "pages", pageSize] as const,
    queryFn: ({ pageParam }) => fetchSessions({ ...filter, limit: pageSize, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length < pageSize ? undefined : pages.length * pageSize),
  });

export const lookupsQuery = () => queryOptions({ queryKey: keys.lookups, queryFn: () => read(api.lookups.$get()) });

export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: keys.search(q),
    // The signal: a search I typed past is cancelled, so it doesn't hold a connection other requests need.
    queryFn: ({ signal }) => read(api.lookups.search.$get({ query: { q } }, { init: { signal } })),
    enabled: q.trim().length >= 2,
    staleTime: 5 * 60_000,
  });

/** What IGDB knows about a game, for the page of one that isn't in the library. */
export const gameQuery = (igdbId: number) =>
  queryOptions({
    queryKey: keys.game(igdbId),
    queryFn: () => read(api.lookups.game[":igdbId"].$get({ param: { igdbId: String(igdbId) } })),
    staleTime: 60 * 60_000,
  });

export const addonsQuery = (igdbId: number) =>
  queryOptions({
    queryKey: keys.addons(igdbId),
    queryFn: () => read(api.lookups.addons[":igdbId"].$get({ param: { igdbId: String(igdbId) } })),
    staleTime: 10 * 60_000,
  });

export const relatedQuery = (igdbId: number) =>
  queryOptions({
    queryKey: keys.related(igdbId),
    queryFn: () => read(api.lookups.related[":igdbId"].$get({ param: { igdbId: String(igdbId) } })),
    staleTime: 60 * 60_000,
  });

export const screenshotsQuery = (igdbId: number) =>
  queryOptions({
    queryKey: keys.screenshots(igdbId),
    queryFn: () => read(api.lookups.screenshots[":igdbId"].$get({ param: { igdbId: String(igdbId) } })),
    staleTime: 60 * 60_000,
  });

/** For file inputs: the image types the server takes. */
export const imageAccept = Object.values(imageTypes).join(",");

interface UploadOptions {
  method: "PUT" | "POST";
  url: string;
  file: File;
  /** Fields next to the file. */
  fields?: Record<string, string>;
  /** Shown when the file can't be read, e.g. it was deleted after I picked it. */
  unreadable: string;
  /** See whileReachable. */
  onlyOnce: boolean;
  /** Gets 0–1. */
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/**
 * Uploads a file as the form field "file". Multipart through XMLHttpRequest:
 * the typed client can't send a File, and fetch can't report progress, which
 * also shows that a slow upload still moves.
 */
async function upload({ method, url, file, fields = {}, unreadable, onlyOnce, onProgress, signal }: UploadOptions): Promise<Response> {
  const form = new FormData();
  form.set("file", file);
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const cancelled = () => new Error("Upload cancelled");
  const send = (stop: AbortSignal, moving: () => void) =>
    new Promise<Response>((resolve, reject) => {
      if (stop.aborted) return reject(cancelled());
      const xhr = new XMLHttpRequest();
      stop.addEventListener("abort", () => xhr.abort(), { once: true });
      xhr.open(method, url);
      xhr.upload.onprogress = (e) => {
        moving();
        if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => resolve(new Response(xhr.status === 204 ? null : xhr.responseText, { status: xhr.status }));
      // The same event for no connection (a TypeError, as fetch has it) and for a file the browser can't read.
      xhr.onerror = () => void readable(file).then((ok) => reject(ok ? new TypeError("Upload failed") : new Error(unreadable)));
      xhr.onabort = () => reject(cancelled());
      xhr.send(form);
    });
  try {
    return await whileReachable({ signal, onlyOnce }, send);
  } catch (err) {
    // Also when it was cancelled while it waited its turn.
    throw signal?.aborted ? cancelled() : err;
  }
}

/** Reads it all: in Chrome, a first piece of a deleted file comes back empty, without an error. Files are at most 10 MB. */
const readable = (file: File) =>
  file.arrayBuffer().then(
    () => true,
    () => false,
  );

/** Uploads a cover or hero image. `onProgress` gets 0–1. */
export async function uploadArt(
  id: number,
  kind: ArtKind,
  file: File,
  { onProgress, signal }: Pick<UploadOptions, "onProgress" | "signal"> = {},
): Promise<LibraryEntry> {
  // Same limit as the server: don't send a file it will refuse.
  if (file.size > MAX_IMAGE_BYTES) throw new Error(IMAGE_TOO_LARGE);
  return readRaw<(typeof api.library)[":id"][typeof kind]["$put"]>(
    upload({
      method: "PUT",
      url: `${API_BASE}/library/${id}/${kind}`,
      file,
      unreadable: "Couldn't read that picture. Pick it again.",
      onlyOnce: false,
      onProgress,
      signal,
    }),
  );
}

export const steamQuery = () => queryOptions({ queryKey: keys.steam, queryFn: () => read(api.steam.$get()) });

/** Asked again while sensors are on or being removed, so the page follows the connection. */
export const sensorsQuery = () =>
  queryOptions({
    queryKey: keys.sensors,
    queryFn: () => read(api.sensors.$get()),
    refetchInterval: (q) => {
      const s = q.state.data;
      if (!s || s.connection === "off") return false;
      return s.enabled && s.connection === "connected" ? 10_000 : 2000;
    },
  });

/** An import is busy while it matches or applies: poll it until it settles. */
export const importBusy = (status: ImportJobSummary["status"] | undefined) => workingImportStatuses.some((s) => s === status);

export const importsQuery = () =>
  queryOptions({
    queryKey: keys.imports,
    queryFn: () => read(api.imports.$get()),
    refetchInterval: (q) => (q.state.data?.some((j) => importBusy(j.status)) ? 2000 : false),
  });

/** An import's status and progress (small): polled while it is busy. */
export const importStatusQuery = (id: number) =>
  queryOptions({
    queryKey: keys.importStatus(id),
    queryFn: () => read(api.imports[":id"].status.$get({ param: { id: String(id) } })),
    refetchInterval: (q) => (importBusy(q.state.data?.status) ? 1000 : false),
  });

/** An import with all its items (can be large): loaded once it settles. */
export const importJobQuery = (id: number) =>
  queryOptions({
    queryKey: keys.importJob(id),
    queryFn: () => read(api.imports[":id"].$get({ param: { id: String(id) } })),
  });

/** Starts a file import. */
export async function uploadImport(file: File, source: FileImportSource): Promise<ImportJobSummary> {
  return readRaw<typeof api.imports.file.$post>(
    upload({
      method: "POST",
      url: `${API_BASE}/imports/file`,
      file,
      fields: { source },
      unreadable: "Couldn't read that file. Pick it again.",
      onlyOnce: true,
    }),
  );
}
