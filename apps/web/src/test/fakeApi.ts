import type { GameAddon, GameSearchResult, LibraryEntry, LookupStatus } from "@zeta/shared";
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
} = {}) {
  // Copies, so one test's changes never leak into the next.
  const state = { entries: entries.map((e) => structuredClone(e)), lookups, requests: [] as { method: string; path: string; body?: unknown }[] };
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
    if (/^\/api\/library\/\d+\/sessions$/.test(p)) return Response.json([]);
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
