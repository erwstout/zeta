import { join } from "node:path";
import { serve } from "@hono/node-server";
import { errorMessage } from "@zeta/shared";
import { createApp } from "./app.ts";
import { resetLoginOnce } from "./auth.ts";
import { Backups } from "./backups.ts";
import { loadConfig } from "./config.ts";
import { ensureWritableDataDir, restrictSecretFiles } from "./data-dir.ts";
import { openDatabase, runMigrations } from "./db/client.ts";
import { cleanUpImports, removeOldImports } from "./imports/index.ts";
import { normalizeSavedPlatforms } from "./library.ts";
import { Updates } from "./updates.ts";
import { version } from "./version.ts";
import { log } from "./log.ts";

// Files ZETA makes are for its own user only: the database and backups hold
// the password hash and API keys.
process.umask(0o077);
const config = loadConfig();
try {
  ensureWritableDataDir(config.dataDir);
} catch (err) {
  log.fatal(errorMessage(err));
  process.exit(1);
}
if (config.trustProxy && !config.trustedProxies.length) {
  log.warn("ZETA_TRUST_PROXY is on with no ZETA_TRUSTED_PROXIES: forwarded headers are only read from loopback (a proxy on this machine). Set ZETA_TRUSTED_PROXIES to your proxy's address.");
}
if (!config.trustProxy && config.trustedProxies.length) {
  log.warn("ZETA_TRUSTED_PROXIES is set but ZETA_TRUST_PROXY is off, so forwarded headers are ignored. Set ZETA_TRUST_PROXY=1 to use them.");
}
for (const file of restrictSecretFiles(config.dbFile, config.backupsDir)) log.warn(`Couldn't make ${file} private (owner-only)`);
const database = openDatabase(config.dbFile);
await runMigrations(database, config.migrationsDir);
const renamed = await normalizeSavedPlatforms(database.db);
if (renamed) log.info(`Standardized platform names on ${renamed} game(s)`);
const imports = await cleanUpImports(database.db);
if (imports.interrupted) log.warn(`${imports.interrupted} import(s) were stopped by the restart; start them again`);
if (imports.removed) log.info(`Removed ${imports.removed} import(s) older than 30 days`);

const reset = await resetLoginOnce(database.db, config.resetLogin, join(config.dataDir, ".login-reset"));
if (reset === "reset") log.warn("ZETA_RESET_LOGIN: password removed, login is off. Set a new one in Settings, then remove ZETA_RESET_LOGIN.");
if (reset === "no-password") log.warn("ZETA_RESET_LOGIN: no password was set. Remove ZETA_RESET_LOGIN.");
if (reset === "already-done") log.warn("ZETA_RESET_LOGIN is still set but already ran once, so it was ignored. Remove it.");

const backups = new Backups(config.dbFile, config.backupsDir);
// Nightly, with the backup: remove imports past their 30 days.
backups.start(3, () =>
  removeOldImports(database.db).then((n) => {
    if (n) log.info(`Removed ${n} import(s) older than 30 days`);
  }),
);

const updates = new Updates({ db: database.db, backups, version, watchtower: config.watchtower });
// Daily check, only when turned on in Settings.
updates.startSchedule();

const app = createApp({
  database,
  imagesDir: config.imagesDir,
  webDir: config.webDir,
  backups,
  discoverSchedule: true,
  updates,
  trustProxy: config.trustProxy,
  trustedProxies: config.trustedProxies,
  allowedHosts: config.allowedHosts,
});
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  log.info(`ZETA ${version} listening on http://${info.address}:${info.port} (data: ${config.dataDir})`);
});

function shutdown(signal: string) {
  log.info(`${signal} received, shutting down`);
  backups.stop();
  updates.stop();
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
