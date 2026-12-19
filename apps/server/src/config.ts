import { resolve } from "node:path";

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  imagesDir: string;
  backupsDir: string;
  /** Built web app to serve. Missing folder = API only. */
  webDir: string;
  migrationsDir: string;
  /** ZETA_TRUST_PROXY=1: behind a reverse proxy, trust X-Forwarded-For/-Host. */
  trustProxy: boolean;
  /** ZETA_ALLOWED_HOSTS: extra host names allowed while login is off (comma separated). */
  allowedHosts: string[];
  /** ZETA_RESET_LOGIN=1: forget the password at startup. */
  resetLogin: boolean;
}

const flag = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

/** Reads config from env vars. Paths default to the Docker layout. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, baseDir = import.meta.dirname): Config {
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a port number, got "${env.PORT}"`);
  }
  const dataDir = resolve(env.ZETA_DATA_DIR ?? "/data");
  return {
    port,
    host: env.HOST ?? "0.0.0.0",
    dataDir,
    dbFile: resolve(dataDir, "zeta.db"),
    imagesDir: resolve(dataDir, "images"),
    backupsDir: resolve(dataDir, "backups"),
    webDir: resolve(env.ZETA_WEB_DIR ?? resolve(baseDir, "../../web/dist")),
    migrationsDir: resolve(env.ZETA_MIGRATIONS_DIR ?? resolve(baseDir, "../drizzle")),
    trustProxy: flag(env.ZETA_TRUST_PROXY),
    allowedHosts: (env.ZETA_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase().replace(/:\d+$/, ""))
      .filter(Boolean),
    resetLogin: flag(env.ZETA_RESET_LOGIN),
  };
}
