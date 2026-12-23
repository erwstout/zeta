import { DrizzleQueryError } from "drizzle-orm";
import { type ApiErrorBody, errorMessage as messageOf } from "@zeta/shared";

/** HTTP statuses a known error can answer with. */
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 429 | 500 | 502;

/**
 * An error the person should see: a broken rule, a missing game, a refused
 * password. `handleError` answers with its status and body; any other error is
 * a bug or an outage, and answers a plain 500.
 */
export class AppError extends Error {
  readonly status: ErrorStatus;
  /** Extra response headers. */
  readonly headers: Record<string, string>;

  constructor(message: string, status: ErrorStatus, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }

  /** The JSON answer. */
  body(): ApiErrorBody {
    return { error: this.message };
  }
}

/**
 * The error to log or show. Drizzle puts the query's values in its message,
 * and those can be a password hash, an API key or my notes: use SQLite's own
 * error underneath ("database or disk is full") instead.
 */
export const withoutQueryValues = (err: unknown): unknown => (err instanceof DrizzleQueryError ? (err.cause ?? new Error("Database query failed")) : err);

/** Why a request to another server failed, in words. Undici only says "fetch failed"; the reason is a code on its cause. */
const networkCodes: Record<string, string> = {
  ENOTFOUND: "its name wasn't found, so check the server's internet connection or DNS",
  EAI_AGAIN: "its name couldn't be looked up, so check the server's internet connection or DNS",
  ECONNREFUSED: "the connection was refused",
  ECONNRESET: "the connection was dropped",
  UND_ERR_SOCKET: "the connection was dropped",
  EHOSTUNREACH: "there is no route to it",
  ENETUNREACH: "the network can't be reached",
};

/**
 * A failed request's message, safe to log, store or show. Uses the cause's
 * code, never its text or the URL: Steam's URL holds the API key.
 */
export function networkErrorMessage(err: unknown): string {
  if (err instanceof Error && err.name === "TimeoutError") return "it took too long to answer";
  const cause = err instanceof Error ? err.cause : undefined;
  const code = [cause, err].map((e) => (e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined)).find(Boolean);
  return code ? (networkCodes[code] ?? `${errorMessage(err)} (${code})`) : errorMessage(err);
}

/** A caught value's message, safe to log, store or show. Use this one on the server, not `@zeta/shared`'s. */
export const errorMessage = (err: unknown): string => messageOf(withoutQueryValues(err));
