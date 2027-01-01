import { resolve } from "node:path";
import { errorMessage } from "./errors.ts";
import { parseProxyList } from "./network.ts";
import type { BrokerConfig } from "./sensors.ts";
import { DEFAULT_IMAGE, type WatchtowerConfig } from "./updates.ts";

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
  /** ZETA_TRUST_PROXY=1: behind a reverse proxy, trust X-Forwarded-For/-Host. */
  trustProxy: boolean;
  /** ZETA_TRUSTED_PROXIES: the proxy's addresses or ranges (comma separated). Empty = loopback only. */
  trustedProxies: string[];
  /** ZETA_CLIENT_IP_HEADER: the header the proxy puts the caller's address in. Undefined = the last X-Forwarded-For hop. */
  clientIpHeader?: string;
  /** ZETA_ALLOWED_HOSTS: extra host names allowed while login is off (comma separated). */
  allowedHosts: string[];
  /** ZETA_RESET_LOGIN=1: forget the password at startup. */
  resetLogin: boolean;
  /** ZETA_LOCK_LOGIN=1: once a password is set, it can't be changed or turned off, and other devices can't be logged out. For a shared demo. */
  lockLogin: boolean;
  /** ZETA_WATCHTOWER_URL + ZETA_WATCHTOWER_TOKEN: update from Settings through Watchtower. Null = manual updates. */
  watchtower: WatchtowerConfig | null;
  /** ZETA_MQTT_URL, with ZETA_MQTT_USERNAME + ZETA_MQTT_PASSWORD if it has a login: the broker for Home Assistant sensors. Null = none. */
  mqtt: BrokerConfig | null;
  /** ZETA_HOME_ASSISTANT=1: running as a Home Assistant app, which does the updates. */
  homeAssistant: boolean;
  /** ZETA_HOME_ASSISTANT_ADDRESS: where ZETA's own port is on the home network. Set by the app's start script. */
  homeAssistantAddress?: string;
}

/** A comma-separated variable as a list, blanks dropped. */
const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** A variable's text, or undefined when it is blank: `ZETA_DATA_DIR=` in a compose file means "not set". */
const text = (v: string | undefined) => v?.trim() || undefined;

const flag = (v: string | undefined) => v === "1" || v?.toLowerCase() === "true";

/** Reads config from env vars. Paths default to the Docker layout. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, baseDir = import.meta.dirname): Config {
  const port = Number(text(env.PORT) ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a port number, got "${env.PORT}"`);
  }
  const trustedProxies = list(env.ZETA_TRUSTED_PROXIES);
  try {
    parseProxyList(trustedProxies);
  } catch (err) {
    throw new Error(`ZETA_TRUSTED_PROXIES: ${errorMessage(err)}`);
  }
  const clientIpHeader = text(env.ZETA_CLIENT_IP_HEADER);
  if (clientIpHeader && !/^[a-z0-9-]+$/i.test(clientIpHeader)) {
    throw new Error(`ZETA_CLIENT_IP_HEADER must be a header name like CF-Connecting-IP, got "${clientIpHeader}"`);
  }
  const dataDir = resolve(text(env.ZETA_DATA_DIR) ?? "/data");
  const watchtower = watchtowerConfig(env);
  return {
    port,
    host: text(env.HOST) ?? "0.0.0.0",
    dataDir,
    dbFile: resolve(dataDir, "zeta.db"),
    imagesDir: resolve(dataDir, "images"),
    backupsDir: resolve(dataDir, "backups"),
    webDir: resolve(text(env.ZETA_WEB_DIR) ?? resolve(baseDir, "../../web/dist")),
    migrationsDir: resolve(text(env.ZETA_MIGRATIONS_DIR) ?? resolve(baseDir, "../drizzle")),
    trustProxy: flag(env.ZETA_TRUST_PROXY),
    trustedProxies,
    clientIpHeader,
    allowedHosts: list(env.ZETA_ALLOWED_HOSTS).map((h) => h.toLowerCase().replace(/:\d+$/, "")),
    resetLogin: flag(env.ZETA_RESET_LOGIN),
    lockLogin: flag(env.ZETA_LOCK_LOGIN),
    watchtower,
    mqtt: mqttConfig(env),
    homeAssistant: flag(env.ZETA_HOME_ASSISTANT),
    homeAssistantAddress: text(env.ZETA_HOME_ASSISTANT_ADDRESS),
  };
}

/** The MQTT broker's address and login. */
function mqttConfig(env: NodeJS.ProcessEnv): BrokerConfig | null {
  const url = text(env.ZETA_MQTT_URL);
  const username = text(env.ZETA_MQTT_USERNAME);
  // As given: spaces can be part of a password.
  const password = env.ZETA_MQTT_PASSWORD || undefined;
  if (!url) {
    if (username || password) throw new Error("ZETA_MQTT_USERNAME and ZETA_MQTT_PASSWORD need ZETA_MQTT_URL too");
    return null;
  }
  if (password && !username) throw new Error("ZETA_MQTT_PASSWORD needs ZETA_MQTT_USERNAME too");
  const parsed = URL.canParse(url) ? new URL(url) : null;
  // The value stays out of the message: it can hold a password.
  if (!parsed?.hostname || (parsed.protocol !== "mqtt:" && parsed.protocol !== "mqtts:")) {
    throw new Error("ZETA_MQTT_URL must be a URL like mqtt://192.168.1.10:1883 (or mqtts://)");
  }
  if (parsed.username || parsed.password) throw new Error("Put the MQTT login in ZETA_MQTT_USERNAME and ZETA_MQTT_PASSWORD, not in ZETA_MQTT_URL");
  return { url: `${parsed.protocol}//${parsed.host}`, username, password };
}

/** Watchtower's API address and token. Both or neither; the address must be http(s). */
function watchtowerConfig(env: NodeJS.ProcessEnv): WatchtowerConfig | null {
  const url = text(env.ZETA_WATCHTOWER_URL);
  const token = text(env.ZETA_WATCHTOWER_TOKEN);
  if (!url && !token) return null;
  if (!url || !token) throw new Error("ZETA_WATCHTOWER_URL and ZETA_WATCHTOWER_TOKEN go together: set both, or neither");
  const parsed = URL.canParse(url) ? new URL(url) : null;
  // The value stays out of the message: it can hold a password.
  if (!parsed) throw new Error("ZETA_WATCHTOWER_URL must be a URL like http://watchtower:8080");
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("ZETA_WATCHTOWER_URL must start with http:// or https://");
  // Watchtower matches by image name, without a tag.
  const image = (text(env.ZETA_IMAGE) ?? DEFAULT_IMAGE).replace(/(@sha256:[0-9a-f]+|:[\w.-]+)$/i, "");
  return { url: parsed.origin, token, image };
}
