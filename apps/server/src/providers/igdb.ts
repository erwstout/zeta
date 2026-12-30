import {
  type GameRatings,
  hasTimeToBeat,
  type IgdbCredentials,
  MAX_IMAGE_BYTES,
  normalizePlatforms,
  type OutsideRating,
  type TimeToBeat,
  z,
} from "@zeta/shared";
import {
  type GameFacts,
  type GameProvider,
  type ImageSize,
  LookupsOffError,
  type ProviderAddon,
  type ProviderCandidate,
  type ProviderGame,
  type ProviderLibraryGame,
  type ProviderSearchHit,
  ProviderError,
  reaching,
  type SeriesHighlights,
  type VersionLinks,
} from "./types.ts";
import { chunks } from "../chunks.ts";
import { parseJson } from "../json.ts";
import { log } from "../log.ts";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const API_URL = "https://api.igdb.com/v4";
const IMAGE_URL = "https://images.igdb.com/igdb/image/upload";
const TIMEOUT_MS = 15_000;

/** IGDB allows 4 requests a second: space API calls a little more than that. */
const IGDB_MIN_INTERVAL_MS = 260;

/** IGDB's external game source id for Steam. */
const STEAM_SOURCE = 1;
/** Most apps in one external_games query. An app can have several rows, and an answer holds 500. */
const STEAM_BATCH = 200;

const imageSizes: Record<ImageSize, string> = {
  thumb: "t_cover_small",
  cover: "t_cover_big",
  // "_2x" doubles any size: https://api-docs.igdb.com/#images
  "cover-large": "t_cover_big_2x",
  hero: "t_1080p",
  screenshot: "t_720p",
  "screenshot-full": "t_1080p",
};

/**
 * IGDB game types that are games in their own right: main game, standalone
 * expansion, remake, remaster, expanded game, port. Leaves out DLC, bundles,
 * mods, episodes, seasons, packs and updates.
 */
const MAIN_GAME_TYPES = [0, 4, 8, 9, 10, 11];

/** DLC/add-on (1) and expansion (2): listed on the base game's page instead of in search. */
const ADDON_TYPES = [1, 2];

/**
 * DLC that isn't something you play: soundtracks, art books and cosmetics.
 * Left off the base game's list. Expansions are never filtered.
 */
const NOISE_DLC =
  /\b(soundtracks?|OST|original sound|music pack|art ?books?|digital art|wallpapers?|avatars?|themes?|costumes?|outfits?|skins?|cosmetics?|emotes?|stickers?|livery|liveries|hairstyles?|accessor(y|ies)|bonus content|pre-?order bonus)\b/i;

/** IGDB image ids are short lowercase alphanumerics. */
export const IMAGE_ID = /^[a-z0-9]{1,40}$/;

/*
 * IGDB's answers, checked as they arrive. Only a game without an id and name
 * is dropped (and counted in the log). Any other field that doesn't fit is
 * left out, and a bad item in a list (a genre with no name) is skipped, so one
 * odd value never hides a whole game.
 */
const opt = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);
/** A list that keeps only the items that fit. */
const list = <T extends z.ZodType>(item: T) => opt(z.array(item.nullable().catch(null)).transform((xs) => xs.flatMap((x) => (x === null ? [] : [x]))));

/** One with an id that can't be used in a URL is left out, so the next artwork can take its place. */
const image = z.object({ image_id: z.string().regex(IMAGE_ID) });
/** A time in unix seconds that a Date can hold (dates past that throw when written out). */
const unixTime = z.number().refine((s) => !Number.isNaN(new Date(s * 1000).getTime()));
const named = z.object({ name: z.string() });
const idNamed = z.object({ id: z.number(), name: z.string() });

const companies = list(z.object({ developer: opt(z.boolean()), company: opt(idNamed) }));

/** IGDB's scores go from 0 to 100. */
const score = z.number().min(0).max(100);

/** What the game page's facts are read from: see toFacts. */
const rawFacts = {
  first_release_date: opt(unixTime),
  involved_companies: companies,
  game_modes: list(named),
  release_dates: list(z.object({ date: opt(unixTime), date_format: opt(z.object({ format: opt(z.string()) })) })),
  aggregated_rating: opt(score),
  aggregated_rating_count: opt(z.number()),
  rating: opt(score),
  rating_count: opt(z.number()),
};
type RawFacts = z.infer<z.ZodObject<typeof rawFacts>>;

const rawGame = z.object({
  id: z.number(),
  name: z.string(),
  first_release_date: opt(unixTime),
  game_type: opt(z.number()),
  summary: opt(z.string()),
  genres: list(named),
  platforms: list(named),
  cover: opt(image),
  artworks: list(image),
  screenshots: list(image),
});
const rawFullGame = rawGame.extend(rawFacts);

const rawCandidate = z.object({
  id: z.number(),
  name: z.string(),
  first_release_date: opt(unixTime),
  summary: opt(z.string()),
  cover: opt(image),
  artworks: list(image),
  genres: list(idNamed),
  themes: list(idNamed),
  involved_companies: companies,
  collections: list(idNamed),
  similar_games: list(z.number()),
  total_rating: opt(z.number()),
  total_rating_count: opt(z.number()),
});
type RawCandidate = z.infer<typeof rawCandidate>;
const rawLibraryGame = rawCandidate.extend(rawFacts);

/** A row that can't be read is kept without a game_id, so libraryGames knows a time may be missing. */
const rawTimeToBeat = z.object({ game_id: opt(z.number()), hastily: opt(z.number()), normally: opt(z.number()), completely: opt(z.number()) }).catch({});
type RawTimeToBeat = z.infer<typeof rawTimeToBeat>;

const rawVersions = z.object({
  id: z.number(),
  first_release_date: opt(unixTime),
  remasters: list(z.number()),
  remakes: list(z.number()),
  ports: list(z.number()),
  expanded_games: list(z.number()),
  version_parent: opt(z.number()),
});

/** Unlike rawGame it needs no name: this query only asks for the pictures. */
const rawScreenshots = z.object({ screenshots: list(image) });

const rawExternalGame = z.object({ game: opt(z.number()), uid: opt(z.string()) });

const rawToken = z.object({ access_token: z.string().optional(), expires_in: z.number().optional() });
type RawToken = z.infer<typeof rawToken>;

/** Fields for the game page's facts that no other list below asks for. */
const FACT_FIELDS = "game_modes.name,release_dates.date,release_dates.date_format.format,aggregated_rating,aggregated_rating_count,rating,rating_count";

/** Fields for Discover: what a pick card shows, and what scoring needs. */
const CANDIDATE_FIELDS =
  "fields name,first_release_date,summary,cover.image_id,artworks.image_id,genres.name,themes.name,involved_companies.developer,involved_companies.company.name,collections.name,similar_games,total_rating,total_rating_count;";

/** The same for library games, plus their facts. */
const LIBRARY_FIELDS = CANDIDATE_FIELDS.replace(/;$/, `,${FACT_FIELDS};`);

/** A main game, not an edition or port listed under another. */
const MAIN_ONLY = `game_type = (${MAIN_GAME_TYPES.join(",")}) & version_parent = null`;

/** The most rows IGDB puts in one answer, so also the most ids in one `where id = (…)` query. */
const ID_BATCH = 500;
/** Pages of the popular list (500 games each). */
const POPULAR_PAGES = 3;
/** Where an original game lists its other versions. */
const VERSION_LISTS = ["remasters", "remakes", "ports", "expanded_games"] as const;
/** Games per version query. Each can bring a few originals along, and an answer holds 500. */
const VERSIONS_BATCH = 100;
/** Series per query: big series have dozens of games, and an answer holds 500. */
const SERIES_BATCH = 20;
/** Most unrated games asked for in one series, newest first. */
const UNRATED_IN_SERIES = 20;

const idsAndNames = (items?: z.infer<typeof idNamed>[]) => (items ?? []).filter((x) => x.id && x.name).map(({ id, name }) => ({ id, name }));

/** Developers only (not publishers or porters), each once. */
function developersOf(g: Pick<RawFacts, "involved_companies">) {
  const developers = new Map<number, string>();
  for (const ic of g.involved_companies ?? []) if (ic.developer && ic.company?.id) developers.set(ic.company.id, ic.company.name);
  return [...developers].map(([id, name]) => ({ id, name }));
}

/**
 * The first release's day, only when IGDB says it knows the day. A game due
 * "in 2027" also has a first release date (December 31), which would read as
 * a promise. IGDB names the precision of each release date: "YYYYMMMMDD" is a
 * day; "YYYYMMMM", "YYYY", "YYYYQ1" and "TBD" aren't.
 */
function releaseDay(g: Pick<RawFacts, "first_release_date" | "release_dates">): string | null {
  if (g.first_release_date == null) return null;
  const day = isoDay(g.first_release_date);
  const exact = g.release_dates?.some((r) => r.date != null && isoDay(r.date) === day && r.date_format?.format?.endsWith("DD"));
  return exact ? day : null;
}

/** Null without a score, or when nobody is counted behind it. */
const toRating = (score?: number, count?: number): OutsideRating | null =>
  score != null && count != null && count >= 1 ? { score: Math.round(score), count: Math.floor(count) } : null;

/** IGDB's "aggregated" rating is of outside critics' reviews, its plain one of its own users. */
const toRatings = (g: RawFacts): GameRatings => ({
  critics: toRating(g.aggregated_rating, g.aggregated_rating_count),
  players: toRating(g.rating, g.rating_count),
});

const toFacts = (g: RawFacts): GameFacts => ({
  releasedOn: releaseDay(g),
  studios: developersOf(g).map((d) => d.name),
  gameModes: (g.game_modes ?? []).map((m) => m.name),
  ratings: toRatings(g),
});

function toCandidate(g: RawCandidate): ProviderCandidate {
  return {
    id: g.id,
    title: g.name,
    releaseYear: year(g.first_release_date),
    releaseDate: g.first_release_date ?? null,
    summary: g.summary ?? null,
    coverImageId: g.cover?.image_id ?? null,
    heroImageId: g.artworks?.[0]?.image_id ?? null,
    genres: idsAndNames(g.genres),
    themes: idsAndNames(g.themes),
    developers: developersOf(g),
    series: idsAndNames(g.collections),
    similar: (g.similar_games ?? []).filter((id) => Number.isSafeInteger(id) && id > 0),
    rating: g.total_rating ?? null,
    ratingCount: g.total_rating_count ?? 0,
  };
}

/**
 * Whole positive ids only, no repeats: they go into a query string. Sorted, so
 * the query says nothing about which ones matter most to me.
 */
const safeIds = (ids: number[]) => [...new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0))].sort((a, b) => a - b);

/** Search text inside an Apicalypse string: no quotes or backslashes. */
const clean = (q: string) => q.replace(/["\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);

const year = (unix?: number) => (unix == null ? null : new Date(unix * 1000).getUTCFullYear());

/** IGDB's dates are midnight UTC. */
const isoDay = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

/** Null for no time, and for one that rounds to 0 minutes. */
const toMinutes = (seconds?: number) => (seconds && seconds >= 30 ? Math.round(seconds / 60) : null);

/** Null when IGDB has no row for the game, or a row without any time. */
function toTimeToBeat(t?: RawTimeToBeat): TimeToBeat | null {
  const times = { rushed: toMinutes(t?.hastily), normal: toMinutes(t?.normally), complete: toMinutes(t?.completely) };
  return hasTimeToBeat(times) ? times : null;
}

/**
 * IGDB over its v4 API, with the person's own Twitch app key. Tokens are
 * cached until shortly before they expire and renewed once on a 401.
 * Once `off` aborts (lookups turned off, or the key deleted) nothing more is
 * sent, not even by work that already runs: it gets a LookupsOffError.
 */
export class IgdbProvider implements GameProvider {
  private token: { value: string; expiresAt: number } | null = null;
  /** A token request on its way: calls made meanwhile share it. */
  private renewing: Promise<{ value: string; expiresAt: number }> | null = null;
  /** Earliest time the next API call may start. */
  private nextSlot = 0;

  private readonly creds: IgdbCredentials;
  private readonly fetchImpl: typeof fetch;
  /** Gap between API calls (rate limit). Tests pass 0. */
  private readonly minIntervalMs: number;
  private readonly off: AbortSignal | undefined;

  constructor(creds: IgdbCredentials, fetchImpl: typeof fetch = fetch, minIntervalMs = IGDB_MIN_INTERVAL_MS, off?: AbortSignal) {
    this.creds = creds;
    this.fetchImpl = fetchImpl;
    this.minIntervalMs = minIntervalMs;
    this.off = off;
  }

  /** Gets a fresh token: checks the credentials work. */
  async verify(): Promise<void> {
    this.token = null;
    await this.accessToken();
  }

  async search(query: string): Promise<ProviderSearchHit[]> {
    const q = clean(query);
    if (!q) return [];
    const rows = await this.query(
      "games",
      rawGame,
      `search "${q}"; fields name,first_release_date,cover.image_id,platforms.name; where ${MAIN_ONLY}; limit 20;`,
    );
    return rows.map((g) => ({
      id: g.id,
      title: g.name,
      releaseYear: year(g.first_release_date),
      platforms: normalizePlatforms((g.platforms ?? []).map((p) => p.name)),
      coverImageId: g.cover?.image_id ?? null,
    }));
  }

  async addons(id: number): Promise<ProviderAddon[]> {
    const rows = await this.query(
      "games",
      rawGame,
      `fields name,first_release_date,game_type,cover.image_id; where parent_game = ${id} & game_type = (${ADDON_TYPES.join(",")}); sort first_release_date asc; limit 100;`,
    );
    return rows
      .filter((g) => g.game_type === 2 || !NOISE_DLC.test(g.name))
      .map((g) => ({
        id: g.id,
        title: g.name,
        kind: g.game_type === 2 ? ("expansion" as const) : ("dlc" as const),
        releaseYear: year(g.first_release_date),
        coverImageId: g.cover?.image_id ?? null,
      }))
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "expansion" ? -1 : 1));
  }

  async game(id: number): Promise<ProviderGame | null> {
    const [games, times] = await Promise.all([
      this.query(
        "games",
        rawFullGame,
        `fields name,first_release_date,summary,genres.name,platforms.name,cover.image_id,artworks.image_id,screenshots.image_id,involved_companies.developer,involved_companies.company.name,${FACT_FIELDS}; where id = ${id}; limit 1;`,
      ),
      this.query("game_time_to_beats", rawTimeToBeat, `fields hastily,normally,completely; where game_id = ${id}; sort id asc; limit 1;`),
    ]);
    const g = games[0];
    if (!g) {
      log.debug({ igdbId: id }, "IGDB game not found");
      return null;
    }
    const t = times[0];
    log.debug(
      { igdbId: g.id, cover: !!g.cover, artworks: g.artworks?.length ?? 0, screenshots: g.screenshots?.length ?? 0, timeToBeat: !!t },
      `IGDB game "${g.name}"`,
    );
    return {
      id: g.id,
      title: g.name,
      releaseYear: year(g.first_release_date),
      releaseDate: g.first_release_date ?? null,
      ...toFacts(g),
      genres: (g.genres ?? []).map((x) => x.name),
      summary: g.summary ?? null,
      platforms: normalizePlatforms((g.platforms ?? []).map((p) => p.name)),
      coverImageId: g.cover?.image_id ?? null,
      heroImageId: g.artworks?.[0]?.image_id ?? g.screenshots?.[0]?.image_id ?? null,
      timeToBeat: toTimeToBeat(t),
    };
  }

  async screenshots(id: number): Promise<string[]> {
    const [g] = await this.query("games", rawScreenshots, `fields screenshots.image_id; where id = ${id}; limit 1;`);
    return [...new Set((g?.screenshots ?? []).map((s) => s.image_id))];
  }

  async steamGames(appIds: number[]): Promise<Map<number, number>> {
    const out = new Map<number, number>();
    for (const batch of chunks(safeIds(appIds), STEAM_BATCH)) {
      const rows = await this.query(
        "external_games",
        rawExternalGame,
        `fields game,uid; where external_game_source = ${STEAM_SOURCE} & uid = (${batch.map((id) => `"${id}"`).join(",")}); limit ${ID_BATCH};`,
      );
      for (const r of rows) {
        const appId = Number(r.uid);
        // One app can be listed for several IGDB games (editions): keep the first.
        if (r.game && batch.includes(appId) && !out.has(appId)) out.set(appId, r.game);
      }
    }
    return out;
  }

  async discoverMeta(ids: number[], mainOnly: boolean): Promise<ProviderCandidate[]> {
    const out: ProviderCandidate[] = [];
    for (const batch of chunks(safeIds(ids), ID_BATCH)) {
      const where = `id = (${batch.join(",")})${mainOnly ? ` & ${MAIN_ONLY}` : ""}`;
      const rows = await this.query("games", rawCandidate, `${CANDIDATE_FIELDS} where ${where}; limit ${ID_BATCH};`);
      out.push(...rows.map(toCandidate));
    }
    return out;
  }

  async libraryGames(ids: number[]): Promise<ProviderLibraryGame[]> {
    const out: ProviderLibraryGame[] = [];
    for (const batch of chunks(safeIds(ids), ID_BATCH)) {
      const [rows, times] = await Promise.all([
        this.query("games", rawLibraryGame, `${LIBRARY_FIELDS} where id = (${batch.join(",")}); limit ${ID_BATCH};`),
        this.query(
          "game_time_to_beats",
          rawTimeToBeat,
          `fields game_id,hastily,normally,completely; where game_id = (${batch.join(",")}); sort id asc; limit ${ID_BATCH};`,
        ),
      ]);
      // The first row of a game counts, as in game().
      const timesOf = new Map<number, RawTimeToBeat>();
      for (const t of times) if (t.game_id != null && !timesOf.has(t.game_id)) timesOf.set(t.game_id, t);
      // An unreadable row, or a full answer that may be cut off, could hold any game's time: having no row then proves nothing.
      const allRead = times.length < ID_BATCH && times.every((t) => t.game_id != null);
      const timeOf = (id: number) => (timesOf.has(id) || allRead ? toTimeToBeat(timesOf.get(id)) : undefined);
      out.push(...rows.map((g) => ({ ...toCandidate(g), ...toFacts(g), timeToBeat: timeOf(g.id) })));
    }
    return out;
  }

  async versionLinks(ids: number[]): Promise<VersionLinks[]> {
    const out: VersionLinks[] = [];
    for (const batch of chunks(safeIds(ids), VERSIONS_BATCH)) {
      // The links only go from the original to its versions, so originals are found by what they list.
      const where = ["id", ...VERSION_LISTS].map((field) => `${field} = (${batch.join(",")})`).join(" | ");
      const rows = await this.query(
        "games",
        rawVersions,
        `fields first_release_date,${VERSION_LISTS.join(",")},version_parent; where ${where}; limit ${ID_BATCH};`,
      );
      out.push(
        ...rows.map((g) => ({
          id: g.id,
          releaseDate: g.first_release_date ?? null,
          sameGame: [...(g.remasters ?? []), ...(g.ports ?? []), ...(g.expanded_games ?? [])],
          remakes: g.remakes ?? [],
          editionOf: g.version_parent ?? null,
        })),
      );
    }
    return out;
  }

  async popular(): Promise<ProviderCandidate[]> {
    // Fixed pages, the same for everyone: enough well-known games that
    // Discover's filters (a year, a genre) have picks without asking IGDB.
    const out: ProviderCandidate[] = [];
    for (let page = 0; page < POPULAR_PAGES; page++) {
      const rows = await this.query(
        "games",
        rawCandidate,
        `${CANDIDATE_FIELDS} where ${MAIN_ONLY} & total_rating >= 70 & total_rating_count >= 20; sort total_rating_count desc; limit ${ID_BATCH}; offset ${page * ID_BATCH};`,
      );
      out.push(...rows.map(toCandidate));
      if (rows.length < ID_BATCH) break;
    }
    return out;
  }

  async recentAndUpcoming(since: number, now: number): Promise<ProviderCandidate[]> {
    const [recent, upcoming] = [
      await this.query(
        "games",
        rawCandidate,
        `${CANDIDATE_FIELDS} where ${MAIN_ONLY} & first_release_date >= ${Math.floor(since)} & first_release_date <= ${Math.floor(now)} & total_rating_count >= 3; sort total_rating_count desc; limit ${ID_BATCH};`,
      ),
      await this.query(
        "games",
        rawCandidate,
        `${CANDIDATE_FIELDS} where ${MAIN_ONLY} & (first_release_date > ${Math.floor(now)} | first_release_date = null) & hypes >= 3; sort hypes desc; limit ${ID_BATCH};`,
      ),
    ];
    return [...recent, ...upcoming].map(toCandidate);
  }

  async inSeries(seriesIds: number[]): Promise<ProviderCandidate[]> {
    const out: ProviderCandidate[] = [];
    for (const batch of chunks(safeIds(seriesIds), SERIES_BATCH)) {
      const rows = await this.query("games", rawCandidate, `${CANDIDATE_FIELDS} where collections = (${batch.join(",")}) & ${MAIN_ONLY}; limit ${ID_BATCH};`);
      out.push(...rows.map(toCandidate));
    }
    return out;
  }

  async seriesHighlights(seriesIds: number[], limit: number, now: number): Promise<SeriesHighlights> {
    const ids = safeIds(seriesIds);
    if (!ids.length) return { rated: [], next: null, unrated: [] };
    const where = `collections = (${ids.join(",")}) & ${MAIN_ONLY}`;
    // Asked for apart, so how IGDB sorts games without ratings doesn't matter.
    const [rated, next, unrated] = await Promise.all([
      this.query("games", rawCandidate, `${CANDIDATE_FIELDS} where ${where} & total_rating_count > 0; sort total_rating_count desc; limit ${limit};`),
      this.query("games", rawCandidate, `${CANDIDATE_FIELDS} where ${where} & first_release_date > ${Math.floor(now)}; sort first_release_date asc; limit 1;`),
      this.query(
        "games",
        rawCandidate,
        `${CANDIDATE_FIELDS} where ${where} & total_rating_count = null; sort first_release_date desc; limit ${UNRATED_IN_SERIES};`,
      ),
    ]);
    return { rated: rated.map(toCandidate), next: next[0] ? toCandidate(next[0]) : null, unrated: unrated.map(toCandidate) };
  }

  async image(imageId: string, size: ImageSize): Promise<Uint8Array<ArrayBuffer>> {
    if (!IMAGE_ID.test(imageId)) throw new ProviderError("Bad image id");
    const res = await this.request(`${IMAGE_URL}/${imageSizes[size]}/${imageId}.jpg`, {});
    if (!res.ok) {
      log.debug({ size, imageId, status: res.status }, "IGDB image failed");
      throw new ProviderError(`IGDB image failed (${res.status})`);
    }
    if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) throw new ProviderError("IGDB image too large");
    const bytes = new Uint8Array(await this.reach(() => res.arrayBuffer()));
    if (bytes.length > MAX_IMAGE_BYTES) throw new ProviderError("IGDB image too large");
    log.debug({ size, imageId, kb: Math.round(bytes.length / 1024) }, "IGDB image");
    return bytes;
  }

  private async query<T>(endpoint: string, row: z.ZodType<T>, body: string, retried = { auth: false, rate: false }): Promise<T[]> {
    const token = await this.accessToken();
    await this.waitTurn();
    const start = performance.now();
    const res = await this.request(`${API_URL}/${endpoint}`, {
      method: "POST",
      headers: {
        "Client-ID": this.creds.clientId,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "text/plain",
      },
      body,
    });
    if (res.status === 401 && !retried.auth) {
      // Only drop the token that was refused: another call may have renewed it already.
      if (this.token?.value === token) this.token = null;
      return this.query(endpoint, row, body, { ...retried, auth: true });
    }
    if (res.status === 401 || res.status === 403) throw new ProviderError("IGDB refused the key", true);
    if (res.status === 429 && !retried.rate) {
      await new Promise((r) => setTimeout(r, 1000));
      return this.query(endpoint, row, body, { ...retried, rate: true });
    }
    if (!res.ok) {
      log.debug({ endpoint, status: res.status }, "IGDB query failed");
      throw new ProviderError(`IGDB request failed (${res.status})`);
    }
    const json = await this.readJson(res);
    if (!Array.isArray(json)) throw new ProviderError("IGDB sent an answer ZETA can't read");
    const rows: T[] = [];
    for (const item of json) {
      const parsed = row.safeParse(item);
      if (parsed.success) rows.push(parsed.data);
    }
    const dropped = json.length - rows.length;
    log.debug({ endpoint, results: rows.length, dropped, ms: Math.round(performance.now() - start) }, "IGDB query");
    return rows;
  }

  /** Waits for this call's slot, so calls stay under IGDB's rate limit. */
  private async waitTurn(): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const now = Date.now();
    const start = Math.max(now, this.nextSlot);
    this.nextSlot = start + this.minIntervalMs;
    if (start > now) await new Promise((r) => setTimeout(r, start - now));
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    this.renewing ??= this.fetchToken().finally(() => {
      this.renewing = null;
    });
    this.token = await this.renewing;
    return this.token.value;
  }

  private async fetchToken(): Promise<{ value: string; expiresAt: number }> {
    const res = await this.request(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        client_id: this.creds.clientId,
        client_secret: this.creds.clientSecret,
        grant_type: "client_credentials",
      }),
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new ProviderError("Twitch refused the client ID or secret", true);
    }
    if (!res.ok) throw new ProviderError(`Twitch token request failed (${res.status})`);
    const parsed = rawToken.safeParse(await this.readJson(res));
    const body: RawToken = parsed.success ? parsed.data : {};
    if (!body.access_token) throw new ProviderError("Twitch sent no token");
    // Renew a minute early so a token never expires mid-request.
    return { value: body.access_token, expiresAt: Date.now() + Math.max(0, (body.expires_in ?? 3600) - 60) * 1000 };
  }

  private request(url: string, init: RequestInit): Promise<Response> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = this.off ? AbortSignal.any([this.off, timeout]) : timeout;
    return this.reach(() => this.fetchImpl(url, { ...init, signal }));
  }

  /** An answer's JSON, or undefined when it isn't JSON. A connection lost halfway, or lookups going off, says so. */
  private async readJson(res: Response): Promise<unknown> {
    return parseJson(await this.reach(() => res.text()));
  }

  /** `reaching` IGDB, unless lookups went off: then the step isn't started, or its failure says so. */
  private async reach<T>(step: () => Promise<T>): Promise<T> {
    if (this.off?.aborted) throw new LookupsOffError();
    return reaching("IGDB", step).catch((err: unknown) => {
      throw this.off?.aborted ? new LookupsOffError() : err;
    });
  }
}
