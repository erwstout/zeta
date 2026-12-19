import type { GameAddon, GameSearchResult, LibraryEntry, LookupStatus, PlaySession } from "@zeta/shared";
import { vi } from "vitest";

let nextId = 100;

/** A library entry with sensible defaults. */
export function makeEntry(over: Partial<Omit<LibraryEntry, "game">> & { game?: Partial<LibraryEntry["game"]> } = {}): LibraryEntry {
  const id = over.id ?? nextId++;
  const { game, ...rest } = over;
  return {
    id,
    status: "backlog",
    platforms: [],
    storefront: null,
    rating: null,
    notes: null,
    startedOn: null,
    finishedOn: null,
    customTtbMinutes: null,
    minutesPlayed: 0,
    upNextPosition: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...rest,
    game: {
      id,
      source: "manual",
      sourceId: null,
      title: `Game ${id}`,
      releaseYear: null,
      genres: [],
      summary: null,
      coverUrl: null,
      heroUrl: null,
      timeToBeat: null,
      ...game,
    },
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * An in-memory ZETA API behind `fetch`, enough for the web app's flows.
 * Returns the state so tests can look at what was sent.
 */
export function fakeApi({
  entries = [] as LibraryEntry[],
  lookups = { configured: false, enabled: true, available: false } as LookupStatus,
  searchResults = [] as GameSearchResult[],
  addons = [] as GameAddon[],
  sessions = [] as PlaySession[],
} = {}) {
  // Copies, so one test's changes never leak into the next.
  const state = {
    entries: entries.map((e) => structuredClone(e)),
    sessions: sessions.map((s) => structuredClone(s)),
    lookups,
    requests: [] as { method: string; path: string; body?: unknown }[],
  };
  const queueIds = () =>
    state.entries.filter((e) => e.upNextPosition != null).sort((a, b) => a.upNextPosition! - b.upNextPosition!).map((e) => e.id);
  const setQueue = (ids: number[]) => {
    for (const e of state.entries) e.upNextPosition = ids.includes(e.id) ? ids.indexOf(e.id) + 1 : null;
    return Response.json({ ids });
  };
  let nextSession = 1000;
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(new URL(String(input), "http://zeta.test"), init);
    const url = new URL(req.url);
    const method = req.method;
    const body = req.headers.get("content-type")?.includes("json") ? await req.json() : undefined;
    state.requests.push({ method, path: url.pathname, body });
    const find = (id: string) => state.entries.find((e) => e.id === Number(id));
    const p = url.pathname;

    if (p === "/api/health") return Response.json({ status: "ok", version: "1.2.3", db: "ok" });
    if (p === "/api/lookups") return Response.json(state.lookups);
    if (p === "/api/lookups/search") return Response.json(searchResults);
    if (p.startsWith("/api/lookups/addons/")) return Response.json(addons);
    if (p === "/api/library" && method === "GET") return Response.json(state.entries);
    if (p === "/api/library" && method === "POST") {
      const b = body as { source: string; title?: string; igdbId?: number; status: LibraryEntry["status"]; platform?: string; force?: boolean };
      const title = b.title ?? [...searchResults, ...addons].find((r) => r.igdbId === b.igdbId)?.title ?? "?";
      const dup = state.entries.find((e) => norm(e.game.title) === norm(title));
      if (dup && !b.force) return Response.json({ error: `“${dup.game.title}” is already in your library`, duplicate: dup, exact: false }, { status: 409 });
      const entry = makeEntry({ status: b.status, platforms: b.platform ? [b.platform] : [], game: { title, source: b.source as "manual" } });
      state.entries.unshift(entry);
      return Response.json(entry, { status: 201 });
    }
    if (p === "/api/library" && method === "PATCH") {
      const b = body as { ids: number[]; status: LibraryEntry["status"] };
      for (const e of state.entries) if (b.ids.includes(e.id)) e.status = b.status;
      return Response.json({ updated: b.ids.length });
    }
    if (p === "/api/up-next" && method === "GET") return Response.json({ ids: queueIds() });
    if (p === "/api/up-next" && method === "POST") {
      const b = body as { entryId: number; top?: boolean };
      const queued = find(String(b.entryId));
      if (queued && ["playing", "completed", "dropped"].includes(queued.status)) return Response.json({ error: "Can't queue this game" }, { status: 400 });
      const ids = queueIds().filter((id) => id !== b.entryId);
      return setQueue(b.top ? [b.entryId, ...ids] : [...ids, b.entryId]);
    }
    if (p === "/api/up-next" && method === "PUT") return setQueue((body as { ids: number[] }).ids);
    const q = p.match(/^\/api\/up-next\/(\d+)$/);
    if (q && method === "DELETE") return setQueue(queueIds().filter((id) => id !== Number(q[1])));

    const entrySessions = p.match(/^\/api\/library\/(\d+)\/sessions$/);
    if (entrySessions && method === "GET") return Response.json(state.sessions.filter((s) => s.entryId === Number(entrySessions[1])));
    if (entrySessions && method === "POST") {
      const entry = find(entrySessions[1]!)!;
      const b = body as { playedOn: string; minutes: number | null; note: string | null; finished: boolean };
      const session: PlaySession = { id: nextSession++, entryId: entry.id, ...b, game: { title: entry.game.title, coverUrl: null } };
      state.sessions.unshift(session);
      entry.minutesPlayed += b.minutes ?? 0;
      if (b.finished) entry.status = "completed";
      else if (entry.status === "backlog" || entry.status === "paused") entry.status = "playing";
      if (entry.status === "playing" || entry.status === "completed") entry.upNextPosition = null;
      return Response.json(session, { status: 201 });
    }
    if (p === "/api/sessions") {
      const entryId = url.searchParams.get("entryId");
      if (entryId && !find(entryId)) return Response.json({ error: "Game not found" }, { status: 404 });
      const from = url.searchParams.get("from");
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const list = state.sessions
        .filter((s) => (!entryId || s.entryId === Number(entryId)) && (!from || s.playedOn >= from))
        .sort((a, b) => b.playedOn.localeCompare(a.playedOn) || b.id - a.id);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      return Response.json(list.slice(offset, offset + limit));
    }
    const sm = p.match(/^\/api\/sessions\/(\d+)$/);
    if (sm) {
      const session = state.sessions.find((s) => s.id === Number(sm[1]));
      if (!session) return Response.json({ error: "Session not found" }, { status: 404 });
      if (method === "DELETE") {
        state.sessions = state.sessions.filter((s) => s !== session);
        return new Response(null, { status: 204 });
      }
      Object.assign(session, body);
      return Response.json(session);
    }
    const m = p.match(/^\/api\/library\/(\d+)$/);
    if (m) {
      const entry = find(m[1]!);
      if (!entry) return Response.json({ error: "Game not found" }, { status: 404 });
      if (method === "DELETE") {
        state.entries = state.entries.filter((e) => e !== entry);
        return new Response(null, { status: 204 });
      }
      if (method === "PATCH") {
        const { title, releaseYear, ...rest } = body as Record<string, unknown>;
        Object.assign(entry, rest, { updatedAt: new Date().toISOString() });
        if (rest.status === "playing" || rest.status === "completed" || rest.status === "dropped") entry.upNextPosition = null;
        if (title !== undefined) entry.game.title = title as string;
        if (releaseYear !== undefined) entry.game.releaseYear = releaseYear as number | null;
      }
      return Response.json(entry);
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return state;
}
