import { BlockList, isIP } from "node:net";
import type { HttpBindings } from "@hono/node-server";
import type { Context, MiddlewareHandler } from "hono";

/** How ZETA reads who is calling and which host they asked for. */
export interface NetworkOptions {
  /**
   * Behind a reverse proxy (ZETA_TRUST_PROXY=1): trust its X-Forwarded-For and
   * X-Forwarded-Host. Off by default, because anyone can send those headers.
   */
  trustProxy?: boolean;
  /**
   * Addresses (IPs or CIDR ranges) the proxy calls from (ZETA_TRUSTED_PROXIES).
   * Forwarded headers from any other address are ignored. Default: loopback only.
   */
  trustedProxies?: string[];
  /** Extra host names allowed with login off (ZETA_ALLOWED_HOSTS), e.g. a domain behind a proxy. "*" allows any. */
  allowedHosts?: string[];
  /** Running as a Home Assistant app: messages name its options, not env vars. */
  homeAssistant?: boolean;
}

/** The Node server's bindings. Absent under app.request (tests), hence Partial. */
export type NodeEnv = { Bindings: Partial<HttpBindings> };

/**
 * Trusted when ZETA_TRUSTED_PROXIES is empty: loopback only (a proxy on the
 * same machine). Not the private ranges: every LAN device, and with rootless
 * Docker every caller, has one of those, and could fake forwarded headers.
 */
export const DEFAULT_TRUSTED_PROXIES = ["127.0.0.0/8", "::1/128"];

/** Drops the IPv4-mapped prefix (::ffff:10.0.0.1 → 10.0.0.1). */
const plainAddress = (address: string) => address.replace(/^::ffff:(?=\d+\.)/i, "");

/** Parses IPs and CIDR ranges into a BlockList. Throws on a bad entry. */
export function parseProxyList(entries: string[]): BlockList {
  const list = new BlockList();
  for (const entry of entries) {
    const [ip = "", bits, ...extra] = entry.split("/");
    const type = isIP(ip);
    if (extra.length) throw new Error(`Bad range: "${entry}"`);
    if (!type) throw new Error(`Not an IP address or range: "${entry}"`);
    const family = type === 4 ? "ipv4" : "ipv6";
    if (bits === undefined) {
      list.addAddress(ip, family);
      continue;
    }
    const prefix = /^\d{1,3}$/.test(bits) ? Number(bits) : Number.NaN;
    if (!(prefix >= 0 && prefix <= (type === 4 ? 32 : 128))) throw new Error(`Bad range: "${entry}"`);
    list.addSubnet(ip, prefix, family);
  }
  return list;
}

const proxyLists = new Map<string, BlockList>();

/**
 * Forwarded headers count only behind a trusted proxy, and only when this
 * request came from one of its addresses: anyone reaching the port directly
 * could send them too. In-process calls (tests) have no Node request and
 * count; a real socket with no address (already closed) doesn't.
 */
export function fromTrustedProxy(c: Context<NodeEnv>, { trustProxy, trustedProxies }: NetworkOptions = {}): boolean {
  if (!trustProxy) return false;
  if (!c.env?.incoming) return true;
  const peer = c.env.incoming.socket.remoteAddress;
  if (!peer) return false;
  const entries = trustedProxies?.length ? trustedProxies : DEFAULT_TRUSTED_PROXIES;
  const cacheKey = entries.join(",");
  let list = proxyLists.get(cacheKey);
  if (!list) {
    list = parseProxyList(entries);
    proxyLists.set(cacheKey, list);
  }
  const address = plainAddress(peer);
  return list.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");
}

/** The caller's address: the proxy's last X-Forwarded-For hop when trusted, else the socket. */
export function clientAddress(c: Context<NodeEnv>, network: NetworkOptions = {}): string {
  if (fromTrustedProxy(c, network)) {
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
  const a = plainAddress(address);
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
export function requestHost(c: Context, network: NetworkOptions = {}): string {
  const forwarded = fromTrustedProxy(c, network) ? lastValue(c, "x-forwarded-host") : undefined;
  const host = forwarded || c.req.header("host") || new URL(c.req.url).host;
  return host.toLowerCase().replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
}

/** This server's origin as the browser sees it (scheme, host and port). */
export function requestOrigin(c: Context, network: NetworkOptions = {}): string | null {
  const trustProxy = fromTrustedProxy(c, network);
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
export function localHostsOnly(loginEnabled: () => Promise<boolean>, network: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    const host = requestHost(c, network);
    if (isLocalHost(host, network.allowedHosts) || (await loginEnabled())) return next();
    const fix = network.homeAssistant
      ? "Open ZETA by IP address, or add this name to Allowed host names in the app's configuration in Home Assistant."
      : "Add it to ZETA_ALLOWED_HOSTS, or turn login on.";
    return c.json({ error: `ZETA doesn't answer to “${host}” while login is off. ${fix}` }, 421);
  };
}

/**
 * Refuses writes that a browser sent from another site (CSRF), even with
 * login off. Browsers label every request with Sec-Fetch-Site (or at least
 * Origin on writes); scripts and tools send neither and are let through.
 */
export function sameOriginWrites(network: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
    const site = c.req.header("sec-fetch-site");
    const origin = c.req.header("origin");
    let ok = true;
    if (site) ok = site === "same-origin" || site === "none";
    else if (origin) ok = URL.canParse(origin) && new URL(origin).origin === requestOrigin(c, network);
    return ok ? next() : c.json({ error: "Cross-site request refused" }, 403);
  };
}
