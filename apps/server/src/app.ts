import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, relative } from "node:path";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "@hono/node-server/serve-static";
import { sql } from "drizzle-orm";
import type { ApiErrorBody, Health } from "@zeta/shared";
import type { Database } from "./db/client.ts";
import { errorMessage } from "./errors.ts";
import { ImageStore, removeStaleTemps } from "./images.ts";
import { ArtCache } from "./discover/artCache.ts";
import { Lookups } from "./lookups.ts";
import { ingressPath, localHostsOnly, type NetworkOptions, sameOriginWrites } from "./network.ts";
import { Auth } from "./auth.ts";
import { DEVICE_HINTS } from "./deviceName.ts";
import { Backups } from "./backups.ts";
import {
  authRoutes,
  dataRoutes,
  discoverRoutes,
  handleError,
  imageRoutes,
  importRoutes,
  libraryRoutes,
  lookupRoutes,
  type RouteDeps,
  sensorRoutes,
  sessionRoutes,
  settingsRoutes,
  statsRoutes,
  steamRoutes,
  updateRoutes,
  upNextRoutes,
} from "./routes.ts";
import { Updates, type WatchtowerConfig } from "./updates.ts";
import { Sensors } from "./sensors.ts";
import { Steam } from "./steam.ts";
import { Imports } from "./imports/index.ts";
import { Discover } from "./discover/index.ts";
import { version as buildVersion } from "./version.ts";
import { pinoLogger } from "hono-pino";
import { log } from "./log.ts";

export interface AppOptions extends NetworkOptions {
  database: Database;
  /** Where game art is stored. */
  imagesDir: string;
  /** Built web app folder. Skipped when missing. */
  webDir?: string;
  /** For outside calls (IGDB). Tests pass a fake. */
  fetch?: typeof fetch;
  /** Nightly backups. Default: none (API reports them unavailable). */
  backups?: Backups;
  /** Login. Tests pass one to tune the throttle. */
  auth?: Auth;
  /** Keep a set password from being changed or turned off (ZETA_LOCK_LOGIN). Ignored when `auth` is given. */
  lockLogin?: boolean;
  /** Gap between IGDB calls. Default: IGDB's rate limit. Tests pass 0. */
  igdbMinIntervalMs?: number;
  /** Game database lookups; the server passes the one its sensors use too. Default: one of its own. */
  lookups?: Lookups;
  /** Refresh Discover's picks daily in the background. Off in tests. */
  discoverSchedule?: boolean;
  /** Updates from Settings through Watchtower. Default: none (manual updates). Ignored when `updates` is given. */
  watchtower?: WatchtowerConfig | null;
  /** Update checks; the server passes one so it can stop its schedule. Default: one with no schedule. */
  updates?: Updates;
  /** Steam settings and playtime sync; the server passes one so it can stop its schedule. Default: one with no schedule. */
  steam?: Steam;
  /** Home Assistant sensors; the server passes one that has a broker. Default: one without. */
  sensors?: Sensors;
  /** The running version. Default: this build's. Tests pass one. */
  version?: string;
}

/** File types the web build serves. A missing one is a 404, not the app. */
const STATIC_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".css",
  ".map",
  ".json",
  ".webmanifest",
  ".wasm",
  ".txt",
  ".xml",
  ".html",
  ".ico",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".webp",
  ".avif",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
]);

/** Most bytes in a JSON request. The biggest real one (every choice of a 5,000 game import) is about half of this. */
export const MAX_JSON_BYTES = 1024 * 1024;
/** Most bytes in an /api/auth request: two of the longest passwords, with every character escaped, are under a third of this. */
export const MAX_AUTH_BYTES = 8 * 1024;

/**
 * Caps JSON request bodies. File uploads are the exception: their routes set
 * their own limit, need a login, and no JSON route reads a multipart body.
 */
function limitBodies(maxSize: number): MiddlewareHandler {
  const limit = bodyLimit({ maxSize, onError: (c) => c.json({ error: "Request too large" } satisfies ApiErrorBody, 413) });
  return (c, next) => (/^multipart\/form-data\b/i.test(c.req.header("content-type")?.trim() ?? "") ? next() : limit(c, next));
}

/** A request still running after this long is worth a line in the log. */
const SLOW_REQUEST_MS = 10_000;

/**
 * Logs a request that is taking long while it runs, and then how it ended. Its
 * own log line is at debug and only comes at the end, so a stuck one would leave no trace.
 */
function logSlowRequests(): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    const what = `${c.req.method} ${c.req.path}`;
    let slow = false;
    const timer = setTimeout(() => {
      slow = true;
      log.info(`${what} is still running after ${SLOW_REQUEST_MS / 1000} seconds`);
    }, SLOW_REQUEST_MS);
    timer.unref();
    try {
      await next();
    } finally {
      clearTimeout(timer);
      if (slow) log.info(`${what} ended with ${c.res.status} after ${Math.round((performance.now() - started) / 1000)} seconds`);
    }
  };
}

/** The JSON API, mounted at /api. Chained so its routes stay in the type. */
export function createApi(deps: RouteDeps) {
  const { database, version } = deps;
  return (
    new Hono()
      .route("/auth", authRoutes(deps))
      .route("/settings", settingsRoutes(deps))
      .route("/data", dataRoutes(deps))
      .route("/library", libraryRoutes(deps))
      .route("/sessions", sessionRoutes(deps))
      .route("/stats", statsRoutes(deps))
      .route("/up-next", upNextRoutes(deps))
      .route("/lookups", lookupRoutes(deps))
      .route("/steam", steamRoutes(deps))
      .route("/sensors", sensorRoutes(deps))
      .route("/imports", importRoutes(deps))
      .route("/discover", discoverRoutes(deps))
      .route("/images", imageRoutes(deps))
      .route("/updates", updateRoutes(deps))
      .get("/health", async (c) => {
        let db: Health["db"] = "ok";
        try {
          await database.db.get(sql`select 1`);
        } catch {
          db = "error";
        }
        const body: Health = { status: db === "ok" ? "ok" : "error", version, db };
        return c.json(body, db === "ok" ? 200 : 503);
      })
      // Catch-all so unknown API paths get a JSON 404, never the web app.
      .all("*", (c) => c.json({ error: "Not found" }, 404))
  );
}

/** API routes, for the web app's typed client (`hc<ApiRoutes>("/api")`). */
export type ApiRoutes = ReturnType<typeof createApi>;

/**
 * Vite puts hashed, never-changing bundles in assets/: cache those for a year.
 * Everything else (index.html, favicon) must revalidate, so after an upgrade
 * the browser picks up the new index and never asks for deleted bundles.
 * So never put unhashed files under an `assets/` folder in apps/web/public:
 * they would be cached as immutable too.
 */
function setCacheHeaders(path: string, c: Context) {
  // Also on the uncompressed version, so a proxy's cache keeps them apart. Set on
  // everything for simplicity: files with only one version (fonts) don't need it.
  c.header("Vary", "Accept-Encoding");
  // Browsers only follow this on the page itself.
  if (/(^|[\\/])index\.html(\.\w+)?$/.test(path)) c.header("Accept-CH", DEVICE_HINTS);
  c.header("Cache-Control", /(^|[\\/])assets[\\/]/.test(path) ? "public, max-age=31536000, immutable" : "no-cache");
}

/**
 * The page for a ZETA opened through Home Assistant, which serves it under a
 * path of its own: every address in index.html starts there instead of at "/".
 * That includes the zeta-base meta tag, which tells the web app. Its scripts
 * and styles find each other by relative addresses (see apps/web/vite.config.ts).
 */
function homeAssistantPage(webDir: string, network: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    const path = ingressPath(c, network);
    // The page itself, and the app's routes. Other files are the same everywhere.
    if (!path || (c.req.path !== "/index.html" && STATIC_EXTENSIONS.has(extname(c.req.path).toLowerCase()))) return next();
    const indexHtml = await readFile(join(webDir, "index.html"), "utf8");
    setCacheHeaders("index.html", c);
    return c.html(indexHtml.replaceAll('="/', `="${path}/`));
  };
}

export function createApp(options: AppOptions) {
  const {
    database,
    imagesDir,
    webDir,
    fetch: fetchImpl,
    backups: backupsOption,
    auth: authOption,
    lockLogin,
    igdbMinIntervalMs,
    discoverSchedule,
    watchtower,
    updates: updatesOption,
    steam: steamOption,
    sensors: sensorsOption,
    lookups: lookupsOption,
    version = buildVersion,
    ...network
  } = options;
  const backups = backupsOption ?? new Backups(null, "");
  const auth = authOption ?? new Auth(database.db, undefined, network, lockLogin);
  const images = new ImageStore(imagesDir);
  const lookups = lookupsOption ?? new Lookups(database.db, fetchImpl, igdbMinIntervalMs);
  const steam = steamOption ?? new Steam(database.db, fetchImpl);
  const sensors = sensorsOption ?? new Sensors({ database, images, lookups, broker: null, homeAssistant: network.homeAssistant });
  void removeStaleTemps(imagesDir).catch((err: unknown) => log.warn(`Couldn't clean up the images folder: ${errorMessage(err)}`));
  const imports = new Imports(database.db, lookups, images, steam);
  // Next to the images folder, not in it: these are IGDB's, not mine, and are never exported.
  const art = new ArtCache(join(dirname(imagesDir), "igdb-cache"));
  const discover = new Discover(
    database.db,
    () => lookups.provider(),
    async () => (await lookups.status()).available,
    undefined,
    art,
  );
  if (discoverSchedule) discover.start();
  const updates = updatesOption ?? new Updates({ db: database.db, backups, version, fetch: fetchImpl, watchtower });
  const app = new Hono();
  app.onError(handleError);
  app.use("/api/*", logSlowRequests());
  // One line per API call, at debug (errors at error). Method and path only:
  // headers carry the session cookie and query strings can hold searches.
  app.use(
    "/api/*",
    pinoLogger({
      pino: log,
      http: {
        reqId: false,
        onReqBindings: () => ({}),
        onResBindings: () => ({}),
        onResLevel: (c) => (c.res.status >= 500 ? "error" : "debug"),
        onResMessage: (c) => `${c.req.method} ${c.req.path} ${c.res.status}`,
      },
    }),
  );
  app.use(
    secureHeaders({
      // Left to a reverse proxy: a browser applies it to every port of the host name (and here its subdomains), so
      // opening ZETA once over HTTPS would lock it out of the plain HTTP services next to it for months.
      strictTransportSecurity: false,
      // No third-party scripts, fonts or images: everything is served from here.
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        // These two don't fall back to defaultSrc.
        baseUri: ["'self'"],
        formAction: ["'self'"],
      },
    }),
  );
  // JSON only: images are compressed already. The web app's files are compressed at build time (below).
  app.use("/api/*", compress());
  app.use(
    "/api/*",
    localHostsOnly(() => auth.enabled(), network),
  );
  app.use("/api/*", sameOriginWrites(network));
  // Anyone can call /api/auth/login, and many big or unfinished bodies there would fill the server's memory.
  app.use("/api/auth/*", limitBodies(MAX_AUTH_BYTES));
  app.use("/api/*", auth.guard());
  // After the guard, as this reads a body with no declared length: only once the request was let in (logged in, or login off).
  app.use("/api/*", limitBodies(MAX_JSON_BYTES));
  app.route(
    "/api",
    createApi({
      database,
      images,
      lookups,
      imports,
      steam,
      sensors,
      discover,
      art,
      auth,
      backups,
      updates,
      version,
    }),
  );

  if (webDir && existsSync(webDir)) {
    // serveStatic resolves root from the working directory.
    const root = relative(process.cwd(), webDir) || ".";
    // First: the page on disk is for "/", and must not be sent as is through Home Assistant.
    app.use("*", homeAssistantPage(webDir, network));
    // Precompressed: sends the .br or .gz the web build put next to a file, when the browser takes it.
    // Accept-Encoding entries with a q-value (gzip;q=1.0) aren't matched: those rare clients get the plain file.
    app.use("*", serveStatic({ root, precompressed: true, onFound: setCacheHeaders }));
    // SPA fallback: app routes get index.html so client routing works. Paths
    // ending in a static file extension are missing files (e.g. an old hashed
    // bundle after an upgrade) and get a real 404, never HTML served as JS.
    // Other dots (e.g. a slug like /game/foo.2) still reach the app.
    const indexHtml = serveStatic({ root, path: "index.html", onFound: setCacheHeaders });
    app.use("*", async (c, next) => (STATIC_EXTENSIONS.has(extname(c.req.path).toLowerCase()) ? c.notFound() : indexHtml(c, next)));
  }

  return app;
}
