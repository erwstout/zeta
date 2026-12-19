import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { resetLoginOnce } from "./auth.ts";
import { Backups } from "./backups.ts";
import { loadConfig } from "./config.ts";
import { ensureWritableDataDir } from "./data-dir.ts";
import { openDatabase, runMigrations } from "./db/client.ts";
import { cleanUpImports, removeOldImports } from "./imports/index.ts";
import { normalizeSavedPlatforms } from "./library.ts";
import { version } from "./version.ts";

const config = loadConfig();
try {
  ensureWritableDataDir(config.dataDir);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
const database = openDatabase(config.dbFile);
await runMigrations(database, config.migrationsDir);
const renamed = await normalizeSavedPlatforms(database.db);
if (renamed) console.log(`Standardized platform names on ${renamed} game(s)`);
const imports = await cleanUpImports(database.db);
if (imports.interrupted) console.warn(`${imports.interrupted} import(s) were stopped by the restart; start them again`);
if (imports.removed) console.log(`Removed ${imports.removed} import(s) older than 30 days`);

const reset = await resetLoginOnce(database.db, config.resetLogin, join(config.dataDir, ".login-reset"));
if (reset === "reset") console.warn("ZETA_RESET_LOGIN: password removed, login is off. Set a new one in Settings, then remove ZETA_RESET_LOGIN.");
if (reset === "no-password") console.warn("ZETA_RESET_LOGIN: no password was set. Remove ZETA_RESET_LOGIN.");
if (reset === "already-done") console.warn("ZETA_RESET_LOGIN is still set but already ran once, so it was ignored. Remove it.");

const backups = new Backups(config.dbFile, config.backupsDir);
// Nightly, with the backup: remove imports past their 30 days.
backups.start(3, () =>
  removeOldImports(database.db).then((n) => {
    if (n) console.log(`Removed ${n} import(s) older than 30 days`);
  }),
);

const app = createApp({
  database,
  imagesDir: config.imagesDir,
  webDir: config.webDir,
  backups,
  discoverSchedule: true,
  trustProxy: config.trustProxy,
  allowedHosts: config.allowedHosts,
});
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  console.log(`ZETA ${version} listening on http://${info.address}:${info.port} (data: ${config.dataDir})`);
});

function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`);
  backups.stop();
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
