import type { Context } from "hono";
import type { BlankEnv } from "hono/types";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import {
  type ApiErrorBody, type ArtKind, bulkStatusSchema, disableLoginSchema, discoverBrowseSchema, entryPatchSchema, fileImportSourceSchema,
  type GameAddon, type GameSearchResult, hidePickSchema, igdbSettingsSchema, IMAGE_TOO_LARGE, importChoicesSchema, loginSchema,
  earlierPlaytimeSchema, lookupsSchema, MAX_IMAGE_BYTES, MAX_IMPORT_BYTES, newGameSchema, newSessionSchema, pickKeySchema, sessionPatchSchema, sessionQuerySchema,
  setPasswordSchema, settingsPatchSchema, steamEnabledSchema, steamKeySchema, updateAutoCheckSchema, upNextAddSchema, upNextOrderSchema,
} from "@zeta/shared";
import type { Discover } from "./discover/index.ts";
import type { ArtCache } from "./discover/artCache.ts";
import { type Auth, AuthError, TooManyAttemptsError, WeakPasswordError } from "./auth.ts";
import type { Backups } from "./backups.ts";
import type { Database } from "./db/client.ts";
import { ImageError, type ImageStore } from "./images.ts";
import {
  addFromProvider, addManual, bulkStatus, deleteEntry, DuplicateError, entryIdForIgdb, getEntry, LibraryError,
  listEntries, patchEntry, removeCustomArt, restoreProviderArt, setCustomArt,
} from "./library.ts";
import type { Lookups } from "./lookups.ts";
import type { Updates } from "./updates.ts";
import { IMAGE_ID } from "./providers/igdb.ts";
import { type ImageSize, ProviderError } from "./providers/types.ts";
import { exportAll } from "./export.ts";
import { ImportFileError, rowsFromCsv } from "./imports/csv.ts";
import { rowsFromPlayniteJson } from "./imports/playnite.ts";
import type { Imports } from "./imports/index.ts";
import { getAppSettings, patchAppSettings } from "./settings.ts";
import { RelatedGames } from "./related.ts";
import { clearEarlier, setEarlier } from "./earlier.ts";
import { createSession, deleteSession, listSessions, patchSession } from "./sessions.ts";
import { playtimeStats } from "./stats.ts";
import { addToUpNext, removeFromUpNext, reorderUpNext, upNextIds } from "./up-next.ts";
import { jsonBody, queryParams } from "./validate.ts";
import { log } from "./log.ts";

export interface RouteDeps {
  database: Database;
  images: ImageStore;
  lookups: Lookups;
  auth: Auth;
  backups: Backups;
  imports: Imports;
  discover: Discover;
  /** Discover's IGDB covers and heroes, kept on disk. */
  art: ArtCache;
  updates: Updates;
  /** The running version (health and update checks). */
  version: string;
}

/** Turns known errors into JSON answers; anything else is a real 500. */
export function handleError(err: Error, c: Context) {
  const known = err instanceof DuplicateError || err instanceof LibraryError || err instanceof AuthError ||
    err instanceof TooManyAttemptsError || err instanceof ImageError || err instanceof ImportFileError || err instanceof WeakPasswordError;
  const where = { method: c.req.method, path: c.req.path };
  if (err instanceof ProviderError) log.warn(where, `Game database: ${err.message}`);
  else if (known) log.debug(where, err.message);
  if (err instanceof DuplicateError) {
    return c.json({ error: err.message, duplicate: err.existing, exact: err.exact } satisfies ApiErrorBody, 409);
  }
  if (err instanceof LibraryError || err instanceof AuthError) return c.json({ error: err.message }, err.status);
  if (err instanceof TooManyAttemptsError) {
    return c.json({ error: err.message }, 429, { "Retry-After": String(err.retryAfter) });
  }
  if (err instanceof ImageError || err instanceof ImportFileError || err instanceof WeakPasswordError) return c.json({ error: err.message }, 400);
  if (err instanceof ProviderError) return c.json({ error: err.message }, err.badCredentials ? 400 : 502);
  if (err instanceof HTTPException) return err.getResponse();
  log.error({ err, method: c.req.method, path: c.req.path }, "Unhandled error");
  return c.json({ error: "Something went wrong" }, 500);
}

/** A positive id from the URL (library entry, session or IGDB game). Anything else is a 404. */
function entryId(param: string, notFound = "Game not found"): number {
  const id = /^[1-9][0-9]{0,15}$/.test(param) ? Number(param) : Number.NaN;
  if (!Number.isSafeInteger(id)) throw new LibraryError(notFound, 404);
  return id;
}

const lookupsOff = { error: "Game lookups are off or no IGDB key is set" } as const;

/** Library: list, add, edit, bulk status, delete, cover upload. */
export function libraryRoutes({ database: { db }, images, lookups }: RouteDeps) {
  const imageLimit = bodyLimit({ maxSize: MAX_IMAGE_BYTES + 64 * 1024, onError: (c) => c.json({ error: IMAGE_TOO_LARGE }, 413) });
  type ArtContext = Context<BlankEnv, `/:id/${ArtKind}`>;
  const uploadArt = (kind: ArtKind) => async (c: ArtContext) => {
    const body = await c.req.parseBody();
    const file = body.file;
    if (!(file instanceof File)) return c.json({ error: "Send the image as the form field “file”" }, 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    return c.json(await setCustomArt(db, images, entryId(c.req.param("id")), kind, bytes));
  };
  const removeArt = (kind: ArtKind) => async (c: ArtContext) =>
    c.json(await removeCustomArt(db, images, entryId(c.req.param("id")), kind));

  return new Hono()
    .get("/", async (c) => c.json(await listEntries(db)))
    .post("/", jsonBody(newGameSchema), async (c) => {
      const input = c.req.valid("json");
      if (input.source === "manual") return c.json(await addManual(db, input), 201);
      const provider = await lookups.provider();
      if (!provider) return c.json(lookupsOff, 409);
      return c.json(await addFromProvider(db, provider, images, input), 201);
    })
    .patch("/", jsonBody(bulkStatusSchema), async (c) => {
      const { ids, status } = c.req.valid("json");
      return c.json({ updated: await bulkStatus(db, ids, status) });
    })
    .get("/:id", async (c) => {
      const entry = await getEntry(db, entryId(c.req.param("id")));
      return entry ? c.json(entry) : c.json({ error: "Game not found" }, 404);
    })
    .patch("/:id", jsonBody(entryPatchSchema), async (c) =>
      c.json(await patchEntry(db, entryId(c.req.param("id")), c.req.valid("json"))),
    )
    .delete("/:id", async (c) => {
      await deleteEntry(db, images, entryId(c.req.param("id")));
      return c.body(null, 204);
    })
    .get("/:id/sessions", async (c) => c.json(await listSessions(db, { entryId: entryId(c.req.param("id")), limit: 500 })))
    .post("/:id/sessions", jsonBody(newSessionSchema), async (c) =>
      c.json(await createSession(db, entryId(c.req.param("id")), c.req.valid("json")), 201),
    )
    .put("/:id/earlier", jsonBody(earlierPlaytimeSchema), async (c) =>
      c.json(await setEarlier(db, entryId(c.req.param("id")), c.req.valid("json"))),
    )
    .delete("/:id/earlier", async (c) => c.json(await clearEarlier(db, entryId(c.req.param("id")))))
    .put("/:id/cover", imageLimit, uploadArt("cover"))
    .delete("/:id/cover", removeArt("cover"))
    .put("/:id/hero", imageLimit, uploadArt("hero"))
    .delete("/:id/hero", removeArt("hero"))
    .post("/:id/art/restore", async (c) => {
      const provider = await lookups.provider();
      if (!provider) return c.json(lookupsOff, 409);
      return c.json(await restoreProviderArt(db, provider, images, entryId(c.req.param("id"))));
    });
}

/** Play log across all games: timeline, edit, delete. Logging goes through /library/:id/sessions. */
export function sessionRoutes({ database: { db } }: RouteDeps) {
  return new Hono()
    .get("/", queryParams(sessionQuerySchema), async (c) => c.json(await listSessions(db, c.req.valid("query"))))
    .patch("/:id", jsonBody(sessionPatchSchema), async (c) =>
      c.json(await patchSession(db, entryId(c.req.param("id"), "Session not found"), c.req.valid("json"))),
    )
    .delete("/:id", async (c) => {
      await deleteSession(db, entryId(c.req.param("id"), "Session not found"));
      return c.body(null, 204);
    });
}

/** Stats: the play log added up. Read-only. */
export function statsRoutes({ database: { db } }: RouteDeps) {
  return new Hono().get("/playtime", async (c) => c.json(await playtimeStats(db)));
}

/** Up next queue. Each call answers with the queue's entry ids, in order. */
export function upNextRoutes({ database: { db } }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json({ ids: await upNextIds(db) }))
    .post("/", jsonBody(upNextAddSchema), async (c) => {
      const { entryId: id, top } = c.req.valid("json");
      return c.json({ ids: await addToUpNext(db, id, top) });
    })
    .put("/", jsonBody(upNextOrderSchema), async (c) => c.json({ ids: await reorderUpNext(db, c.req.valid("json").ids) }))
    .delete("/:entryId", async (c) => c.json({ ids: await removeFromUpNext(db, [entryId(c.req.param("entryId"))]) }));
}

/** Game database: status, key, on/off, search and search thumbnails. */
export function lookupRoutes({ database: { db }, lookups, art }: RouteDeps) {
  const related = new RelatedGames(db);
  return new Hono()
    .get("/", async (c) => c.json(await lookups.status()))
    .put("/igdb", jsonBody(igdbSettingsSchema), async (c) => {
      await lookups.saveCredentials(c.req.valid("json"));
      return c.json(await lookups.status());
    })
    .delete("/igdb", async (c) => {
      await lookups.clearCredentials();
      return c.json(await lookups.status());
    })
    .put("/enabled", jsonBody(lookupsSchema), async (c) => {
      await lookups.setEnabled(c.req.valid("json").enabled);
      return c.json(await lookups.status());
    })
    .get("/search", async (c) => {
      const provider = await lookups.provider();
      if (!provider) return c.json(lookupsOff, 409);
      const hits = await provider.search(c.req.query("q") ?? "");
      const inLibrary = await entryIdForIgdb(db, hits.map((h) => h.id));
      const results: GameSearchResult[] = hits.map((h) => ({
        igdbId: h.id,
        title: h.title,
        releaseYear: h.releaseYear,
        platforms: h.platforms,
        // Thumbnails come through the server: the browser never talks to IGDB.
        coverUrl: h.coverImageId ? `/api/lookups/thumb/${h.coverImageId}` : null,
        inLibrary: inLibrary.get(h.id) ?? null,
      }));
      return c.json(results);
    })
    .get("/addons/:igdbId", async (c) => {
      const igdbId = entryId(c.req.param("igdbId"));
      const provider = await lookups.provider();
      if (!provider) return c.json(lookupsOff, 409);
      const addons = await provider.addons(igdbId);
      const inLibrary = await entryIdForIgdb(db, addons.map((a) => a.id));
      const out: GameAddon[] = addons.map((a) => ({
        igdbId: a.id,
        title: a.title,
        kind: a.kind,
        releaseYear: a.releaseYear,
        coverUrl: a.coverImageId ? `/api/lookups/thumb/${a.coverImageId}` : null,
        inLibrary: inLibrary.get(a.id) ?? null,
      }));
      return c.json(out);
    })
    .get("/related/:igdbId", async (c) => {
      const igdbId = entryId(c.req.param("igdbId"));
      const provider = await lookups.provider();
      if (!provider) return c.json(lookupsOff, 409);
      return c.json(await related.get(provider, igdbId));
    })
    .get("/thumb/:imageId", (c) => proxiedImage(c, lookups, "thumb"))
    // Bigger covers, for pick cards. Discover's are kept on disk.
    .get("/cover/:imageId", (c) => proxiedImage(c, lookups, "cover", art))
    // Wide art, for Discover's "Best match" hero. Kept on disk.
    .get("/hero/:imageId", (c) => proxiedImage(c, lookups, "hero", art));
}

/** An IGDB image, fetched by the server so the browser never talks to IGDB. */
async function proxiedImage(c: Context, lookups: Lookups, size: ImageSize, art?: ArtCache) {
  const imageId = c.req.param("imageId") ?? "";
  if (!IMAGE_ID.test(imageId)) return c.json({ error: "Not found" }, 404);
  let bytes = art && size !== "thumb" ? await art.read(size, imageId) : null;
  if (!bytes) {
    const provider = await lookups.provider();
    if (!provider) return c.json(lookupsOff, 409);
    // A miss is fetched but not kept: the cache holds only what Discover's warm picks.
    bytes = await provider.image(imageId, size);
  }
  return c.body(bytes, 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
}

/** Discover: picks, refresh, hide and restore. */
export function discoverRoutes({ discover, lookups }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await discover.state()))
    .get("/browse", queryParams(discoverBrowseSchema), async (c) => c.json(await discover.browse(c.req.valid("query"))))
    .post("/refresh", async (c) => {
      if (!(await lookups.status()).available) return c.json(lookupsOff, 409);
      discover.refreshInBackground();
      return c.json(await discover.state(), 202);
    })
    .get("/hidden", async (c) => c.json(await discover.hidden()))
    .post("/hidden", jsonBody(hidePickSchema), async (c) => c.json(await discover.hide(c.req.valid("json")), 201))
    .delete("/hidden/:key", async (c) => {
      const key = pickKeySchema.safeParse(c.req.param("key"));
      if (!key.success) return c.json({ error: "Not found" }, 404);
      await discover.unhide(key.data);
      return c.body(null, 204);
    });
}

/**
 * Stored art. Names are content hashes, so they can be cached forever, but
 * only by the browser: "private" keeps a reverse proxy from caching art and
 * serving it to people who aren't logged in.
 */
export function imageRoutes({ images }: RouteDeps) {
  return new Hono().get("/:name", async (c) => {
    const image = await images.read(c.req.param("name"));
    if (!image) return c.json({ error: "Not found" }, 404);
    return c.body(image.bytes, 200, {
      "Content-Type": image.type,
      "Cache-Control": "private, max-age=31536000, immutable",
    });
  });
}

/** Login status, log in and out, password on/off. */
export function authRoutes({ auth }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await auth.status(c)))
    .post("/login", jsonBody(loginSchema), async (c) => {
      await auth.login(c, c.req.valid("json").password);
      // Not auth.status(): this request doesn't carry the new cookie yet.
      return c.json({ enabled: await auth.enabled(), authenticated: true, onboarded: await auth.onboarded() });
    })
    .post("/logout", async (c) => {
      await auth.logout(c);
      return c.json(await auth.status(c));
    })
    .put("/password", jsonBody(setPasswordSchema), async (c) => {
      const { password, currentPassword } = c.req.valid("json");
      await auth.setPassword(c, password, currentPassword);
      return c.json({ enabled: true, authenticated: true, onboarded: await auth.onboarded() });
    })
    .delete("/password", jsonBody(disableLoginSchema), async (c) => {
      await auth.disable(c, c.req.valid("json").password);
      return c.json(await auth.status(c));
    })
    .post("/onboarded", async (c) => {
      await auth.finishOnboarding();
      return c.json(await auth.status(c));
    });
}

/** Display and "what I own" settings. */
export function settingsRoutes({ database: { db } }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await getAppSettings(db)))
    .patch("/", jsonBody(settingsPatchSchema), async (c) => c.json(await patchAppSettings(db, c.req.valid("json"))));
}

/** Full JSON export (a download) and nightly SQLite backups. */
export function dataRoutes({ database: { db }, backups }: RouteDeps) {
  return new Hono()
    .get("/export", async (c) => {
      const data = await exportAll(db);
      const date = data.exportedAt.slice(0, 10);
      return c.json(data, 200, { "Content-Disposition": `attachment; filename="zeta-export-${date}.json"`, "Cache-Control": "no-store" });
    })
    .get("/backups", (c) => c.json(backups.status()))
    .post("/backups", async (c) => {
      await backups.run();
      return c.json(backups.status());
    });
}

/** Update checks (GitHub releases) and updating through Watchtower. */
export function updateRoutes({ updates }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await updates.status()))
    .post("/check", async (c) => c.json(await updates.check()))
    .put("/auto-check", jsonBody(updateAutoCheckSchema), async (c) => c.json(await updates.setAutoCheck(c.req.valid("json").enabled)))
    .post("/apply", async (c) => c.json(await updates.start(), 202));
}

/** Steam import settings: off by default, my own key + SteamID. */
export function steamRoutes({ imports }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await imports.steamStatus()))
    .put("/enabled", jsonBody(steamEnabledSchema), async (c) => c.json(await imports.setSteamEnabled(c.req.valid("json").enabled)))
    .put("/key", jsonBody(steamKeySchema), async (c) => c.json(await imports.saveSteamKey(c.req.valid("json"))))
    .delete("/key", async (c) => c.json(await imports.clearSteamKey()));
}

/** Imports: start (Steam or a file), review, change choices, apply, discard. */
export function importRoutes({ imports }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await imports.list()))
    .post("/steam", async (c) => c.json(await imports.startSteam(), 202))
    .post(
      "/file",
      bodyLimit({ maxSize: MAX_IMPORT_BYTES + 64 * 1024, onError: (c) => c.json({ error: "The file is larger than 5 MB" }, 413) }),
      async (c) => {
        const body = await c.req.parseBody();
        const file = body.file;
        const source = fileImportSourceSchema.safeParse(body.source);
        if (!(file instanceof File)) return c.json({ error: "Send the file as the form field “file”" }, 400);
        if (!source.success) return c.json({ error: "Pick Backloggd, Playnite or CSV" }, 400);
        if (file.size > MAX_IMPORT_BYTES) return c.json({ error: "The file is larger than 5 MB" }, 413);
        let text: string;
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        } catch {
          const kind = source.data === "playnite" ? "file" : "CSV";
          return c.json({ error: `Save the ${kind} as UTF-8, then try again` }, 400);
        }
        // Playnite exports come as JSON (playnite-json) or CSV (Library Exporter Advanced).
        const isJson = source.data === "playnite" && /^\uFEFF?\s*[[{]/.test(text);
        const { rows, notice } = isJson ? rowsFromPlayniteJson(text) : rowsFromCsv(text, source.data);
        return c.json(await imports.startFile(source.data, file.name || (source.data === "playnite" ? "Playnite file" : "import.csv"), notice, rows), 202);
      },
    )
    .get("/:id", async (c) => c.json(await imports.get(entryId(c.req.param("id"), "Import not found"))))
    .get("/:id/status", async (c) => c.json(await imports.summary(entryId(c.req.param("id"), "Import not found"))))
    .patch("/:id", jsonBody(importChoicesSchema), async (c) =>
      c.json(await imports.choose(entryId(c.req.param("id"), "Import not found"), c.req.valid("json").changes)),
    )
    .post("/:id/apply", async (c) => c.json(await imports.apply(entryId(c.req.param("id"), "Import not found")), 202))
    .delete("/:id", async (c) => {
      await imports.remove(entryId(c.req.param("id"), "Import not found"));
      return c.body(null, 204);
    });
}
