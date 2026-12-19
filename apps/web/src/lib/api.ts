import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import type { ApiRoutes } from "@zeta/server/api";
import type {
  AppSettings, AuthStatus, BackupStatus, GameAddon, GameSearchResult, LibraryEntry, LookupStatus, PlaySession,
} from "@zeta/shared";
import { hc } from "hono/client";

/**
 * Typed client for the ZETA API. Request and response types come straight
 * from the server's Hono routes, so there is no codegen step.
 */
/** Where the API lives. Raw fetches (multipart, query strings) build on it too. */
export const API_BASE = "/api";

export function createApiClient(baseUrl = API_BASE, fetchImpl?: typeof fetch) {
  return hc<ApiRoutes>(baseUrl, fetchImpl ? { fetch: fetchImpl } : undefined);
}

export type ApiClient = ReturnType<typeof createApiClient>;

export const api = createApiClient();

/** A non-2xx answer. `body` is the server's JSON error, when there is one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: { error?: string; duplicate?: LibraryEntry; exact?: boolean } = {},
  ) {
    super(body.error ?? `Request failed (${status})`);
  }
}

/** Reads a JSON answer, throwing ApiError for anything but 2xx. */
export async function read<T>(res: Response | Promise<Response>): Promise<T> {
  const r = await res;
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, body as ApiError["body"]);
  return body as T;
}

export const healthQuery = (client: ApiClient = api) =>
  queryOptions({
    queryKey: ["health"],
    // 503 still carries a Health body, so read it either way.
    queryFn: async () => (await client.health.$get()).json(),
  });

export const keys = {
  auth: ["auth"] as const,
  settings: ["settings"] as const,
  backups: ["backups"] as const,
  library: ["library"] as const,
  entry: (id: number) => ["library", id] as const,
  /** Every play log query (timeline, per game, this week). */
  allSessions: ["sessions"] as const,
  timeline: (filter: SessionFilter) => ["sessions", filter] as const,
  lookups: ["lookups"] as const,
  search: (q: string) => ["lookups", "search", q] as const,
  addons: (igdbId: number) => ["lookups", "addons", igdbId] as const,
};

/** Login and first-run state. Loaded before anything else is shown. */
export const authQuery = () =>
  queryOptions({ queryKey: keys.auth, queryFn: () => read<AuthStatus>(api.auth.$get()), staleTime: 5 * 60_000 });

export const settingsQuery = () =>
  queryOptions({ queryKey: keys.settings, queryFn: () => read<AppSettings>(api.settings.$get()), staleTime: 5 * 60_000 });

export const backupsQuery = () =>
  queryOptions({ queryKey: keys.backups, queryFn: () => read<BackupStatus>(api.data.backups.$get()) });

/** Where the full JSON export downloads from. */
export const EXPORT_URL = `${API_BASE}/data/export`;

export const libraryQuery = () =>
  queryOptions({ queryKey: keys.library, queryFn: () => read<LibraryEntry[]>(api.library.$get()) });

export const entryQuery = (id: number) =>
  queryOptions({
    queryKey: keys.entry(id),
    queryFn: () => read<LibraryEntry>(api.library[":id"].$get({ param: { id: String(id) } })),
    // A missing game won't appear on retry: show "not found" right away.
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 1,
  });

export interface SessionFilter {
  entryId?: number;
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  limit?: number;
  offset?: number;
}

function fetchSessions(filter: SessionFilter) {
  // Plain fetch: the typed client wants the validator's output types (numbers) for a query string.
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v !== undefined) query.set(k, String(v));
  return read<PlaySession[]>(fetch(`${API_BASE}/sessions?${query}`));
}

/** The play log across games, newest first. */
export const timelineQuery = (filter: SessionFilter) =>
  queryOptions({ queryKey: keys.timeline(filter), queryFn: () => fetchSessions(filter) });

/** The play log a page at a time (offset paging), for the log screen. */
export const timelinePagesQuery = (filter: Omit<SessionFilter, "limit" | "offset">, pageSize: number) =>
  infiniteQueryOptions({
    queryKey: [...keys.timeline(filter), "pages", pageSize] as const,
    queryFn: ({ pageParam }) => fetchSessions({ ...filter, limit: pageSize, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length < pageSize ? undefined : pages.length * pageSize),
  });

export const lookupsQuery = () =>
  queryOptions({ queryKey: keys.lookups, queryFn: () => read<LookupStatus>(api.lookups.$get()) });

export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: keys.search(q),
    queryFn: () => read<GameSearchResult[]>(api.lookups.search.$get({ query: { q } })),
    enabled: q.trim().length >= 2,
    staleTime: 5 * 60_000,
  });

export const addonsQuery = (igdbId: number) =>
  queryOptions({
    queryKey: keys.addons(igdbId),
    queryFn: () => read<GameAddon[]>(api.lookups.addons[":igdbId"].$get({ param: { igdbId: String(igdbId) } })),
    staleTime: 10 * 60_000,
  });

/** Uploads a cover image (multipart: the typed client can't send a File). */
export async function uploadCover(id: number, file: File): Promise<LibraryEntry> {
  const form = new FormData();
  form.set("file", file);
  return read<LibraryEntry>(fetch(`${API_BASE}/library/${id}/cover`, { method: "PUT", body: form }));
}
