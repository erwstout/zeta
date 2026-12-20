import { isIP } from "node:net";
import type { HttpBindings } from "@hono/node-server";
import type { Context, MiddlewareHandler } from "hono";

/** How ZETA reads who is calling and which host they asked for. */
export interface NetworkOptions {
  /**
   * Behind a reverse proxy (ZETA_TRUST_PROXY=1): trust its X-Forwarded-For and
   * X-Forwarded-Host. Off by default, because anyone can send those headers.
   */
  trustProxy?: boolean;
  /** Extra host names allowed with login off (ZETA_ALLOWED_HOSTS), e.g. a domain behind a proxy. "*" allows any. */
  allowedHosts?: string[];
}

/** The caller's address: the proxy's last X-Forwarded-For hop when trusted, else the socket. */
/** The Node server's bindings. Absent under app.request (tests), hence Partial. */
type NodeEnv = { Bindings: Partial<HttpBindings> };

export function clientAddress(c: Context<NodeEnv>, trustProxy = false): string {
  if (trustProxy) {
    // Assumes one proxy: with two (e.g. Cloudflare → Caddy) this is the outer proxy's address.
    const hop = lastValue(c, "x-forwarded-for");
    if (hop) return hop;
  }
  return c.env?.incoming?.socket.remoteAddress ?? "local";
}

/**
 * The throttle key for an address. IPv6 is keyed by its /64, since one
 * home or VPS gets a whole /64 and could otherwise rotate through it.
 */
export function throttleKey(address: string): string {
  const a = address.replace(/^::ffff:(?=\d+\.)/, "");
  if (isIP(a) !== 6) return a;
  const [head = "", tail = ""] = a.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = a.includes("::") ? [...left, ...Array(8 - left.length - right.length).fill("0"), ...right] : left;
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * A forwarded header's value as the nearest proxy set it: the last one.
 * Proxies that append (or pass through) keep the client's own value in front.
 */
const lastValue = (c: Context, name: string) => c.req.header(name)?.split(",").at(-1)?.trim() || undefined;

/** The host name the browser asked for, without the port. */
export function requestHost(c: Context, trustProxy = false): string {
  const forwarded = trustProxy ? lastValue(c, "x-forwarded-host") : undefined;
  const host = forwarded || c.req.header("host") || new URL(c.req.url).host;
  return host.toLowerCase().replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
}

/** This server's origin as the browser sees it (scheme, host and port). */
export function requestOrigin(c: Context, trustProxy = false): string | null {
  const url = new URL(c.req.url);
  const proto = (trustProxy && lastValue(c, "x-forwarded-proto")) || url.protocol.replace(":", "");
  const host = (trustProxy && lastValue(c, "x-forwarded-host")) || c.req.header("host") || url.host;
  const candidate = `${proto}://${host}`;
  // new URL() drops default ports, the same way a browser's Origin does.
  return URL.canParse(candidate) ? new URL(candidate).origin : null;
}

/** Names a DNS-rebinding page can't use: local names, IP addresses, and anything listed. */
export function isLocalHost(host: string, allowed: string[] = []): boolean {
  if (allowed.includes("*") || allowed.includes(host)) return true;
  if (isIP(host)) return true;
  // Single-label names ("nas") and local-only suffixes can't be bought on the internet.
  if (!host.includes(".")) return true;
  return /\.(localhost|local|lan|home\.arpa|internal|home)$/.test(host);
}

/**
 * With login off, refuse API calls addressed to a public host name. A web page
 * can point its own domain at your server (DNS rebinding) and would then get
 * same-origin access; with login on, the session cookie stays with the real host.
 */
export function localHostsOnly(loginEnabled: () => Promise<boolean>, { trustProxy, allowedHosts }: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    const host = requestHost(c, trustProxy);
    if (isLocalHost(host, allowedHosts) || (await loginEnabled())) return next();
    return c.json(
      { error: `ZETA doesn't answer to “${host}” while login is off. Add it to ZETA_ALLOWED_HOSTS, or turn login on.` },
      421,
    );
  };
}

/**
 * Refuses writes that a browser sent from another site (CSRF), even with
 * login off. Browsers label every request with Sec-Fetch-Site (or at least
 * Origin on writes); scripts and tools send neither and are let through.
 */
export function sameOriginWrites({ trustProxy }: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
    const site = c.req.header("sec-fetch-site");
    const origin = c.req.header("origin");
    let ok = true;
    if (site) ok = site === "same-origin" || site === "none";
    else if (origin) ok = URL.canParse(origin) && new URL(origin).origin === requestOrigin(c, trustProxy);
    return ok ? next() : c.json({ error: "Cross-site request refused" }, 403);
  };
}
