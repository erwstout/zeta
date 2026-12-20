import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { and, count, eq, gt, lte } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthStatus } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import type { Conn } from "./library.ts";
import { clientAddress, requestOrigin, throttleKey } from "./network.ts";
import { authSessions, libraryEntries } from "./db/schema.ts";
import { deleteSetting, getSetting, setSetting } from "./settings.ts";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

/** scrypt cost. N = 2^15 uses 32 MB per hash: fine on a Raspberry Pi, slow to brute force. */
const N = 2 ** 15;
const R = 8;
const P = 1;
const KEY_LEN = 64;
const MAXMEM = 64 * 1024 * 1024;

export const SESSION_COOKIE = "zeta_session";
const SESSION_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

/** Hashes a password as `scrypt$N$r$p$salt$hash` (base64), so the cost can change later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: MAXMEM,
  });
  return timingSafeEqual(actual, expected);
}

const tokenId = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Wrong-password throttle: 5 tries per 15 minutes from one address, and 100
 * across all addresses (so rotating addresses doesn't get around it). Kept in
 * memory: a restart clears it, which is fine for a home server.
 */
export class LoginThrottle {
  private readonly fails = new Map<string, { count: number; resetAt: number }>();
  private global = { count: 0, resetAt: 0 };
  private readonly max: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly globalMax: number;

  constructor(max = 5, windowMs = 15 * 60 * 1000, now = () => Date.now(), globalMax = 100) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.globalMax = globalMax;
  }

  /** Seconds to wait before trying again, or 0. */
  retryAfter(key: string): number {
    const g = this.global.resetAt - this.now();
    if (g > 0 && this.global.count >= this.globalMax) return Math.ceil(g / 1000);
    const f = this.fails.get(key);
    if (!f) return 0;
    const left = f.resetAt - this.now();
    if (left <= 0) {
      this.fails.delete(key);
      return 0;
    }
    return f.count >= this.max ? Math.ceil(left / 1000) : 0;
  }

  fail(key: string) {
    if (this.global.resetAt <= this.now()) this.global = { count: 1, resetAt: this.now() + this.windowMs };
    else this.global.count++;
    const f = this.fails.get(key);
    if (!f || f.resetAt <= this.now()) this.fails.set(key, { count: 1, resetAt: this.now() + this.windowMs });
    else f.count++;
    // Keep the map small if many addresses fail.
    if (this.fails.size > 1000) this.fails.delete(this.fails.keys().next().value!);
  }

  /** A right password: this address starts over (the global count keeps counting down on its own). */
  clear(key: string) {
    this.fails.delete(key);
    this.global.count = Math.max(0, this.global.count - 1);
  }
}

/** A refused password: 401 when logging in, 403 when confirming a change while logged in. */
export class AuthError extends Error {
  readonly status: 401 | 403;

  constructor(message: string, status: 401 | 403) {
    super(message);
    this.status = status;
  }
}

/**
 * The strength checker's word lists cost ~40 MB of heap, for a path used about
 * once a year: load them on the first password change, not at startup.
 */
let passwordModule: Promise<typeof import("@zeta/shared/password")> | undefined;
const loadPasswordModule = () => (passwordModule ??= import("@zeta/shared/password"));

/** A new password that's too easy to guess (400). */
export class WeakPasswordError extends Error {}

export class TooManyAttemptsError extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number) {
    super(`Too many wrong passwords. Try again in ${Math.ceil(retryAfter / 60)} min.`);
    this.retryAfter = retryAfter;
  }
}

/** Login: one password, sessions in an httpOnly cookie. Off when no password is set. */
export class Auth {
  private readonly db: Db;
  readonly throttle: LoginThrottle;
  /** Key the throttle on X-Forwarded-For (ZETA_TRUST_PROXY). */
  private readonly trustProxy: boolean;

  constructor(db: Db, throttle = new LoginThrottle(), trustProxy = false) {
    this.db = db;
    this.throttle = throttle;
    this.trustProxy = trustProxy;
  }

  async enabled(): Promise<boolean> {
    return !!(await getSetting(this.db, "login"));
  }

  /**
   * Setup is done once it was finished or skipped. Libraries from before
   * onboarding existed count as done, so upgrades never land in setup.
   */
  async onboarded(): Promise<boolean> {
    if (await getSetting(this.db, "onboarded")) return true;
    const row = await this.db.select({ n: count() }).from(libraryEntries).get();
    return (row?.n ?? 0) > 0;
  }

  async finishOnboarding(): Promise<void> {
    await setSetting(this.db, "onboarded", { at: new Date().toISOString() });
  }

  /** The session id behind this request's cookie, if it is valid. */
  async sessionId(c: Context): Promise<string | null> {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token || token.length > 200) return null;
    const id = tokenId(token);
    const row = await this.db
      .select({ expiresAt: authSessions.expiresAt })
      .from(authSessions)
      .where(and(eq(authSessions.id, id), gt(authSessions.expiresAt, new Date().toISOString())))
      .get();
    if (!row) return null;
    // Sliding expiry: renew sessions that are past half their life.
    if (Date.parse(row.expiresAt) - Date.now() < (SESSION_DAYS / 2) * DAY) {
      const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY).toISOString();
      await this.db.update(authSessions).set({ expiresAt }).where(eq(authSessions.id, id));
      setCookie(c, SESSION_COOKIE, token, cookieOptions(c, this.trustProxy));
    }
    return id;
  }

  async status(c: Context): Promise<AuthStatus> {
    const [enabled, onboarded] = await Promise.all([this.enabled(), this.onboarded()]);
    return { enabled, authenticated: !enabled || !!(await this.sessionId(c)), onboarded };
  }

  /** Checks the password (throttled per address) and starts a session. */
  async login(c: Context, password: string): Promise<void> {
    const login = await getSetting(this.db, "login");
    if (!login) return;
    await this.checkPassword(c, password, login.hash, 401);
    const token = await this.db.transaction((tx) => newSession(tx));
    setCookie(c, SESSION_COOKIE, token, cookieOptions(c, this.trustProxy));
  }

  async logout(c: Context): Promise<void> {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await this.db.delete(authSessions).where(eq(authSessions.id, tokenId(token)));
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
  }

  /**
   * Turns login on, or changes the password. When login is on, the current
   * password is needed and every other session is signed out. Weak passwords
   * are refused first, so a retry doesn't use up a wrong-password try.
   */
  async setPassword(c: Context, password: string, currentPassword?: string): Promise<void> {
    const weak = (await loadPasswordModule()).passwordProblem(password);
    if (weak) throw new WeakPasswordError(weak);
    const login = await getSetting(this.db, "login");
    if (login) await this.checkPassword(c, currentPassword ?? "", login.hash);
    const hash = await hashPassword(password);
    // One transaction: old sessions never outlive a password change.
    const token = await this.db.transaction(async (tx) => {
      await setSetting(tx, "login", { hash });
      await tx.delete(authSessions);
      return newSession(tx);
    });
    setCookie(c, SESSION_COOKIE, token, cookieOptions(c, this.trustProxy));
  }

  /** Turns login off (trusted home network only). Needs the password. */
  async disable(c: Context, password: string): Promise<void> {
    const login = await getSetting(this.db, "login");
    if (!login) return;
    await this.checkPassword(c, password, login.hash);
    await this.db.transaction(async (tx) => {
      await deleteSetting(tx, "login");
      await tx.delete(authSessions);
    });
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
  }

  /** Middleware: when login is on, API calls need a session. Health and login itself stay open. */
  guard(): MiddlewareHandler {
    return async (c, next) => {
      const path = c.req.path;
      const open = path === "/api/health" || path === "/api/auth" || path === "/api/auth/login" || path === "/api/auth/logout";
      if (open || !(await this.enabled()) || (await this.sessionId(c))) return next();
      return c.json({ error: "Log in first" }, 401);
    };
  }

  private async checkPassword(c: Context, password: string, hash: string, status: 401 | 403 = 403): Promise<void> {
    const key = throttleKey(clientAddress(c, this.trustProxy));
    const wait = this.throttle.retryAfter(key);
    if (wait) throw new TooManyAttemptsError(wait);
    // Count the try before hashing, so guesses sent in parallel (while
    // earlier ones are still hashing) hit the limit too.
    this.throttle.fail(key);
    if (!(await verifyPassword(password, hash))) throw new AuthError("Wrong password", status);
    this.throttle.clear(key);
  }
}

/** Clears out a forgotten password (ZETA_RESET_LOGIN=1 at startup): login goes off, sessions end. */
export async function resetLogin(db: Db): Promise<boolean> {
  const had = !!(await getSetting(db, "login"));
  await db.transaction(async (tx) => {
    await deleteSetting(tx, "login");
    await tx.delete(authSessions);
  });
  return had;
}

/**
 * ZETA_RESET_LOGIN, once: resets and leaves a marker file, so a variable
 * left set can't turn login off again on every restart. Removing the
 * variable removes the marker, ready for next time.
 */
export async function resetLoginOnce(db: Db, enabled: boolean, markerFile: string): Promise<"reset" | "no-password" | "already-done" | "off"> {
  if (!enabled) {
    rmSync(markerFile, { force: true });
    return "off";
  }
  if (existsSync(markerFile)) return "already-done";
  const had = await resetLogin(db);
  writeFileSync(markerFile, `${new Date().toISOString()}\n`);
  return had ? "reset" : "no-password";
}

/** Stores a new session and returns its token (for the cookie). Tidies expired ones. */
async function newSession(db: Conn): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.delete(authSessions).where(lte(authSessions.expiresAt, new Date().toISOString()));
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY).toISOString();
  await db.insert(authSessions).values({ id: tokenId(token), expiresAt });
  return token;
}

function cookieOptions(c: Context, trustProxy: boolean) {
  // Secure only over HTTPS (directly, or behind a trusted proxy): most home servers are plain HTTP.
  const https = requestOrigin(c, trustProxy)?.startsWith("https:") ?? false;
  return { httpOnly: true, sameSite: "Lax", path: "/", secure: https, maxAge: SESSION_DAYS * 24 * 60 * 60 } as const;
}
