/**
 * Server log. Level from ZETA_LOG_LEVEL: debug, info (default), warn or error.
 * `pnpm dev` runs at debug: every API request, every IGDB call and what art
 * a game has. Logs stay on this machine; never log keys, tokens or query strings.
 */
const LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LEVELS)[number];

export function parseLogLevel(value: string | undefined): LogLevel {
  const v = value?.trim().toLowerCase();
  return (LEVELS as readonly string[]).includes(v ?? "") ? (v as LogLevel) : "info";
}

let min = LEVELS.indexOf(parseLogLevel(process.env.ZETA_LOG_LEVEL));

export function setLogLevel(level: LogLevel) {
  min = LEVELS.indexOf(level);
}

const on = (level: LogLevel) => LEVELS.indexOf(level) >= min;

export const log = {
  get debugOn() {
    return on("debug");
  },
  debug: (...args: unknown[]) => on("debug") && console.debug(...args),
  info: (...args: unknown[]) => on("info") && console.log(...args),
  warn: (...args: unknown[]) => on("warn") && console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
};

/** "12 KB" style size for log lines. */
export const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`;
