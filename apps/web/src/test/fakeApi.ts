import type {
  AppSettings,
  AuthStatus,
  BackupStatus,
  DiscoverBrowse,
  DiscoverPick,
  DiscoverState,
  FinishCountsInput,
  GameAddon,
  GameDetails,
  GameMonth,
  HiddenPick,
  GameSearchResult,
  LoggedInDevice,
  ImportItem,
  ImportJob,
  LibraryEntry,
  LookupStatus,
  PlaySession,
  PlaytimeStats,
  RelatedGame,
  ReleaseInfo,
  Screenshot,
  SensorsStatus,
  SteamStatus,
  StorageUse,
  UpdateStatus,
} from "@zeta/shared";
import { localIsoDate, localTimeZone } from "@zeta/shared";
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
    finishCounts: true,
    customTtbMinutes: null,
    minutesPlayed: 0,
    minutesLogged: (over.minutesPlayed ?? 0) - (over.earlier?.minutes ?? 0),
    lastPlayed: over.startedOn ? { on: over.startedOn, at: null } : null,
    earlier: null,
    upNextPosition: null,
    steam: null,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...rest,
    game: {
      id,
      source: "manual",
      sourceId: null,
      title: `Game ${id}`,
      releaseYear: null,
      releasedOn: null,
      studios: [],
      gameModes: [],
      genres: [],
      summary: null,
      coverUrl: null,
      heroUrl: null,
      customCover: false,
      customHero: false,
      timeToBeat: null,
      ratings: { critics: null, players: null },
      ...game,
    },
  };
}

/** What IGDB knows about a game, with sensible defaults. */
export const makeDetails = (igdbId: number, over: Partial<GameDetails> = {}): GameDetails => ({
  igdbId,
  title: `Game ${igdbId}`,
  releaseYear: 2024,
  releasedOn: null,
  comingSoon: false,
  studios: [],
  gameModes: [],
  genres: [],
  platforms: [],
  summary: null,
  coverUrl: null,
  heroUrl: null,
  timeToBeat: null,
  ratings: { critics: null, players: null },
  ...over,
});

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
  related = [] as RelatedGame[],
  screenshots = [] as Screenshot[],
  /** Games IGDB knows, for the pages of games that aren't in the library. */
  igdbGames = [] as GameDetails[],
  sessions = [] as PlaySession[],
  auth = { enabled: false, authenticated: true, onboarded: true } as AuthStatus,
  /** Logged-in devices, while login is on. */
  devices = [] as LoggedInDevice[],
  settings = {
    theme: null,
    libraryView: "grid",
    platforms: [],
    storefronts: [],
    discoverUnreleased: true,
    hideVersions: false,
    timeZone: localTimeZone(),
  } as AppSettings,
  /** The password the fake accepts once login is on. */
  password = "correct horse",
  steam = {
    enabled: false,
    configured: false,
    steamId: null,
    sync: { enabled: false, syncedAt: null, error: null, moved: null },
    autoImport: { enabled: false, checkedAt: null, error: null, added: null, review: null },
  } as SteamStatus,
  sensors = { enabled: false, removing: false, available: true, homeAssistant: true, connection: "off", error: null } as SensorsStatus,
  /** Items every new import finds. Imports settle on the next request (matching and applying are instant). */
  importItems = [] as ImportItem[],
  jobs = [] as ImportJob[],
  discover = { rows: [], refreshedAt: null, refreshing: false, error: null, lookups: false, rated: 0, ratedNeeded: 5 } as DiscoverState,
  hidden = [] as HiddenPick[],
  /** Discover's pool, for filters: picks with an entryId are backlog games. Years count back from 2026. */
  browse = [] as DiscoverPick[],
  /** Update status; `version` is what /api/health reports. */
  updates = {} as Partial<UpdateStatus>,
  /** What "Check now" finds. */
  release = null as ReleaseInfo | null,
} = {}) {
  // Copies, so one test's changes never leak into the next.
  const state = {
    entries: entries.map((e) => structuredClone(e)),
    sessions: sessions.map((s) => structuredClone(s)),
    lookups,
    auth: { ...auth },
    devices: devices.map((d) => ({ ...d })),
    settings: structuredClone(settings),
    password,
    backups: { available: true, backups: [], keep: 7 } as BackupStatus,
    storage: { total: 1_312_400_000, gameArt: 1_250_000_000, imageCache: 60_000_000, backups: 2_000_000, database: 400_000 } as StorageUse,
    /** Set to make measuring fail, with this message. */
    storageError: null as string | null,
    steam: structuredClone(steam),
    sensors: { ...sensors },
    jobs: jobs.map((j) => structuredClone(j)),
    discover: structuredClone(discover),
    hidden: hidden.map((h) => structuredClone(h)),
    browse: browse.map((b) => structuredClone(b)),
    requests: [] as { method: string; path: string; body?: unknown }[],
    updates: {
      current: "1.2.3",
      latest: null,
      available: false,
      checkedAt: null,
      checkError: null,
      autoCheck: false,
      method: "manual",
      job: { state: "idle", error: null, target: null },
      ...structuredClone(updates),
    } as UpdateStatus,
    release,
    /** True while the server is "restarting": every call fails. */
    down: false,
  };
  const queueIds = () =>
    state.entries
      .filter((e) => e.upNextPosition != null)
      .sort((a, b) => a.upNextPosition! - b.upNextPosition!)
      .map((e) => e.id);
  const setQueue = (ids: number[]) => {
    for (const e of state.entries) e.upNextPosition = ids.includes(e.id) ? ids.indexOf(e.id) + 1 : null;
    return Response.json({ ids });
  };
  /** The games behind it move up a place, as on the server. */
  const leaveQueue = (entry: LibraryEntry) => {
    entry.upNextPosition = null;
    setQueue(queueIds());
  };
  let nextSession = 1000;
  let nextJob = 500;
  const newJob = (source: ImportJob["source"], label: string | null): ImportJob => {
    const items = importItems.map((it) => structuredClone(it));
    const counts = { auto: 0, review: 0, notFound: 0 };
    for (const it of items) counts[it.state]++;
    const job: ImportJob = {
      id: nextJob++,
      source,
      status: "running",
      label,
      error: null,
      notice: source === "steam" ? null : "Ratings read as 0–5 stars.",
      progress: { done: 0, total: items.length },
      counts,
      createdAt: "2026-12-19T08:00:00.000Z",
      finishedAt: null,
      items,
    };
    state.jobs.unshift(job);
    return job;
  };
  /** Moves a busy job on one step, as if the server had finished it. */
  const advance = (job: ImportJob) => {
    if (job.status === "running") Object.assign(job, { status: "review", progress: { done: job.items.length, total: job.items.length } });
    else if (job.status === "applying") {
      job.status = "done";
      job.items = job.items.map((it) => ({
        ...it,
        result:
          it.target.type === "skip"
            ? { outcome: "skipped" }
            : it.target.type === "entry"
              ? { outcome: "merged", entryId: it.target.entryId }
              : { outcome: "added", entryId: 1000 + it.index },
      }));
    }
  };
  const summary = ({ items: _items, ...rest }: ImportJob) => rest;
  /** Each game's art from the game database: what it showed before its first upload. */
  const originalArt = new Map<number, { cover: string | null; hero: string | null }>();
  const gameArt = (e: LibraryEntry) => {
    if (!originalArt.has(e.id)) {
      originalArt.set(e.id, { cover: e.game.customCover ? null : e.game.coverUrl, hero: e.game.customHero ? null : e.game.heroUrl });
    }
    return originalArt.get(e.id)!;
  };
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    // jsdom's FormData and File can't go through Node's Request: read the form as sent.
    const form = init?.body instanceof FormData ? init.body : null;
    const req = input instanceof Request ? input : new Request(new URL(String(input), "http://zeta.test"), form ? { method: init?.method } : init);
    const url = new URL(req.url);
    const method = req.method;
    const body = req.headers.get("content-type")?.includes("json") ? await req.json() : undefined;
    if (!form) state.requests.push({ method, path: url.pathname, body });
    const find = (id: string) => state.entries.find((e) => e.id === Number(id));
    const p = url.pathname;

    if (state.down) throw new TypeError("Failed to fetch");
    if (p === "/api/health") return Response.json({ status: "ok", version: state.updates.current, db: "ok" });
    if (p === "/api/auth") return Response.json(state.auth);
    if (p === "/api/auth/login") {
      if ((body as { password: string }).password !== state.password) return Response.json({ error: "Wrong password" }, { status: 401 });
      state.auth.authenticated = true;
      return Response.json(state.auth);
    }
    if (p === "/api/auth/logout") {
      state.auth.authenticated = !state.auth.enabled;
      return Response.json(state.auth);
    }
    if (p === "/api/auth/password" && method === "PUT") {
      const b = body as { password: string; currentPassword?: string };
      if (state.auth.enabled && b.currentPassword !== state.password) return Response.json({ error: "Wrong password" }, { status: 403 });
      state.password = b.password;
      state.auth = { ...state.auth, enabled: true, authenticated: true };
      return Response.json(state.auth);
    }
    if (p === "/api/auth/password" && method === "DELETE") {
      if ((body as { password: string }).password !== state.password) return Response.json({ error: "Wrong password" }, { status: 403 });
      state.auth = { ...state.auth, enabled: false, authenticated: true };
      return Response.json(state.auth);
    }
    if (p === "/api/auth/onboarded") {
      state.auth.onboarded = true;
      return Response.json(state.auth);
    }
    // Everything else needs a session when login is on.
    if (state.auth.enabled && !state.auth.authenticated) return Response.json({ error: "Log in first" }, { status: 401 });
    if (p === "/api/auth/devices" && method === "DELETE") state.devices = state.devices.filter((d) => d.current);
    if (p === "/api/auth/devices") return Response.json(state.devices);
    if (p.startsWith("/api/auth/devices/")) {
      if (!state.devices.some((d) => p.endsWith(`/${d.id}`))) return Response.json({ error: "That device is already logged out" }, { status: 404 });
      state.devices = state.devices.filter((d) => !p.endsWith(`/${d.id}`));
      return Response.json(state.devices);
    }
    if (p === "/api/auth/home-assistant") {
      const { skipPassword } = body as { skipPassword: boolean };
      // Without a login of its own, turning it off asks for the password.
      state.auth = { ...state.auth, skipPassword: skipPassword || undefined, authenticated: skipPassword || state.devices.some((d) => d.current) };
      return Response.json(state.auth);
    }
    if (p === "/api/settings" && method === "PATCH") Object.assign(state.settings, body);
    if (p === "/api/settings") return Response.json(state.settings);
    if (p === "/api/data/backups" && method === "POST") {
      state.backups.backups.unshift({ name: "zeta-2026-12-19.db", bytes: 4096, createdAt: "2026-12-19T03:00:00.000Z" });
    }
    if (p === "/api/data/backups") return Response.json(state.backups);
    if (p === "/api/data/storage") return state.storageError ? Response.json({ error: state.storageError }, { status: 500 }) : Response.json(state.storage);
    if (p === "/api/updates/check") {
      const latest = state.release;
      Object.assign(state.updates, { latest, available: !!latest && latest.version !== state.updates.current, checkedAt: "2026-12-20T09:00:00.000Z" });
    }
    if (p === "/api/updates/auto-check") state.updates.autoCheck = (body as { enabled: boolean }).enabled;
    if (p === "/api/updates/apply") {
      state.updates.job = { state: "updating", error: null, target: state.updates.latest?.version ?? null };
      return Response.json(state.updates, { status: 202 });
    }
    if (p.startsWith("/api/updates")) return Response.json(state.updates);
    if (p === "/api/lookups/enabled") {
      state.lookups = { ...state.lookups, enabled: (body as { enabled: boolean }).enabled };
      state.lookups.available = state.lookups.configured && state.lookups.enabled;
      return Response.json(state.lookups);
    }
    if (p === "/api/lookups") return Response.json(state.lookups);
    if (p === "/api/sensors/enabled") {
      const { enabled } = body as { enabled: boolean };
      Object.assign(state.sensors, { enabled, connection: enabled ? "connected" : "off", error: null });
    }
    if (p.startsWith("/api/sensors")) return Response.json(state.sensors);
    if (p === "/api/steam") return Response.json(state.steam);
    if (p === "/api/steam/enabled") {
      state.steam.enabled = (body as { enabled: boolean }).enabled;
      return Response.json(state.steam);
    }
    if (p === "/api/steam/key" && method === "PUT") {
      state.steam = { ...state.steam, configured: true, steamId: (body as { steamId: string }).steamId };
      return Response.json(state.steam);
    }
    if (p === "/api/steam/auto-import") {
      state.steam.autoImport.enabled = (body as { enabled: boolean }).enabled;
      if (state.steam.autoImport.enabled) state.steam.autoImport.checkedAt = "2026-12-22T20:00:00.000Z";
      return Response.json(state.steam);
    }
    if (p === "/api/steam/sync") {
      if (method === "PUT") state.steam.sync.enabled = (body as { enabled: boolean }).enabled;
      if (state.steam.sync.enabled) Object.assign(state.steam.sync, { syncedAt: "2026-12-22T20:00:00.000Z", error: null });
      return Response.json(state.steam);
    }
    if (p === "/api/imports" && method === "GET") return Response.json(state.jobs.map(summary));
    if (p === "/api/imports/steam") return Response.json(summary(newJob("steam", null)), { status: 202 });
    if (p === "/api/imports/file") {
      const file = form!.get("file") as File;
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(file);
      });
      state.requests.push({ method, path: p, body: { source: form!.get("source"), name: file.name, text } });
      return Response.json(summary(newJob(form!.get("source") as "csv", file.name)), { status: 202 });
    }
    const im = p.match(/^\/api\/imports\/(\d+)(\/apply|\/status)?$/);
    if (im) {
      const job = state.jobs.find((j) => j.id === Number(im[1]));
      if (!job) return Response.json({ error: "Import not found" }, { status: 404 });
      if (im[2] === "/status") {
        const out = summary(job);
        advance(job);
        return Response.json(out);
      }
      if (im[2]) {
        job.status = "applying";
        return Response.json(summary(job), { status: 202 });
      }
      if (method === "DELETE") {
        state.jobs = state.jobs.filter((j) => j !== job);
        return new Response(null, { status: 204 });
      }
      if (method === "PATCH") {
        const changes = (body as { changes: { index: number; target?: ImportItem["target"]; status?: LibraryEntry["status"] }[] }).changes;
        for (const { index, target, status } of changes) {
          const item = job.items[index]!;
          if (target) item.target = target;
          if (status) item.row = { ...item.row, status };
        }
        return Response.json({ items: changes.map((c) => job.items[c.index]) });
      }
      return Response.json(job);
    }
    if (p === "/api/discover/browse") {
      const released = url.searchParams.get("released");
      const genre = url.searchParams.get("genre");
      const limit = Number(url.searchParams.get("limit") ?? 36);
      const hiddenKeys = new Set(state.hidden.map((h) => h.key));
      const owned = new Set(state.entries.flatMap((e) => (e.game.source === "igdb" && e.game.sourceId ? [Number(e.game.sourceId)] : [])));
      const items = state.browse.filter(
        (pk) =>
          !hiddenKeys.has(pk.key) &&
          (pk.entryId != null || !owned.has(pk.igdbId ?? -1)) &&
          !state.entries.some((e) => e.id === pk.entryId && e.upNextPosition != null),
      );
      const ranges = { "past-year": 1, "past-2-years": 2, "past-5-years": 5 } as Record<string, number>;
      const byRelease = (r: string | null) => (pk: DiscoverPick) =>
        r == null ||
        (r === "coming-soon" ? pk.comingSoon : r in ranges ? !pk.comingSoon && (pk.releaseYear ?? 0) >= 2026 - ranges[r]! : pk.releaseYear === Number(r));
      const byGenre = (g: string | null) => (pk: DiscoverPick) => g == null || pk.genres.includes(g);
      const matching = items.filter(byRelease(released)).filter(byGenre(genre));
      const picks = matching.filter((pk) => pk.entryId == null);
      const inGenre = items.filter(byGenre(genre));
      const years = new Map<number, number>();
      for (const pk of inGenre) if (pk.releaseYear) years.set(pk.releaseYear, (years.get(pk.releaseYear) ?? 0) + 1);
      const genres = new Map<string, { value: string; count: number; covers: { title: string; url: string | null }[] }>();
      for (const pk of items.filter(byRelease(released))) {
        for (const g of pk.genres) {
          const f = genres.get(g) ?? { value: g, count: 0, covers: [] };
          f.count++;
          if (f.covers.length < 3) f.covers.push({ title: pk.title, url: pk.coverUrl });
          genres.set(g, f);
        }
      }
      const out: DiscoverBrowse = {
        released: released as DiscoverBrowse["released"],
        genre,
        picks: picks.slice(0, limit),
        total: picks.length,
        backlog: matching.filter((pk) => pk.entryId != null),
        backlogTotal: matching.filter((pk) => pk.entryId != null).length,
        anyTime: inGenre.length,
        ranges: (["past-year", "past-2-years", "past-5-years", "coming-soon"] as const).map((r) => ({ value: r, count: inGenre.filter(byRelease(r)).length })),
        years: [...years].sort((a, b) => b[0] - a[0]).map(([y, count]) => ({ value: String(y) as `${number}`, count })),
        genres: [...genres.values()].sort((a, b) => b.count - a.count),
        refreshedAt: state.discover.refreshedAt,
        refreshing: false,
        lookups: state.discover.lookups,
        rated: state.discover.rated,
        ratedNeeded: state.discover.ratedNeeded,
      };
      return Response.json(out);
    }
    if (p === "/api/discover" || p === "/api/discover/refresh") {
      const hiddenKeys = new Set(state.hidden.map((h) => h.key));
      const rows = state.discover.rows
        .map((r) => ({
          ...r,
          picks: r.picks.filter((pk) => !hiddenKeys.has(pk.key) && !state.entries.some((e) => e.id === pk.entryId && e.upNextPosition != null)),
        }))
        .filter((r) => r.picks.length);
      return Response.json({ ...state.discover, rows }, { status: method === "POST" ? 202 : 200 });
    }
    if (p === "/api/discover/hidden" && method === "GET") return Response.json(state.hidden);
    if (p === "/api/discover/hidden" && method === "POST") {
      const b = body as { key: HiddenPick["key"]; reason?: HiddenPick["reason"]; genre?: string };
      const pick = state.discover.rows.flatMap((r) => r.picks).find((pk) => pk.key === b.key);
      if (!pick) return Response.json({ error: "That pick is gone. Refresh Discover." }, { status: 404 });
      const hiddenPick: HiddenPick = { key: b.key, title: pick.title, reason: b.reason ?? null, genre: b.genre ?? null, hiddenAt: "2026-12-19T09:00:00.000Z" };
      state.hidden.unshift(hiddenPick);
      return Response.json(hiddenPick, { status: 201 });
    }
    const dh = p.match(/^\/api\/discover\/hidden\/(.+)$/);
    if (dh && method === "DELETE") {
      state.hidden = state.hidden.filter((h) => h.key !== decodeURIComponent(dh[1]!));
      return new Response(null, { status: 204 });
    }
    if (p === "/api/lookups/search") return Response.json(searchResults);
    if (p.startsWith("/api/lookups/game/")) {
      const game = igdbGames.find((g) => p.endsWith(`/${g.igdbId}`));
      return game ? Response.json(game) : Response.json({ error: "Game not found" }, { status: 404 });
    }
    if (p.startsWith("/api/lookups/addons/")) return Response.json(addons);
    if (p.startsWith("/api/lookups/screenshots/")) return Response.json(screenshots);
    if (p.startsWith("/api/lookups/related/")) return Response.json(related);
    if (p === "/api/library" && method === "GET") return Response.json(state.entries);
    if (p === "/api/library" && method === "POST") {
      const b = body as {
        source: string;
        title?: string;
        igdbId?: number;
        status: LibraryEntry["status"];
        platform?: string;
        storefront?: string;
        force?: boolean;
        earlierMinutes?: number;
        finishCounts?: boolean;
      };
      const picks = [...state.discover.rows.flatMap((r) => r.picks), ...state.browse];
      const title = b.title ?? [...searchResults, ...addons, ...related, ...picks, ...igdbGames].find((r) => r.igdbId === b.igdbId)?.title ?? "?";
      const dup = state.entries.find((e) => norm(e.game.title) === norm(title));
      if (dup && !b.force) return Response.json({ error: `“${dup.game.title}” is already in your library`, duplicate: dup, exact: false }, { status: 409 });
      const entry = makeEntry({
        status: b.status,
        platforms: b.platform ? [b.platform] : [],
        storefront: b.storefront ?? null,
        finishedOn: b.status === "completed" ? localIsoDate() : null,
        finishCounts: b.finishCounts ?? true,
        ...(b.earlierMinutes && { earlier: { minutes: b.earlierMinutes, until: localIsoDate() }, minutesPlayed: b.earlierMinutes }),
        game: { title, source: b.source as LibraryEntry["game"]["source"], sourceId: b.igdbId ? String(b.igdbId) : null },
      });
      state.entries.unshift(entry);
      // Like the server: a game in the library is no longer a pick.
      if (b.igdbId) for (const r of state.discover.rows) r.picks = r.picks.filter((pk) => pk.igdbId !== b.igdbId);
      if (b.igdbId) state.browse = state.browse.filter((pk) => pk.igdbId !== b.igdbId);
      return Response.json(entry, { status: 201 });
    }
    if (p === "/api/library" && method === "PATCH") {
      const { ids, status } = body as { ids: number[]; status: LibraryEntry["status"] };
      for (const e of state.entries) {
        if (!ids.includes(e.id)) continue;
        e.status = status;
        if (status === "completed") e.finishedOn ??= localIsoDate();
      }
      return Response.json({ updated: ids.length });
    }
    if (p === "/api/library/delete" && method === "POST") {
      const { ids } = body as { ids: number[] };
      const before = state.entries.length;
      state.entries = state.entries.filter((e) => !ids.includes(e.id));
      return Response.json({ deleted: before - state.entries.length });
    }
    if (p === "/api/library/finishes" && method === "PATCH") {
      const { include, exclude } = body as FinishCountsInput;
      for (const e of state.entries) {
        if (include.includes(e.id)) e.finishCounts = true;
        if (exclude.includes(e.id)) e.finishCounts = false;
      }
      return Response.json({ updated: include.length + exclude.length });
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

    const art = p.match(/^\/api\/library\/(\d+)\/(cover|hero)$/);
    if (art) {
      const entry = find(art[1]!);
      if (!entry) return Response.json({ error: "Game not found" }, { status: 404 });
      const kind = art[2] as "cover" | "hero";
      const upload = method === "PUT";
      const original = gameArt(entry);
      if (upload) state.requests.push({ method, path: p, body: { name: (form!.get("file") as File).name } });
      // An upload shows over the game database's art; removing it brings that back.
      const url = upload ? `/api/images/custom-${kind}.png` : original[kind];
      if (kind === "cover") Object.assign(entry.game, { coverUrl: url, customCover: upload });
      else Object.assign(entry.game, { heroUrl: url, customHero: upload });
      return Response.json(entry);
    }
    const earlier = p.match(/^\/api\/library\/(\d+)\/earlier$/);
    if (earlier) {
      const entry = find(earlier[1]!);
      if (!entry) return Response.json({ error: "Game not found" }, { status: 404 });
      entry.minutesPlayed -= entry.earlier?.minutes ?? 0;
      if (method === "DELETE") entry.earlier = null;
      else {
        const b = body as { minutes: number; until?: string; startedOn?: string | null };
        // Like the server: blank counts up to the day before the first logged session (simplified: today).
        entry.earlier = { minutes: b.minutes, until: b.until ?? localIsoDate() };
        if (b.startedOn !== undefined) entry.startedOn = b.startedOn;
      }
      entry.minutesPlayed += entry.earlier?.minutes ?? 0;
      return Response.json(entry);
    }
    const restore = p.match(/^\/api\/library\/(\d+)\/art\/restore$/);
    if (restore && method === "POST") {
      const entry = find(restore[1]!);
      if (!entry) return Response.json({ error: "Game not found" }, { status: 404 });
      const igdb = { cover: "/api/images/igdb-cover.png", hero: "/api/images/igdb-hero.png" };
      originalArt.set(entry.id, igdb);
      // Uploads stay shown over the fresh IGDB art.
      if (!entry.game.customCover) entry.game.coverUrl = igdb.cover;
      if (!entry.game.customHero) entry.game.heroUrl = igdb.hero;
      return Response.json(entry);
    }
    const entrySessions = p.match(/^\/api\/library\/(\d+)\/sessions$/);
    if (entrySessions && method === "GET") return Response.json(state.sessions.filter((s) => s.entryId === Number(entrySessions[1])));
    if (entrySessions && method === "POST") {
      const entry = find(entrySessions[1]!)!;
      const b = body as { playedOn: string; minutes: number | null; note: string | null; finished: boolean };
      const session: PlaySession = { id: nextSession++, entryId: entry.id, ...b, fromSteam: false, game: { title: entry.game.title, coverUrl: null } };
      state.sessions.unshift(session);
      entry.minutesPlayed += b.minutes ?? 0;
      entry.minutesLogged += b.minutes ?? 0;
      if (b.playedOn >= (entry.lastPlayed?.on ?? "")) entry.lastPlayed = { on: b.playedOn, at: new Date().toISOString() };
      if (b.finished) {
        // Like the server: an older finish doesn't pull a completed game's date back, and a finish on another day counts.
        if (entry.status !== "completed" || !entry.finishedOn || b.playedOn > entry.finishedOn) {
          if (b.playedOn !== entry.finishedOn) entry.finishCounts = true;
          entry.finishedOn = b.playedOn;
        }
        entry.status = "completed";
      } else if (entry.status === "backlog" || entry.status === "paused") entry.status = "playing";
      if (entry.status === "playing" || entry.status === "completed") leaveQueue(entry);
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
    if (p === "/api/stats/playtime") {
      const months = new Map<string, GameMonth>();
      const days = new Map<number, Set<string>>();
      for (const s of state.sessions) {
        const month = s.playedOn.slice(0, 7);
        const key = `${s.entryId} ${month}`;
        const m = months.get(key) ?? { entryId: s.entryId, month, minutes: 0, sessions: 0, untimed: 0 };
        months.set(key, { ...m, minutes: m.minutes + (s.minutes ?? 0), sessions: m.sessions + 1, untimed: m.untimed + (s.minutes == null ? 1 : 0) });
        const year = Number(s.playedOn.slice(0, 4));
        days.set(year, (days.get(year) ?? new Set()).add(s.playedOn));
      }
      const out: PlaytimeStats = { months: [...months.values()], days: [...days].map(([year, d]) => ({ year, days: d.size })) };
      return Response.json(out);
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
        if (rest.status === "playing" && entry.status !== "playing") entry.lastPlayed = { on: localIsoDate(), at: new Date().toISOString() };
        Object.assign(entry, rest, { updatedAt: new Date().toISOString() });
        if (rest.status === "completed") entry.finishedOn ??= localIsoDate();
        if (rest.status === "playing" || rest.status === "completed" || rest.status === "dropped") leaveQueue(entry);
        if (title !== undefined) entry.game.title = title as string;
        if (releaseYear !== undefined) entry.game.releaseYear = releaseYear as number | null;
      }
      return Response.json(entry);
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("XMLHttpRequest", fakeXhr(fetch));
  return state;
}

/** Just enough XMLHttpRequest for uploads: goes through the fake fetch and reports progress at half and done. */
function fakeXhr(fetchImpl: (input: string, init: RequestInit) => Promise<Response>) {
  return class {
    status = 0;
    responseText = "";
    upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private method = "GET";
    private url = "";
    abort() {
      this.onabort?.();
    }
    open(method: string, url: string) {
      this.method = method;
      this.url = url;
    }
    send(body: FormData) {
      void (async () => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 100 });
        const res = await fetchImpl(this.url, { method: this.method, body });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 100, total: 100 });
        this.status = res.status;
        this.responseText = await res.text();
        this.onload?.();
      })().catch(() => this.onerror?.());
    }
  };
}
