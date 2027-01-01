import { BlockList, isIP } from "node:net";
import type { HttpBindings } from "@hono/node-server";
import type { Context, MiddlewareHandler } from "hono";
import { log } from "./log.ts";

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
  /**
   * The header in which the proxy puts the caller's own address (ZETA_CLIENT_IP_HEADER),
   * e.g. CF-Connecting-IP behind Cloudflare. For setups with more than one proxy, where the
   * last X-Forwarded-For hop is another proxy. Only read from a trusted proxy.
   */
  clientIpHeader?: string;
  /** Extra host names allowed with login off (ZETA_ALLOWED_HOSTS), e.g. a domain behind a proxy. "*" allows any. */
  allowedHosts?: string[];
  /** Running as a Home Assistant app: messages name its options, not env vars, and requests may come through ingress (see ingressPath). */
  homeAssistant?: boolean;
  /** ZETA's own address as a Home Assistant app, e.g. "http://homeassistant.local:9382". Undefined when its port is off or unknown. */
  homeAssistantAddress?: string;
}

/** The Node server's bindings. Absent under app.request (tests), hence Partial. */
export type NodeEnv = { Bindings: Partial<HttpBindings> };

/**
 * Trusted when ZETA_TRUSTED_PROXIES is empty: loopback only (a proxy on the
 * same machine). Not the private ranges: every LAN device, and with rootless
 * Docker every caller, has one of those, and could fake forwarded headers.
 */
const DEFAULT_TRUSTED_PROXIES = ["127.0.0.0/8", "::1/128"];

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

/** Home Assistant's Supervisor, which passes on ingress requests. Its address is fixed, and no other app can have it. */
const SUPERVISOR = "172.30.32.2";

/**
 * The path ZETA is opened under when the request came through Home Assistant
 * (its sidebar), e.g. "/api/hassio_ingress/<token>". Null for any other
 * request, such as one to ZETA's own port.
 *
 * Home Assistant only passes on requests of a user it logged in, so these need
 * no ZETA login if that is turned on in Settings, and its headers about the
 * visitor are believed. That makes the check on the sender matter: anyone can
 * send the header. A request without a known sender never counts.
 */
export function ingressPath(c: Context<NodeEnv>, { homeAssistant }: NetworkOptions = {}): string | null {
  if (!homeAssistant || plainAddress(c.env?.incoming?.socket.remoteAddress ?? "") !== SUPERVISOR) return null;
  const path = c.req.header("x-ingress-path") ?? "";
  // It is written into the page, so nothing but the form Home Assistant gives it.
  return /^\/api\/hassio_ingress\/[\w-]+$/.test(path) ? path : null;
}

/** Some proxies add the caller's port, a new one for each connection: "1.2.3.4:5678", "[::1]:5678". */
const withoutPort = (address: string) => /^\[(.+)\](?::\d+)?$/.exec(address)?.[1] ?? /^([\d.]+):\d+$/.exec(address)?.[1] ?? address;

/** Client address headers already warned about: once per process is enough. */
const missingHeaders = new Set<string>();

/** Without its header, visitors share the last proxy's address, and so one login limit: easy to miss after a typo. */
function warnMissingHeader(name: string) {
  if (missingHeaders.has(name)) return;
  missingHeaders.add(name);
  log.warn(`The proxy sent no address in ${name} (ZETA_CLIENT_IP_HEADER), so X-Forwarded-For is used. Check the header's name.`);
}

/** The caller's address: from the proxy when trusted (its own header if set, else the last X-Forwarded-For hop), else the socket. */
export function clientAddress(c: Context<NodeEnv>, network: NetworkOptions = {}): string {
  if (fromTrustedProxy(c, network)) {
    // The last X-Forwarded-For hop assumes one proxy: with two (e.g. Cloudflare → Caddy) it's the outer proxy's address.
    for (const name of [network.clientIpHeader, "x-forwarded-for"]) {
      const address = withoutPort((name && lastValue(c, name)) || "");
      if (isIP(address)) return address;
      if (name && name === network.clientIpHeader) warnMissingHeader(name);
    }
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
  return `${groups
    .slice(0, 4)
    .map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/**
 * A forwarded header's value as the nearest proxy set it: the last one.
 * Proxies that append (or pass through) keep the client's own value in front.
 */
const lastValue = (c: Context, name: string) => c.req.header(name)?.split(",").at(-1)?.trim() || undefined;

/** The host the browser asked for, as sent (it may have a port). */
const askedHost = (c: Context, trustProxy: boolean) => (trustProxy && lastValue(c, "x-forwarded-host")) || c.req.header("host") || new URL(c.req.url).host;

/** The host name the browser asked for, without the port. */
function requestHost(c: Context, network: NetworkOptions): string {
  return askedHost(c, fromTrustedProxy(c, network))
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/^\[(.*)\]$/, "$1");
}

/** This server's origin as the browser sees it (scheme, host and port). */
export function requestOrigin(c: Context, network: NetworkOptions = {}): string | null {
  // Home Assistant passes on the address the browser asked it for.
  const trustProxy = fromTrustedProxy(c, network) || ingressPath(c, network) !== null;
  const proto = (trustProxy && lastValue(c, "x-forwarded-proto")) || new URL(c.req.url).protocol.replace(":", "");
  const candidate = `${proto}://${askedHost(c, trustProxy)}`;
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
 * ZETA's own address, for someone who opened it through Home Assistant. Keeps
 * the name they reach Home Assistant on when that is a local one, as it surely
 * works for them. A public one (Home Assistant Cloud, their own domain) doesn't
 * lead to ZETA's port, so then it is the machine's name on the home network.
 */
export function ownAddress(c: Context<NodeEnv>, network: NetworkOptions): string | null {
  const address = network.homeAssistantAddress;
  if (!address || !URL.canParse(address) || !ingressPath(c, network)) return null;
  const url = new URL(address);
  const asked = `http://${lastValue(c, "x-forwarded-host") ?? ""}`;
  const host = URL.canParse(asked) ? new URL(asked).hostname : "";
  if (host && isLocalHost(host.replace(/^\[(.*)\]$/, "$1"))) url.hostname = host;
  return url.origin;
}

/**
 * With login off, refuse API calls addressed to a public host name. A web page
 * can point its own domain at your server (DNS rebinding) and would then get
 * same-origin access; with login on, the session cookie stays with the real host.
 * Through Home Assistant, its login does the same.
 */
export function localHostsOnly(loginEnabled: () => Promise<boolean>, network: NetworkOptions): MiddlewareHandler {
  return async (c, next) => {
    if (ingressPath(c, network)) return next();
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
    // Home Assistant didn't say which address the browser asked for, so there's nothing to compare. Another site's
    // page can't get here anyway: Home Assistant's ingress cookie is SameSite=Strict. A page on another port of the
    // same host does send that cookie, but doesn't know the secret token in the path.
    else if (ingressPath(c, network) && !c.req.header("x-forwarded-host")) ok = true;
    else if (origin) ok = URL.canParse(origin) && new URL(origin).origin === requestOrigin(c, network);
    return ok ? next() : c.json({ error: "Cross-site request refused" }, 403);
  };
}
