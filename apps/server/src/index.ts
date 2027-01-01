import { join } from "node:path";
import { serve } from "@hono/node-server";
import { IMPORT_KEEP_DAYS, localTimeZone } from "@zeta/shared";
import { errorMessage } from "./errors.ts";
import { createApp } from "./app.ts";
import { resetLoginOnce } from "./auth.ts";
import { Backups } from "./backups.ts";
import { type Config, loadConfig } from "./config.ts";
import { ensureWritableDataDir, restrictSecretFiles } from "./data-dir.ts";
import { fromNewerVersion, openDatabase, runMigrations } from "./db/client.ts";
import { cleanUpImports, removeOldImports } from "./imports/index.ts";
import { normalizeSavedPlatforms } from "./library.ts";
import { ImageStore } from "./images.ts";
import { Lookups } from "./lookups.ts";
import { Sensors } from "./sensors.ts";
import { Steam } from "./steam.ts";
import { applySavedTimeZone } from "./timeZone.ts";
import { Updates } from "./updates.ts";
import { version } from "./version.ts";
import { log } from "./log.ts";

// Files ZETA makes are for its own user only: the database and backups hold
// the password hash and API keys.
process.umask(0o077);
let config: Config;
try {
  config = loadConfig();
  ensureWritableDataDir(config.dataDir);
} catch (err) {
  log.fatal(errorMessage(err));
  process.exit(1);
}
if (config.trustProxy && !config.trustedProxies.length) {
  log.warn(
    "ZETA_TRUST_PROXY is on with no ZETA_TRUSTED_PROXIES: forwarded headers are only read from loopback (a proxy on this machine). Set ZETA_TRUSTED_PROXIES to your proxy's address.",
  );
}
if (!config.trustProxy && config.clientIpHeader) {
  log.warn("ZETA_CLIENT_IP_HEADER is set but ZETA_TRUST_PROXY is off, so it is ignored. Set ZETA_TRUST_PROXY=1 to use it.");
}
if (!config.trustProxy && config.trustedProxies.length) {
  log.warn("ZETA_TRUSTED_PROXIES is set but ZETA_TRUST_PROXY is off, so forwarded headers are ignored. Set ZETA_TRUST_PROXY=1 to use them.");
}
for (const file of restrictSecretFiles(config.dbFile, config.backupsDir)) log.warn(`Couldn't make ${file} private (owner-only)`);
const database = openDatabase(config.dbFile);
const backups = new Backups(config.dbFile, config.backupsDir);
await runMigrations(database, config.migrationsDir, async (applied) => {
  // However the new version got here (docker compose pull, Watchtower), leave a way back.
  try {
    const b = await backups.runBeforeUpgrade(version, applied);
    log.info(`Backup before upgrading the database written: ${b.name}`);
  } catch (err) {
    log.fatal(
      `Couldn't back up the database before upgrading it, so ZETA stopped and your library is unchanged. Check that ${config.backupsDir} is writable and the disk has free space, then start ZETA again. Until then, the version you had before still works. (${errorMessage(err)})`,
    );
    process.exit(1);
  }
});
if (fromNewerVersion(database, config.migrationsDir)) {
  log.warn(
    `A newer version of ZETA upgraded this database, and ${version} may not work right with it. Update ZETA, or put back the backup from before that upgrade: https://github.com/erwstout/zeta/blob/main/docs/updating.md#go-back-to-the-version-you-had`,
  );
}
// Before anything that works with dates or starts a schedule.
await applySavedTimeZone(database.db);
const renamed = await normalizeSavedPlatforms(database.db);
if (renamed) log.info(`Standardized platform names on ${renamed} game(s)`);
const imports = await cleanUpImports(database.db);
if (imports.interrupted) log.warn(`${imports.interrupted} import(s) were stopped by the restart; start them again`);
const logRemoved = (n: number) => {
  if (n) log.info(`Removed ${n} import(s) older than ${IMPORT_KEEP_DAYS} days`);
};
logRemoved(imports.removed);

const reset = await resetLoginOnce(database.db, config.resetLogin, join(config.dataDir, ".login-reset"));
const [resetName, turnOff] = config.homeAssistant
  ? ["Reset login", "turn off Reset login in the app's configuration in Home Assistant"]
  : ["ZETA_RESET_LOGIN", "remove ZETA_RESET_LOGIN"];
if (reset === "reset") log.warn(`${resetName}: password removed, login is off. Set a new one in ZETA's Settings, then ${turnOff}.`);
if (reset === "no-password") log.warn(`${resetName}: no password was set. Now ${turnOff}.`);
if (reset === "already-done") log.warn(`${resetName} is still on but already ran once, so it was ignored. Now ${turnOff}.`);

// Nightly, with the backup: remove old imports.
backups.start(3, () => removeOldImports(database.db).then(logRemoved));

const updates = new Updates({ db: database.db, backups, version, watchtower: config.watchtower, homeAssistant: config.homeAssistant });
// Daily check, only when turned on in Settings.
updates.startSchedule();

const steam = new Steam(database.db);

const lookups = new Lookups(database.db);
const sensors = new Sensors({ database, images: new ImageStore(config.imagesDir), lookups, broker: config.mqtt, homeAssistant: config.homeAssistant });
// Connects only when turned on in Settings. Not waited for: ZETA works without its broker.
void sensors.start();

const app = createApp({
  database,
  imagesDir: config.imagesDir,
  webDir: config.webDir,
  backups,
  lookups,
  discoverSchedule: true,
  updates,
  steam,
  sensors,
  trustProxy: config.trustProxy,
  trustedProxies: config.trustedProxies,
  clientIpHeader: config.clientIpHeader,
  allowedHosts: config.allowedHosts,
  lockLogin: config.lockLogin,
  homeAssistant: config.homeAssistant,
  homeAssistantAddress: config.homeAssistantAddress,
});
// Playtime sync and auto-import, only when turned on in Settings. After createApp, which gives it the imports it adds games with.
steam.startSchedule();
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  log.info(`ZETA ${version} listening on http://${info.address}:${info.port} (data: ${config.dataDir}, time zone: ${localTimeZone()})`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  // A second signal must not cut off requests the first is waiting for.
  if (shuttingDown) return;
  shuttingDown = true;
  log.info(`${signal} received, shutting down`);
  backups.stop();
  updates.stop();
  steam.stop();
  // Both need the database.
  const goodbye = sensors.stop().catch((err: unknown) => log.warn(`Home Assistant sensors didn't stop cleanly: ${errorMessage(err)}`));
  server.close(async () => {
    await goodbye;
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
