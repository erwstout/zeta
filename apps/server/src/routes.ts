import type { Context } from "hono";
import type { BlankEnv } from "hono/types";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import {
  type ApiErrorBody,
  type ArtKind,
  bulkDeleteSchema,
  bulkStatusSchema,
  finishCountsSchema,
  currentPasswordSchema,
  discoverBrowseSchema,
  entryPatchSchema,
  fileImportSourceSchema,
  type GameAddon,
  type GameDetails,
  type GameSearchResult,
  hidePickSchema,
  igdbSettingsSchema,
  IMAGE_TOO_LARGE,
  IMPORT_TOO_LARGE,
  importChoicesSchema,
  earlierPlaytimeSchema,
  localIsoDate,
  MAX_IMAGE_BYTES,
  MAX_IMPORT_BYTES,
  newGameSchema,
  newSessionSchema,
  pickKeySchema,
  sessionPatchSchema,
  sessionQuerySchema,
  setPasswordSchema,
  skipPasswordSchema,
  settingsPatchSchema,
  steamKeySchema,
  switchSchema,
  upNextAddSchema,
  upNextOrderSchema,
} from "@zeta/shared";
import type { Discover } from "./discover/index.ts";
import type { ArtCache, CachedSize } from "./discover/artCache.ts";
import type { Auth } from "./auth.ts";
import type { Backups } from "./backups.ts";
import type { Database } from "./db/client.ts";
import { AppError, errorMessage } from "./errors.ts";
import { type ImageStore, providerImageUrl } from "./images.ts";
import {
  addFromProvider,
  addManual,
  bulkFinishCounts,
  bulkStatus,
  deleteEntries,
  deleteEntry,
  entryIdForIgdb,
  listEntries,
  patchEntry,
  removeCustomArt,
  requireEntry,
  restoreProviderArt,
  setCustomArt,
} from "./library.ts";
import type { Lookups } from "./lookups.ts";
import type { Sensors } from "./sensors.ts";
import type { Steam } from "./steam.ts";
import type { Updates } from "./updates.ts";
import { IMAGE_ID } from "./providers/igdb.ts";
import { type GameProvider, type ImageSize, ProviderError, type ProviderGame } from "./providers/types.ts";
import { exportAll } from "./export.ts";
import { rowsFromCsv } from "./imports/csv.ts";
import { rowsFromPlayniteJson } from "./imports/playnite.ts";
import type { Imports } from "./imports/index.ts";
import { getAppSettings, patchAppSettings } from "./settings.ts";
import { applyTimeZone } from "./timeZone.ts";
import { isReleased } from "./discover/score.ts";
import { RelatedGames } from "./related.ts";
import { Screenshots } from "./screenshots.ts";
import { clearEarlier, setEarlier } from "./earlier.ts";
import { createSession, deleteSession, listSessions, patchSession } from "./sessions.ts";
import { playtimeStats } from "./stats.ts";
import { storageUse } from "./storage.ts";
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
  steam: Steam;
  sensors: Sensors;
  discover: Discover;
  /** Discover's IGDB covers and heroes, kept on disk. */
  art: ArtCache;
  updates: Updates;
  /** The running version (health and update checks). */
  version: string;
}

/** Turns known errors into JSON answers; anything else is a real 500. */
export function handleError(err: Error, c: Context) {
  const where = { method: c.req.method, path: c.req.path };
  if (err instanceof AppError) {
    if (err instanceof ProviderError) log.warn(where, err.message);
    else log.debug(where, err.message);
    return c.json(err.body(), err.status, err.headers);
  }
  // Hono's own, e.g. malformed JSON.
  if (err instanceof HTTPException) return c.json({ error: err.message } satisfies ApiErrorBody, err.status);
  log.error({ err, ...where }, "Unhandled error");
  return c.json({ error: "Something went wrong" } satisfies ApiErrorBody, 500);
}

/** A form upload's size limit: the file, plus room for the form around it. */
const uploadLimit = (maxBytes: number, error: string) =>
  bodyLimit({ maxSize: maxBytes + 64 * 1024, onError: (c) => c.json({ error } satisfies ApiErrorBody, 413) });

/** An uploaded form: its file, and its fields. A body that isn't a form, or has no file, is a 400. */
async function uploadedForm(c: Context, noFile: string) {
  const { file, ...fields } = await c.req.parseBody().catch(() => {
    throw new AppError("The upload didn't arrive whole. Try again.", 400);
  });
  if (!(file instanceof File)) throw new AppError(noFile, 400);
  return { file, fields };
}

/** A positive id from the URL (library entry, session, import or IGDB game). Anything else is a 404. */
function idParam(param: string, notFound = "Game not found"): number {
  const id = /^[1-9][0-9]{0,15}$/.test(param) ? Number(param) : Number.NaN;
  if (!Number.isSafeInteger(id)) throw new AppError(notFound, 404);
  return id;
}

const sessionId = (param: string) => idParam(param, "Session not found");
const importId = (param: string) => idParam(param, "Import not found");

/** Library: list, add, edit, bulk status, delete, cover upload. Deleting many is a POST: proxies may drop the body of a DELETE. */
export function libraryRoutes({ database: { db }, images, lookups }: RouteDeps) {
  const imageLimit = uploadLimit(MAX_IMAGE_BYTES, IMAGE_TOO_LARGE);
  type ArtContext = Context<BlankEnv, `/:id/${ArtKind}`>;
  const uploadArt = (kind: ArtKind) => async (c: ArtContext) => {
    const { file } = await uploadedForm(c, "Send the image as the form field “file”");
    const bytes = new Uint8Array(await file.arrayBuffer());
    return c.json(await setCustomArt(db, images, idParam(c.req.param("id")), kind, bytes));
  };
  const removeArt = (kind: ArtKind) => async (c: ArtContext) => c.json(await removeCustomArt(db, images, idParam(c.req.param("id")), kind));

  return new Hono()
    .get("/", async (c) => c.json(await listEntries(db)))
    .post("/", jsonBody(newGameSchema), async (c) => {
      const input = c.req.valid("json");
      if (input.source === "manual") return c.json(await addManual(db, input), 201);
      const provider = await lookups.requireProvider();
      return c.json(await addFromProvider(db, provider, images, input), 201);
    })
    .patch("/", jsonBody(bulkStatusSchema), async (c) => {
      const { ids, status } = c.req.valid("json");
      return c.json({ updated: await bulkStatus(db, ids, status) });
    })
    .post("/delete", jsonBody(bulkDeleteSchema), async (c) => c.json({ deleted: await deleteEntries(db, images, c.req.valid("json").ids) }))
    .patch("/finishes", jsonBody(finishCountsSchema), async (c) => c.json({ updated: await bulkFinishCounts(db, c.req.valid("json")) }))
    .get("/:id", async (c) => c.json(await requireEntry(db, idParam(c.req.param("id")))))
    .patch("/:id", jsonBody(entryPatchSchema), async (c) => c.json(await patchEntry(db, idParam(c.req.param("id")), c.req.valid("json"))))
    .delete("/:id", async (c) => {
      await deleteEntry(db, images, idParam(c.req.param("id")));
      return c.body(null, 204);
    })
    .get("/:id/sessions", async (c) => c.json(await listSessions(db, { entryId: idParam(c.req.param("id")), limit: 500 })))
    .post("/:id/sessions", jsonBody(newSessionSchema), async (c) => c.json(await createSession(db, idParam(c.req.param("id")), c.req.valid("json")), 201))
    .put("/:id/earlier", jsonBody(earlierPlaytimeSchema), async (c) => c.json(await setEarlier(db, idParam(c.req.param("id")), c.req.valid("json"))))
    .delete("/:id/earlier", async (c) => c.json(await clearEarlier(db, idParam(c.req.param("id")))))
    .put("/:id/cover", imageLimit, uploadArt("cover"))
    .delete("/:id/cover", removeArt("cover"))
    .put("/:id/hero", imageLimit, uploadArt("hero"))
    .delete("/:id/hero", removeArt("hero"))
    .post("/:id/art/restore", async (c) => {
      const provider = await lookups.requireProvider();
      return c.json(await restoreProviderArt(db, provider, images, idParam(c.req.param("id"))));
    });
}

/** Play log across all games: timeline, edit, delete. Logging goes through /library/:id/sessions. */
export function sessionRoutes({ database: { db } }: RouteDeps) {
  return new Hono()
    .get("/", queryParams(sessionQuerySchema), async (c) => c.json(await listSessions(db, c.req.valid("query"))))
    .patch("/:id", jsonBody(sessionPatchSchema), async (c) => c.json(await patchSession(db, sessionId(c.req.param("id")), c.req.valid("json"))))
    .delete("/:id", async (c) => {
      await deleteSession(db, sessionId(c.req.param("id")));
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
    .delete("/:entryId", async (c) => c.json({ ids: await removeFromUpNext(db, idParam(c.req.param("entryId"))) }));
}

/** Game database: status, key, on/off, search and search thumbnails. */
export function lookupRoutes({ database: { db }, lookups, discover, art }: RouteDeps) {
  const related = new RelatedGames(db);
  const screenshots = new Screenshots(art.dir);
  return (
    new Hono()
      .get("/", async (c) => c.json(await lookups.status()))
      .put("/igdb", jsonBody(igdbSettingsSchema), async (c) => {
        await lookups.saveCredentials(c.req.valid("json"));
        return c.json(await lookups.status());
      })
      .delete("/igdb", async (c) => {
        await lookups.clearCredentials();
        discover.lookupsWentOff();
        return c.json(await lookups.status());
      })
      .put("/enabled", jsonBody(switchSchema), async (c) => {
        const { enabled } = c.req.valid("json");
        await lookups.setEnabled(enabled);
        if (!enabled) discover.lookupsWentOff();
        return c.json(await lookups.status());
      })
      .get("/search", async (c) => {
        const provider = await lookups.requireProvider();
        const hits = await provider.search(c.req.query("q") ?? "");
        const inLibrary = await entryIdForIgdb(
          db,
          hits.map((h) => h.id),
        );
        const results: GameSearchResult[] = hits.map((h) => ({
          igdbId: h.id,
          title: h.title,
          releaseYear: h.releaseYear,
          platforms: h.platforms,
          coverUrl: providerImageUrl("thumb", h.coverImageId),
          inLibrary: inLibrary.get(h.id) ?? null,
        }));
        return c.json(results);
      })
      // The page of a game that isn't in the library. Nothing is saved.
      .get("/game/:igdbId", async (c) => {
        const igdbId = idParam(c.req.param("igdbId"));
        const provider = await lookups.requireProvider();
        const game = await provider.game(igdbId);
        if (!game) return c.json({ error: "Game not found" }, 404);
        return c.json(gameDetails(game));
      })
      .get("/addons/:igdbId", async (c) => {
        const igdbId = idParam(c.req.param("igdbId"));
        const provider = await lookups.requireProvider();
        const addons = await provider.addons(igdbId);
        const inLibrary = await entryIdForIgdb(
          db,
          addons.map((a) => a.id),
        );
        const out: GameAddon[] = addons.map((a) => ({
          igdbId: a.id,
          title: a.title,
          kind: a.kind,
          releaseYear: a.releaseYear,
          coverUrl: providerImageUrl("thumb", a.coverImageId),
          inLibrary: inLibrary.get(a.id) ?? null,
        }));
        return c.json(out);
      })
      .get("/related/:igdbId", async (c) => {
        const igdbId = idParam(c.req.param("igdbId"));
        const provider = await lookups.requireProvider();
        return c.json(await related.get(provider, igdbId));
      })
      .get("/screenshots/:igdbId", async (c) => {
        const igdbId = idParam(c.req.param("igdbId"));
        const provider = await lookups.requireProvider();
        return c.json(await screenshots.list(provider, igdbId));
      })
      .get("/screenshot/:imageId", (c) => proxiedImage(c, lookups, "screenshot", (p, id) => screenshots.get(p, "screenshot", id)))
      .get("/screenshot-full/:imageId", (c) => proxiedImage(c, lookups, "screenshot-full", (p, id) => screenshots.get(p, "screenshot-full", id)))
      .get("/thumb/:imageId", (c) => proxiedImage(c, lookups, "thumb"))
      // Bigger covers, for pick cards. Discover's are kept on disk.
      .get("/cover/:imageId", (c) => proxiedImage(c, lookups, "cover", keptArt(art, "cover")))
      // Wide art, for Discover's "Best match" hero. Kept on disk.
      .get("/hero/:imageId", (c) => proxiedImage(c, lookups, "hero", keptArt(art, "hero")))
  );
}

function gameDetails({ id, releaseDate, coverImageId, heroImageId, ...game }: ProviderGame): GameDetails {
  const { critics, players } = game.ratings;
  const ratingCount = (critics?.count ?? 0) + (players?.count ?? 0);
  return {
    ...game,
    igdbId: id,
    comingSoon: !isReleased({ releaseDate, ratingCount }, Date.now() / 1000),
    coverUrl: providerImageUrl("cover", coverImageId),
    heroUrl: providerImageUrl("hero", heroImageId),
  };
}

/** Gets an image from where it is kept, else from IGDB. */
type ImageLoader = (provider: GameProvider, imageId: string) => Promise<Uint8Array<ArrayBuffer>>;

/** Discover's kept art. A miss is fetched but not kept: the cache holds only what Discover's warm picks. */
const keptArt =
  (art: ArtCache, size: CachedSize): ImageLoader =>
  async (provider, imageId) =>
    (await art.read(size, imageId)) ?? provider.image(imageId, size);

/** An IGDB image, fetched by the server so the browser never talks to IGDB. While lookups are off there are none, not even cached ones. */
async function proxiedImage(c: Context, lookups: Lookups, size: ImageSize, load?: ImageLoader) {
  const imageId = c.req.param("imageId") ?? "";
  if (!IMAGE_ID.test(imageId)) return c.json({ error: "Not found" }, 404);
  const provider = await lookups.requireProvider();
  const bytes = await (load ? load(provider, imageId) : provider.image(imageId, size));
  return c.body(bytes, 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" });
}

/** Discover: picks, refresh, hide and restore. */
export function discoverRoutes({ discover, lookups }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await discover.state()))
    .get("/browse", queryParams(discoverBrowseSchema), async (c) => c.json(await discover.browse(c.req.valid("query"))))
    .post("/refresh", async (c) => {
      await lookups.requireProvider();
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

/** Login status, log in and out, logged-in devices, password on/off. */
export function authRoutes({ auth }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await auth.status(c)))
    .post("/login", jsonBody(currentPasswordSchema), async (c) => {
      await auth.login(c, c.req.valid("json").password);
      return c.json(await auth.statusLoggedIn(c));
    })
    .post("/logout", async (c) => {
      await auth.logout(c);
      return c.json(await auth.status(c));
    })
    .get("/devices", async (c) => c.json(await auth.devices(c)))
    .delete("/devices", async (c) => {
      await auth.logoutOtherDevices(c);
      return c.json(await auth.devices(c));
    })
    .delete("/devices/:id", async (c) => {
      await auth.logoutDevice(c, c.req.param("id"));
      return c.json(await auth.devices(c));
    })
    .put("/password", jsonBody(setPasswordSchema), async (c) => {
      const { password, currentPassword } = c.req.valid("json");
      await auth.setPassword(c, password, currentPassword);
      return c.json(await auth.statusLoggedIn(c));
    })
    .delete("/password", jsonBody(currentPasswordSchema), async (c) => {
      await auth.disable(c, c.req.valid("json").password);
      return c.json(await auth.status(c));
    })
    .put("/home-assistant", jsonBody(skipPasswordSchema), async (c) => {
      await auth.setSkipPassword(c, c.req.valid("json").skipPassword);
      return c.json(await auth.status(c));
    })
    .post("/onboarded", async (c) => {
      await auth.finishOnboarding();
      return c.json(await auth.status(c));
    });
}

/** Display and "what I own" settings. */
export function settingsRoutes({ database: { db }, backups, discover }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await getAppSettings(db)))
    .patch("/", jsonBody(settingsPatchSchema), async (c) => {
      const patch = c.req.valid("json");
      const saved = await patchAppSettings(db, patch);
      if (patch.timeZone) {
        // As stored: another save may have come in between.
        applyTimeZone(saved.timeZone);
        backups.reschedule();
      }
      if (patch.hideVersions !== undefined) await discover.hideVersionsChanged();
      return c.json(saved);
    });
}

/** Full JSON export (a download), nightly SQLite backups, and the disk space it all takes. */
export function dataRoutes({ database: { db }, images, art, backups }: RouteDeps) {
  return new Hono()
    .get("/export", async (c) => {
      const data = await exportAll(db);
      return c.json(data, 200, { "Content-Disposition": `attachment; filename="zeta-export-${localIsoDate()}.json"`, "Cache-Control": "no-store" });
    })
    .get("/backups", (c) => c.json(backups.status()))
    .post("/backups", async (c) => {
      await backups.run().catch((err: unknown) => {
        if (err instanceof AppError) throw err;
        log.error({ err }, "Backup failed");
        throw new AppError(`Couldn't write the backup: ${errorMessage(err)}`, 500);
      });
      return c.json(backups.status());
    })
    .get("/storage", async (c) => {
      const paths = { dbFile: backups.dbFile, imagesDir: images.dir, imageCacheDir: art.dir, backupsDir: backups.dir };
      const use = await storageUse(paths).catch((err: unknown) => {
        log.error({ err }, "Couldn't measure storage");
        // Names the folder: most likely it belongs to another user, which its owner can fix.
        throw new AppError(`Couldn't read ZETA's files: ${errorMessage(err)}`, 500);
      });
      return c.json(use);
    });
}

/** Update checks (GitHub releases) and updating through Watchtower. */
export function updateRoutes({ updates }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await updates.status()))
    .post("/check", async (c) => c.json(await updates.check()))
    .put("/auto-check", jsonBody(switchSchema), async (c) => c.json(await updates.setAutoCheck(c.req.valid("json").enabled)))
    .post("/apply", async (c) => c.json(await updates.start(), 202));
}

/** Sensors in Home Assistant, off by default. */
export function sensorRoutes({ sensors }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await sensors.status()))
    .put("/enabled", jsonBody(switchSchema), async (c) => c.json(await sensors.setEnabled(c.req.valid("json").enabled)));
}

/** Steam settings: import, playtime sync and auto-import (each off by default), my own key + SteamID. */
export function steamRoutes({ steam }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await steam.status()))
    .put("/enabled", jsonBody(switchSchema), async (c) => c.json(await steam.setEnabled(c.req.valid("json").enabled)))
    .put("/key", jsonBody(steamKeySchema), async (c) => c.json(await steam.saveKey(c.req.valid("json"))))
    .delete("/key", async (c) => c.json(await steam.clearKey()))
    .put("/sync", jsonBody(switchSchema), async (c) => c.json(await steam.setSync(c.req.valid("json").enabled)))
    .put("/auto-import", jsonBody(switchSchema), async (c) => c.json(await steam.setAutoImport(c.req.valid("json").enabled)))
    .post("/sync", async (c) => c.json(await steam.syncNow()));
}

/** Imports: start (Steam or a file), review, change choices, apply, discard. */
export function importRoutes({ imports }: RouteDeps) {
  return new Hono()
    .get("/", async (c) => c.json(await imports.list()))
    .post("/steam", async (c) => c.json(await imports.startSteam(), 202))
    .post("/file", uploadLimit(MAX_IMPORT_BYTES, IMPORT_TOO_LARGE), async (c) => {
      const { file, fields } = await uploadedForm(c, "Send the file as the form field “file”");
      const source = fileImportSourceSchema.safeParse(fields.source);
      if (!source.success) return c.json({ error: "Pick Backloggd, Playnite or CSV" }, 400);
      if (file.size > MAX_IMPORT_BYTES) return c.json({ error: IMPORT_TOO_LARGE }, 413);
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
    })
    .get("/:id", async (c) => c.json(await imports.get(importId(c.req.param("id")))))
    .get("/:id/status", async (c) => c.json(await imports.summary(importId(c.req.param("id")))))
    .patch("/:id", jsonBody(importChoicesSchema), async (c) => c.json(await imports.choose(importId(c.req.param("id")), c.req.valid("json").changes)))
    .post("/:id/apply", async (c) => c.json(await imports.apply(importId(c.req.param("id"))), 202))
    .delete("/:id", async (c) => {
      await imports.remove(importId(c.req.param("id")));
      return c.body(null, 204);
    });
}
