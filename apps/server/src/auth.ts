import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { and, count, desc, eq, gt, lte, ne, or } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AuthStatus, LoggedInDevice } from "@zeta/shared";
import type { Conn, Db } from "./db/client.ts";
import { hasDeviceHints, requestDevice } from "./deviceName.ts";
import { AppError, errorMessage } from "./errors.ts";
import { log } from "./log.ts";
import { clientAddress, ingressPath, type NetworkOptions, ownAddress, requestOrigin, throttleKey } from "./network.ts";
import { authSessions, libraryEntries } from "./db/schema.ts";
import { deleteSetting, getSetting, isOn, setSetting } from "./settings.ts";
import { DAY, MINUTE } from "./time.ts";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

/** scrypt cost. N = 2^15 uses 32 MB per hash: fine on a Raspberry Pi, slow to brute force. */
const N = 2 ** 15;
const R = 8;
const P = 1;
const KEY_LEN = 64;
const MAXMEM = 64 * 1024 * 1024;

const SESSION_COOKIE = "zeta_session";
/**
 * The session's cookie through Home Assistant. Another name, because cookies
 * ignore ports: the one from ZETA's own port comes along on the same host name,
 * and each place has its own login.
 */
const HOME_ASSISTANT_COOKIE = "zeta_ha_session";
/**
 * Set on a device once it logs in: a random id signed with the server's
 * device key. Wrong passwords from it count against that device alone, never
 * the shared limit. Only sent to /api/auth. It grants no access by itself.
 */
export const DEVICE_COOKIE = "zeta_device";
const DEVICE_PATH = "/api/auth";
const DEVICE_DAYS = 400;
/** A session ends after this long without use… */
const SESSION_DAYS = 30;
/** …and this long after its login however much it is used, so a stolen cookie can't be kept alive forever. */
const SESSION_MAX_DAYS = 90;
/** How stale a session's last use may get: saves a write on every request. */
const SEEN_EVERY = 5 * MINUTE;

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

/** Login throttle limits. Defaults suit one owner logging in now and then. */
interface ThrottleOptions {
  /** Wrong passwords per address (or per known device) in `windowMs`. */
  max?: number;
  windowMs?: number;
  /** Wrong passwords from unknown devices, all addresses together, in `globalWindowMs`. */
  globalMax?: number;
  globalWindowMs?: number;
  now?: () => number;
}

/**
 * Wrong-password throttle: 5 tries per 15 minutes from one address, and 30
 * an hour across all addresses (so rotating addresses doesn't get around
 * it: at most 720 guesses a day). A device that has logged in before (see
 * DEVICE_COOKIE) is kept out of the shared count, so an attack can't lock
 * the owner out. Kept in memory: a restart clears it, fine for a home server.
 */
export class LoginThrottle {
  private readonly fails = new Map<string, { count: number; resetAt: number }>();
  private global = { count: 0, resetAt: 0 };
  private readonly max: number;
  private readonly windowMs: number;
  private readonly globalMax: number;
  private readonly globalWindowMs: number;
  private readonly now: () => number;

  constructor({ max = 5, windowMs = 15 * MINUTE, globalMax = 30, globalWindowMs = 60 * MINUTE, now = () => Date.now() }: ThrottleOptions = {}) {
    this.max = max;
    this.windowMs = windowMs;
    this.globalMax = globalMax;
    this.globalWindowMs = globalWindowMs;
    this.now = now;
  }

  /** Seconds to wait before trying again, or 0. A known device skips the shared count. */
  retryAfter(key: string, knownDevice = false): number {
    const g = this.global.resetAt - this.now();
    if (!knownDevice && g > 0 && this.global.count >= this.globalMax) return Math.ceil(g / 1000);
    const f = this.fails.get(key);
    if (!f) return 0;
    const left = f.resetAt - this.now();
    if (left <= 0) {
      this.fails.delete(key);
      return 0;
    }
    return f.count >= this.max ? Math.ceil(left / 1000) : 0;
  }

  fail(key: string, knownDevice = false) {
    if (!knownDevice) {
      if (this.global.resetAt <= this.now()) this.global = { count: 1, resetAt: this.now() + this.globalWindowMs };
      else this.global.count++;
    }
    const f = this.fails.get(key);
    if (!f || f.resetAt <= this.now()) this.fails.set(key, { count: 1, resetAt: this.now() + this.windowMs });
    else f.count++;
    // Keep the map small if many addresses fail.
    if (this.fails.size > 1000) this.fails.delete(this.fails.keys().next().value!);
  }

  /** A right password: this key starts over, and its try leaves the shared count. */
  clear(key: string, knownDevice = false) {
    this.fails.delete(key);
    if (!knownDevice) this.global.count = Math.max(0, this.global.count - 1);
  }
}

/** A refused password: 401 when logging in, 403 when confirming a change while logged in. */
class AuthError extends AppError {
  constructor(message: string, status: 401 | 403) {
    super(message, status);
  }
}

/**
 * The strength checker's word lists cost ~40 MB of heap, for a path used about
 * once a year: load them on the first password change, not at startup.
 */
let passwordModule: Promise<typeof import("@zeta/shared/password")> | undefined;
const loadPasswordModule = () => (passwordModule ??= import("@zeta/shared/password"));

/** A new password that's too easy to guess (400). */
class WeakPasswordError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

/** Too many wrong passwords. `retryAfter` is in seconds. */
class TooManyAttemptsError extends AppError {
  constructor(retryAfter: number) {
    super(`Too many wrong passwords. Try again in ${Math.ceil(retryAfter / 60)} min.`, 429, { "Retry-After": String(retryAfter) });
  }
}

/** Logging a device out also forgets it, so it would share the wrong-password limit with strangers: one visitor could keep the owner out. */
const DEVICES_LOCKED = "This ZETA is shared, so you can't log out other devices.";

/**
 * Login: one password, sessions in an httpOnly cookie. Off when no password is set.
 *
 * Through Home Assistant (ingress) the password is asked too, unless that is
 * turned off in Settings: then Home Assistant's login counts. ZETA shares Home
 * Assistant's address there, so its cookie is kept to ZETA's own path: no other
 * app gets it. Scripts on that address can still call ZETA with it, but they
 * can also act as the Home Assistant user, who may reset ZETA's login.
 * That cookie is the only one set there: some Supervisors pass on one
 * Set-Cookie per answer. So no device cookie, and wrong passwords are counted
 * per Home Assistant user.
 */
export class Auth {
  private readonly db: Db;
  readonly throttle: LoginThrottle;
  /** Its own shared limit: guesses at ZETA's port can't lock people out in Home Assistant, nor the other way around. */
  private readonly homeAssistantThrottle = new LoginThrottle();
  /** Proxy settings: key the throttle on X-Forwarded-For when it comes from a trusted proxy, and know Home Assistant's requests. */
  private readonly network: NetworkOptions;
  /** A set password stays: people who were given it (a shared demo) can't take ZETA over or open it to everyone. */
  private readonly lockLogin: boolean;

  constructor(db: Db, throttle = new LoginThrottle(), network: NetworkOptions = {}, lockLogin = false) {
    this.db = db;
    this.throttle = throttle;
    this.network = network;
    this.lockLogin = lockLogin;
  }

  /** Home Assistant logged this visitor in. */
  private viaHomeAssistant(c: Context): boolean {
    return ingressPath(c, this.network) !== null;
  }

  /** Home Assistant's login is enough for this visitor. */
  private async skipsPassword(c: Context): Promise<boolean> {
    return this.viaHomeAssistant(c) && (await isOn(this.db, "skipPasswordInHomeAssistant"));
  }

  /** The session cookie where this request came in: its name, and the path it is kept to. */
  private sessionCookie(c: Context): { name: string; path: string } {
    const path = ingressPath(c, this.network);
    return path ? { name: HOME_ASSISTANT_COOKIE, path } : { name: SESSION_COOKIE, path: "/" };
  }

  private setSessionCookie(c: Context, token: string, maxAge = (SESSION_DAYS * DAY) / 1000): void {
    const { name, path } = this.sessionCookie(c);
    forgetAnswerCookie(c, name);
    setCookie(c, name, token, { ...cookieOptions(c, this.network), path, maxAge });
  }

  private deleteSessionCookie(c: Context): void {
    const { name, path } = this.sessionCookie(c);
    forgetAnswerCookie(c, name);
    deleteCookie(c, name, { path });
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
    const token = getCookie(c, this.sessionCookie(c).name);
    if (!token || token.length > 200) return null;
    const id = tokenId(token);
    const row = await this.db
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.id, id), liveSession()))
      .get();
    if (!row) return null;
    try {
      await this.keepSession(c, token, row);
    } catch (err) {
      // The session is good: a write that failed (disk full) is no reason to refuse the request.
      log.warn(`Couldn't update a login's last use: ${errorMessage(err)}`);
    }
    return id;
  }

  /** Notes a session's last use, and renews it when it is due. */
  private async keepSession(c: Context, token: string, row: typeof authSessions.$inferSelect): Promise<void> {
    const now = Date.now();
    // Logins from before device ids were kept get theirs from the first request that has the cookie (only /api/auth calls do).
    const foundDevice = row.deviceId ? null : await this.knownDevice(c);
    // Without the model (plain HTTP, or a page from before it was asked for), the name already kept is as good or better.
    const hinted = hasDeviceHints(c);
    const device = hinted ? requestDevice(c) : (row.device ?? requestDevice(c));
    // Saved at once when the model is news, so it shows on the first visit after an update.
    const renamed = hinted && device !== row.device;
    if (foundDevice || renamed || !row.lastSeenAt || now - Date.parse(row.lastSeenAt) >= SEEN_EVERY) {
      await this.db
        .update(authSessions)
        .set({
          lastSeenAt: new Date(now).toISOString(),
          device,
          deviceId: row.deviceId ?? foundDevice,
        })
        .where(eq(authSessions.id, row.id));
    }
    // Sliding expiry: renew sessions that are past half their life, up to the hard limit.
    const expires = sessionExpiry(Date.parse(row.createdAt), now);
    if (Date.parse(row.expiresAt) - now < (SESSION_DAYS / 2) * DAY && expires > Date.parse(row.expiresAt)) {
      await this.db
        .update(authSessions)
        .set({ expiresAt: new Date(expires).toISOString() })
        .where(eq(authSessions.id, row.id));
      this.setSessionCookie(c, token, Math.floor((expires - now) / 1000));
    }
  }

  /** This request's session, or null while login is off or Home Assistant's is enough. Refuses (401) one that ended after the guard let it in. */
  private async currentSession(c: Context): Promise<string | null> {
    if (await this.skipsPassword(c)) return null;
    const id = await this.sessionId(c);
    if (!id && (await this.enabled())) throw new AuthError("Log in first", 401);
    return id;
  }

  /** Every logged-in device, this one first, then the last used. Empty while login is off. While locked, only this one: the others are other people's. */
  async devices(c: Context): Promise<LoggedInDevice[]> {
    const current = await this.currentSession(c);
    const rows = await this.db.select().from(authSessions).where(liveSession()).orderBy(desc(authSessions.lastSeenAt), desc(authSessions.createdAt));
    return rows
      .filter((r) => !this.lockLogin || r.id === current)
      .map((r) => ({ id: r.id, name: r.device, loggedInAt: r.createdAt, lastSeenAt: r.lastSeenAt, current: r.id === current }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  /** Logs out one other device and forgets it: its next login counts as a new device's. */
  async logoutDevice(c: Context, id: string): Promise<void> {
    const current = await this.currentSession(c);
    if (id === current) throw new AppError("That's this device. Use Log out instead.", 400);
    if (await this.enabled()) this.requireUnlocked(DEVICES_LOCKED);
    const cookie = await this.db.transaction(async (tx) => {
      if (current) await requireLiveSession(tx, current);
      const [gone] = await tx.delete(authSessions).where(eq(authSessions.id, id)).returning({ deviceId: authSessions.deviceId });
      if (!gone) throw new AppError("That device is already logged out", 404);
      // Logged in before device ids were kept, and not seen by /api/auth since: there's no id to forget,
      // so every device cookie but this one's stops counting.
      if (!gone.deviceId) return this.forgetOtherDevices(tx, c, current);
      const stored = await getSetting(tx, "deviceKey");
      if (stored) await setSetting(tx, "deviceKey", { ...stored, forgotten: [...(stored.forgotten ?? []), gone.deviceId] });
      return null;
    });
    if (cookie) this.setDeviceCookie(c, cookie);
  }

  /** Logs out and forgets every device but this one (every device, without a session of its own). */
  async logoutOtherDevices(c: Context): Promise<void> {
    const current = await this.currentSession(c);
    // Login is off: there are no sessions.
    if (!(await this.enabled())) return;
    this.requireUnlocked(DEVICES_LOCKED);
    const cookie = await this.db.transaction(async (tx) => {
      if (current) await requireLiveSession(tx, current);
      await tx.delete(authSessions).where(current ? ne(authSessions.id, current) : undefined);
      return this.forgetOtherDevices(tx, c, current);
    });
    if (cookie) this.setDeviceCookie(c, cookie);
  }

  /** Makes a new device key, as a password change does: old device cookies stop counting. Returns this device's new cookie, if it was known. */
  private async forgetOtherDevices(tx: Conn, c: Context, current: string | null): Promise<string | null> {
    const known = current && (await this.knownDevice(c, tx));
    await deleteSetting(tx, "deviceKey");
    if (!current) return null;
    // Only a device that was already known stays so: a session alone (no password given here) doesn't earn it.
    // Through Home Assistant it gets a new id, without a cookie: one without any would count as from before ids were kept.
    const trusted = known || this.viaHomeAssistant(c) ? await this.trustDevice(tx, known) : null;
    await tx
      .update(authSessions)
      .set({ deviceId: trusted?.id ?? null })
      .where(eq(authSessions.id, current));
    return trusted?.cookie ?? null;
  }

  async status(c: Context): Promise<AuthStatus> {
    const [enabled, onboarded] = await Promise.all([this.enabled(), this.onboarded()]);
    const authenticated = !enabled || (await this.skipsPassword(c)) || !!(await this.sessionId(c));
    return { enabled, authenticated, onboarded, ...(await this.extraStatus(c, enabled)) };
  }

  /** The status right after a login or a new password: that request doesn't carry the new cookie yet. */
  async statusLoggedIn(c: Context): Promise<AuthStatus> {
    const [enabled, onboarded] = await Promise.all([this.enabled(), this.onboarded()]);
    return { enabled, authenticated: true, onboarded, ...(await this.extraStatus(c, enabled)) };
  }

  /** What only some setups have. */
  private async extraStatus(c: Context, enabled: boolean): Promise<Pick<AuthStatus, "locked" | "homeAssistant" | "skipPassword" | "ownAddress">> {
    const address = ownAddress(c, this.network);
    return {
      ...(this.lockLogin && enabled && { locked: true }),
      ...(this.viaHomeAssistant(c) && { homeAssistant: true }),
      ...(enabled && (await this.skipsPassword(c)) && { skipPassword: true }),
      ...(address && { ownAddress: address }),
    };
  }

  /** Refuses what would let one visitor of a shared ZETA take it from the others. Only while login is on: the first password can be set. */
  private requireUnlocked(message = "The password is locked on this server, so it can't be changed or turned off here."): void {
    if (this.lockLogin) throw new AuthError(message, 403);
  }

  /** Checks the password (throttled per address) and starts a session. */
  async login(c: Context, password: string): Promise<void> {
    const login = await getSetting(this.db, "login");
    if (!login) return;
    await this.checkPassword(c, password, login.hash, 401);
    const started = await this.db.transaction(async (tx) => {
      await requireSameLogin(tx, login.hash, 401);
      return this.startSession(tx, c);
    });
    this.setLoginCookies(c, started);
  }

  async logout(c: Context): Promise<void> {
    const token = getCookie(c, this.sessionCookie(c).name);
    if (token) await this.db.delete(authSessions).where(eq(authSessions.id, tokenId(token)));
    this.deleteSessionCookie(c);
  }

  /**
   * Whether Home Assistant's login is enough there, without ZETA's password.
   * Off until someone who is logged in to ZETA turns it on.
   */
  async setSkipPassword(c: Context, skip: boolean): Promise<void> {
    const current = await this.currentSession(c);
    await this.db.transaction(async (tx) => {
      if (current) await requireLiveSession(tx, current);
      // Login went on, or stopped being skipped, since the request was let in.
      else if (skip && (await getSetting(tx, "login")) && !(await isOn(tx, "skipPasswordInHomeAssistant"))) throw new AuthError("Log in first", 401);
      // Kept for a later password, it would be skipped there without anyone asking for that.
      if (!(await getSetting(tx, "login"))) throw new AppError("Set a password first", 400);
      if (skip) this.requireUnlocked();
      await setSetting(tx, "skipPasswordInHomeAssistant", { enabled: skip });
    });
  }

  /**
   * Turns login on, or changes the password. When login is on, the current
   * password is needed, every other session is signed out, and every other
   * device is forgotten (a leaked password may have made someone's device known).
   * Weak passwords are refused first, so a retry doesn't use up a wrong-password try.
   */
  async setPassword(c: Context, password: string, currentPassword?: string): Promise<void> {
    const login = await getSetting(this.db, "login");
    if (login) this.requireUnlocked();
    const weak = (await loadPasswordModule()).passwordProblem(password);
    if (weak) throw new WeakPasswordError(weak);
    if (login) await this.checkPassword(c, currentPassword ?? "", login.hash);
    const hash = await hashPassword(password);
    // One transaction: old sessions never outlive a password change.
    const started = await this.db.transaction(async (tx) => {
      await requireSameLogin(tx, login?.hash ?? null, 403);
      await setSetting(tx, "login", { hash });
      // A new device key: old device cookies stop counting. This device gets a fresh one below.
      await deleteSetting(tx, "deviceKey");
      await tx.delete(authSessions);
      return this.startSession(tx, c);
    });
    this.setLoginCookies(c, started);
  }

  /** Turns login off (trusted home network only). Needs the password. */
  async disable(c: Context, password: string): Promise<void> {
    const login = await getSetting(this.db, "login");
    if (!login) return;
    this.requireUnlocked();
    await this.checkPassword(c, password, login.hash);
    await this.db.transaction(async (tx) => {
      await requireSameLogin(tx, login.hash, 403);
      await removeLogin(tx);
    });
    this.deleteSessionCookie(c);
    if (!this.viaHomeAssistant(c)) deleteCookie(c, DEVICE_COOKIE, { path: DEVICE_PATH });
  }

  /** Middleware: when login is on, API calls need a session, or Home Assistant's login where that is enough. Reading health and login itself stay open. */
  guard(): MiddlewareHandler {
    return async (c, next) => {
      const path = c.req.path;
      // Health for reads only: a write has a body, and a stranger's must not be read (see the limits in app.ts).
      const readsHealth = path === "/api/health" && ["GET", "HEAD"].includes(c.req.method);
      const open = readsHealth || path === "/api/auth" || path === "/api/auth/login" || path === "/api/auth/logout";
      if (open || !(await this.enabled()) || (await this.skipsPassword(c)) || (await this.sessionId(c))) return next();
      return c.json({ error: "Log in first" }, 401);
    };
  }

  private async checkPassword(c: Context, password: string, hash: string, status: 401 | 403 = 403): Promise<void> {
    // A known device has its own count; anything else is counted by address.
    const device = await this.knownDevice(c);
    const known = device !== null;
    const throttle = this.viaHomeAssistant(c) ? this.homeAssistantThrottle : this.throttle;
    const key = known ? `device:${device}` : this.visitorKey(c);
    const wait = throttle.retryAfter(key, known);
    if (wait) throw new TooManyAttemptsError(wait);
    // Count the try before hashing, so guesses sent in parallel (while
    // earlier ones are still hashing) hit the limit too.
    throttle.fail(key, known);
    if (!(await verifyPassword(password, hash))) throw new AuthError("Wrong password", status);
    throttle.clear(key, known);
  }

  /**
   * Who a wrong password counts against. Everyone in Home Assistant comes from
   * the Supervisor's address, so there it is the user. The Supervisor sets that
   * header itself, and drops one that the browser sent.
   */
  private visitorKey(c: Context): string {
    if (!this.viaHomeAssistant(c)) return throttleKey(clientAddress(c, this.network));
    return `user:${c.req.header("x-remote-user-id")?.slice(0, 64) ?? ""}`;
  }

  /** The id in this request's device cookie, if its signature checks out. Null through Home Assistant, where there is none. */
  private async knownDevice(c: Context, db: Conn = this.db): Promise<string | null> {
    if (this.viaHomeAssistant(c)) return null;
    const [id, sig] = getCookie(c, DEVICE_COOKIE)?.split(".") ?? [];
    if (!id || !sig || id.length > 64) return null;
    const stored = await getSetting(db, "deviceKey");
    if (!stored || stored.forgotten?.includes(id)) return null;
    const expected = Buffer.from(signDevice(stored.key, id));
    const actual = Buffer.from(sig);
    return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
  }

  /**
   * After a right password: a new session, and this device marked as known
   * (it keeps its id if it already was). Both in the transaction that checked
   * the password is still the current one: signing the device later could use
   * the new key of a password change, and trust a device that knew only the old one.
   */
  private async startSession(tx: Conn, c: Context): Promise<LoginCookies> {
    const device = await this.trustDevice(tx, await this.knownDevice(c, tx));
    return { session: await newSession(tx, device.id, requestDevice(c)), device: device.cookie };
  }

  /** Signs a device's id (a new one unless it is known) for its cookie, making the server's device key if there is none. */
  private async trustDevice(tx: Conn, knownId: string | null): Promise<{ id: string; cookie: string }> {
    const id = knownId ?? randomBytes(16).toString("base64url");
    let key = (await getSetting(tx, "deviceKey"))?.key;
    if (!key) {
      key = randomBytes(32).toString("base64url");
      await setSetting(tx, "deviceKey", { key });
    }
    return { id, cookie: `${id}.${signDevice(key, id)}` };
  }

  private setLoginCookies(c: Context, { session, device }: LoginCookies): void {
    this.setSessionCookie(c, session);
    this.setDeviceCookie(c, device);
  }

  private setDeviceCookie(c: Context, device: string): void {
    if (this.viaHomeAssistant(c)) return;
    setCookie(c, DEVICE_COOKIE, device, { ...cookieOptions(c, this.network), path: DEVICE_PATH, maxAge: (DEVICE_DAYS * DAY) / 1000 });
  }
}

/** Cookie values for a device that just logged in. */
interface LoginCookies {
  session: string;
  device: string;
}

/** Takes the password off: every session ends, and every device is forgotten. */
async function removeLogin(tx: Conn): Promise<void> {
  await deleteSetting(tx, "login");
  await deleteSetting(tx, "deviceKey");
  await deleteSetting(tx, "skipPasswordInHomeAssistant");
  await tx.delete(authSessions);
}

/** Clears out a forgotten password (ZETA_RESET_LOGIN=1 at startup): login goes off, sessions end. */
export async function resetLogin(db: Db): Promise<boolean> {
  const had = !!(await getSetting(db, "login"));
  await db.transaction(removeLogin);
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

/**
 * Checking a password takes a moment, and another request may change it
 * meanwhile. Called inside the transaction that acts on the check: without
 * this, a login with the old password could finish just after the change and
 * keep its session.
 */
async function requireSameLogin(tx: Conn, checkedHash: string | null, status: 401 | 403): Promise<void> {
  const now = await getSetting(tx, "login");
  if ((now?.hash ?? null) !== checkedHash) throw new AuthError("The password was just changed. Try again.", status);
}

/** The oldest login that still counts. */
const oldestLogin = () => new Date(Date.now() - SESSION_MAX_DAYS * DAY).toISOString();

/** Sessions that haven't expired. */
const liveSession = () => and(gt(authSessions.expiresAt, new Date().toISOString()), gt(authSessions.createdAt, oldestLogin()));

/**
 * Refuses (401) when the session making a change ended since the request was
 * let in. Called inside the transaction that makes the change, so a device
 * being logged out can't log out the others on its way.
 */
async function requireLiveSession(tx: Conn, id: string): Promise<void> {
  const row = await tx
    .select({ id: authSessions.id })
    .from(authSessions)
    .where(and(eq(authSessions.id, id), liveSession()))
    .get();
  if (!row) throw new AuthError("Log in first", 401);
}

/** When a session used at `now` ends: SESSION_DAYS later, but no more than SESSION_MAX_DAYS after its login. */
const sessionExpiry = (loggedInAt: number, now: number) => Math.min(now + SESSION_DAYS * DAY, loggedInAt + SESSION_MAX_DAYS * DAY);

/**
 * Stores a new session and returns its token (for the cookie). Tidies expired
 * ones, and this device's last one: a browser that logs in again has lost it.
 */
async function newSession(db: Conn, deviceId: string, device: string | null): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const at = new Date(now).toISOString();
  await db.delete(authSessions).where(or(lte(authSessions.expiresAt, at), lte(authSessions.createdAt, oldestLogin()), eq(authSessions.deviceId, deviceId)));
  const expiresAt = new Date(sessionExpiry(now, now)).toISOString();
  await db.insert(authSessions).values({ id: tokenId(token), createdAt: at, expiresAt, deviceId, device, lastSeenAt: at });
  return token;
}

const signDevice = (key: string, id: string) => createHmac("sha256", key).update(id).digest("base64url");

/** Takes a cookie this answer already sets off it (a session renewed on the way in), so the answer never has two of that name. */
function forgetAnswerCookie(c: Context, name: string): void {
  const others = c.res.headers.getSetCookie().filter((cookie) => !cookie.startsWith(`${name}=`));
  c.header("Set-Cookie", undefined);
  for (const cookie of others) c.header("Set-Cookie", cookie, { append: true });
}

function cookieOptions(c: Context, network: NetworkOptions) {
  // Secure only over HTTPS (directly, or behind a trusted proxy): most home servers are plain HTTP.
  const https = requestOrigin(c, network)?.startsWith("https:") ?? false;
  return { httpOnly: true, sameSite: "Lax", secure: https } as const;
}
