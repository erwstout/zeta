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
}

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
  };
}
