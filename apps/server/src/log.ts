import { pino } from "pino";

/**
 * Server log (pino, JSON lines). Level from ZETA_LOG_LEVEL: trace, debug,
 * info (default), warn, error, fatal or silent. `pnpm dev` runs at debug
 * through pino-pretty: every API request, every IGDB call and what art a game
 * has. Logs stay on this machine; never log keys, tokens, cookies or query strings.
 */
export function parseLogLevel(value: string | undefined): pino.LevelWithSilent {
  const v = value?.trim().toLowerCase() ?? "";
  return v === "silent" || v in pino.levels.values ? (v as pino.LevelWithSilent) : "info";
}

// No pid/hostname on every line: the container already knows.
export const log = pino({ level: parseLogLevel(process.env.ZETA_LOG_LEVEL), base: null, timestamp: pino.stdTimeFunctions.isoTime });
