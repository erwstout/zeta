import { pino } from "pino";
import { withoutQueryValues } from "./errors.ts";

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

export const logOptions = {
  level: parseLogLevel(process.env.ZETA_LOG_LEVEL),
  // No pid/hostname on every line: the container already knows.
  base: null,
  timestamp: pino.stdTimeFunctions.isoTime,
  // A failed query's error lists its values, which can be keys, the password hash or notes.
  serializers: { err: (err: unknown) => pino.stdSerializers.err(withoutQueryValues(err) as Error) },
} satisfies pino.LoggerOptions;

export const log = pino(logOptions);
