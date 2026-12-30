import { randomUUID } from "node:crypto";
import { gte, sum } from "drizzle-orm";
import type { MqttClient } from "mqtt";
import {
  countsAsFinished,
  daysAgoIso,
  type LibraryEntry,
  localIsoDate,
  playingOrder,
  type PlaySession,
  progressPercent,
  type SensorsStatus,
  upNextOrder,
} from "@zeta/shared";
import type { Conn, Database } from "./db/client.ts";
import { AppError, errorMessage } from "./errors.ts";
import { type ImageStore, imageName, jpegSize } from "./images.ts";
import { igdbIdOf, listEntries, sharpenCover } from "./library.ts";
import { log } from "./log.ts";
import type { Lookups } from "./lookups.ts";
import { LookupsOffError } from "./providers/types.ts";
import { playDays } from "./playDays.ts";
import { repeat } from "./schedule.ts";
import { listSessions } from "./sessions.ts";
import { getSetting, setSetting } from "./settings.ts";
import { SECOND } from "./time.ts";
import { version as buildVersion } from "./version.ts";

/** The MQTT broker Home Assistant reads from. */
export interface BrokerConfig {
  /** mqtt://host:port, or mqtts:// for TLS. Never holds a login. */
  url: string;
  username?: string;
  password?: string;
}

export interface SensorsOptions {
  database: Database;
  images: ImageStore;
  /** For a sharper cover of the game shown (see sharpenCover). */
  lookups: Lookups;
  /** Null: no broker is set up, so sensors can't be turned on. */
  broker: BrokerConfig | null;
  /** Running as a Home Assistant app. */
  homeAssistant?: boolean;
  version?: string;
  /** How often to look for changes. Tests shorten it. */
  checkEveryMs?: number;
  /** Wait between tries to connect. Tests shorten it. */
  retryMs?: number;
}

/** How long hanging up waits for the broker to answer. */
const GOODBYE_MS = 2 * SECOND;
/** Covers saved before 0.31 fit in this, in pixels (IGDB's "cover_big"): soft across a phone. */
const SMALL_COVER = { width: 264, height: 374 };
/** Games listed on the Up next sensor. */
const QUEUE_SHOWN = 5;
/** What a sensor for a game says when there is none. */
const NO_GAME = "Nothing";

/** What the sensors show: one JSON message, from which each sensor picks its own part. */
export interface SensorsState {
  playing: string;
  playing_details: { platforms?: string[]; hours_played?: number; progress?: number; also_playing?: string[] };
  /** The game has a cover, sent as its own message. */
  cover: boolean;
  /** Hours over the last 7 days, today included. */
  week_hours: number;
  backlog: number;
  finished: number;
  up_next: string;
  up_next_details: { games?: string[] };
  last_played: string | null;
  last_played_details: { game?: string; minutes?: number };
}

const hours = (minutes: number) => Math.round(minutes / 6) / 10;

/** Works out what to show, by the same rules as Home in the web app. */
export function sensorsState(entries: LibraryEntry[], weekMinutes: number, last: PlaySession | undefined): SensorsState {
  const [now, ...others] = playingOrder(entries);
  const queue = upNextOrder(entries).map((e) => e.game.title);
  return {
    playing: now?.game.title ?? NO_GAME,
    playing_details: now
      ? {
          platforms: now.platforms,
          hours_played: hours(now.minutesPlayed),
          progress: progressPercent(now),
          also_playing: others.map((e) => e.game.title),
        }
      : {},
    cover: !!now?.game.coverUrl,
    week_hours: hours(weekMinutes),
    backlog: entries.filter((e) => e.status === "backlog").length,
    finished: entries.filter((e) => countsAsFinished(e)).length,
    up_next: queue[0] ?? NO_GAME,
    up_next_details: queue.length ? { games: queue.slice(0, QUEUE_SHOWN) } : {},
    last_played: last?.playedOn ?? null,
    last_played_details: last ? { game: last.game.title, minutes: last.minutes ?? undefined } : {},
  };
}

async function readState(db: Conn): Promise<{ state: SensorsState; now: LibraryEntry | undefined }> {
  const entries = await listEntries(db);
  const days = playDays(db);
  const week = await db
    .select({ minutes: sum(days.minutes).mapWith(Number) })
    .from(days)
    .where(gte(days.playedOn, daysAgoIso(6)))
    .get();
  const [last] = await listSessions(db, { limit: 1 });
  return { state: sensorsState(entries, week?.minutes ?? 0, last), now: playingOrder(entries)[0] };
}

/** Where everything goes on the broker. `id` keeps two ZETAs on one broker apart. */
const topicsFor = (id: string) => ({
  discovery: `homeassistant/device/zeta_${id}/config`,
  state: `zeta/${id}/state`,
  cover: `zeta/${id}/cover`,
  /** "online" or "offline". The broker says "offline" itself when ZETA drops off. */
  status: `zeta/${id}/status`,
});

type Topics = ReturnType<typeof topicsFor>;

/**
 * Tells Home Assistant which sensors there are: https://www.home-assistant.io/integrations/mqtt/#device-discovery-payload
 * The keys below are part of each sensor's identity, so changing one makes a new sensor and breaks people's dashboards.
 */
export function discoveryMessage(id: string, topics: Topics, version: string, coverType: string) {
  const online = { topic: topics.status };
  const sensor = (key: string, name: string, icon: string, field: keyof SensorsState, more: Record<string, unknown> = {}) => ({
    platform: "sensor",
    unique_id: `zeta_${id}_${key}`,
    name,
    icon,
    state_topic: topics.state,
    value_template: `{{ value_json.${field} }}`,
    availability: [online],
    ...more,
  });
  const details = (field: keyof SensorsState) => ({
    json_attributes_topic: topics.state,
    json_attributes_template: `{{ value_json.${field} | to_json }}`,
  });
  const count = { unit_of_measurement: "games", state_class: "measurement" };
  return {
    device: { identifiers: [`zeta_${id}`], name: "ZETA", manufacturer: "ZETA", model: "Game backlog", sw_version: version },
    origin: { name: "ZETA", sw_version: version, support_url: "https://github.com/erwstout/zeta" },
    components: {
      playing: sensor("playing", "Now playing", "mdi:gamepad-variant", "playing", details("playing_details")),
      cover: {
        platform: "image",
        unique_id: `zeta_${id}_cover`,
        name: "Now playing cover",
        image_topic: topics.cover,
        content_type: coverType,
        availability: [online, { topic: topics.state, value_template: "{{ 'online' if value_json.cover else 'offline' }}" }],
        availability_mode: "all",
      },
      week: sensor("week", "Played this week", "mdi:clock-outline", "week_hours", {
        device_class: "duration",
        unit_of_measurement: "h",
        state_class: "measurement",
        suggested_display_precision: 1,
      }),
      backlog: sensor("backlog", "Backlog", "mdi:bookshelf", "backlog", count),
      finished: sensor("finished", "Finished this year", "mdi:trophy-outline", "finished", count),
      up_next: sensor("up_next", "Up next", "mdi:playlist-play", "up_next", details("up_next_details")),
      last_played: sensor("last_played", "Last played", "mdi:calendar-clock", "last_played", { device_class: "date", ...details("last_played_details") }),
    },
  };
}

/** Waits for `work` to end, well or not, but no longer than `ms`. */
const within = (ms: number, work: Promise<unknown>) => Promise.race([work.catch(() => {}), new Promise((done) => setTimeout(done, ms).unref())]);

/** Why the broker can't be used, in words for Settings. Names the broker, never the login. */
function brokerError(err: Error & { code?: number | string }, { url }: BrokerConfig, homeAssistant: boolean): string {
  // 4 and 5 from MQTT 3.1.1: bad user name or password, not authorized.
  if (err.code === 4 || err.code === 5) {
    return homeAssistant
      ? "The Mosquitto broker refused ZETA's login. Restart ZETA to pick up a new one."
      : "The MQTT broker refused the login. Check ZETA_MQTT_USERNAME and ZETA_MQTT_PASSWORD.";
  }
  // Node leaves the message empty when several addresses failed.
  const why = errorMessage(err) || err.code;
  return `Couldn't reach the MQTT broker at ${new URL(url).host}${why ? ` (${why})` : ""}. ZETA keeps trying.`;
}

/**
 * Sensors in Home Assistant, off by default. ZETA connects to an MQTT broker
 * and only sends: it subscribes to nothing. Messages are kept by the broker
 * (retained), so Home Assistant has them after its own restart. Turning
 * sensors off removes them from the broker, and so from Home Assistant.
 */
export class Sensors {
  private readonly database: Database;
  private readonly images: ImageStore;
  private readonly lookups: Lookups;
  private readonly broker: BrokerConfig | null;
  private readonly homeAssistant: boolean;
  private readonly version: string;
  private readonly checkEveryMs: number;
  private readonly retryMs: number;

  private client: MqttClient | null = null;
  private error: string | null = null;
  private stopChecks: (() => void) | null = null;
  private stopped = false;
  /** One change to the broker at a time, in order. */
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;
  /** What the broker has from this connection, by topic, so only changes are sent. */
  private sent = new Map<string, string>();
  /** Counts connections made, to notice a new one while an update waits. */
  private connections = 0;
  /** The day a sharper cover was last asked for, by game id. */
  private coverTried = new Map<number, string>();
  /** Ids of games IGDB has no larger cover for. */
  private noLargerCover = new Set<number>();
  /** The download of a sharper cover, if one is running. */
  private sharpening: Promise<void> = Promise.resolve();
  /** The database and day the last message was made from. */
  private seen = "";

  constructor({
    database,
    images,
    lookups,
    broker,
    homeAssistant = false,
    version = buildVersion,
    checkEveryMs = 5 * SECOND,
    retryMs = 10 * SECOND,
  }: SensorsOptions) {
    this.database = database;
    this.images = images;
    this.lookups = lookups;
    this.broker = broker;
    this.homeAssistant = homeAssistant;
    this.version = version;
    this.checkEveryMs = checkEveryMs;
    this.retryMs = retryMs;
  }

  async status(): Promise<SensorsStatus> {
    const setting = await getSetting(this.database.db, "sensors");
    const enabled = setting?.enabled ?? false;
    const removing = !enabled && !!setting?.remove;
    const needed = enabled || removing;
    return {
      enabled,
      removing,
      available: !!this.broker,
      homeAssistant: this.homeAssistant,
      connection: !needed || !this.broker ? "off" : this.client?.connected ? "connected" : this.error ? "failed" : "connecting",
      error: needed ? this.error : null,
    };
  }

  /** Connects if sensors are on, or were turned off while the broker couldn't be reached. */
  async start(): Promise<void> {
    const setting = await getSetting(this.database.db, "sensors");
    if (setting?.enabled || setting?.remove) await this.enqueue(() => this.connect());
  }

  async setEnabled(enabled: boolean): Promise<SensorsStatus> {
    if (enabled && !this.broker) throw new AppError("Set up an MQTT broker first", 409);
    await this.database.db.transaction(async (tx) => {
      const last = await getSetting(tx, "sensors");
      // The id stays, so sensors turned on again are the same ones in Home Assistant.
      const id = last?.id ?? randomUUID().slice(0, 8);
      await setSetting(tx, "sensors", { id, enabled, remove: !enabled && !!(last?.enabled || last?.remove) });
    });
    this.seen = "";
    // Not waited for: a broker that stopped answering must not hold up the request.
    void this.enqueue(async () => {
      await this.connect();
      await this.update();
    });
    return this.status();
  }

  /** Says goodbye, so Home Assistant shows the sensors as unavailable at once. */
  async stop(): Promise<void> {
    this.stopped = true;
    const { client } = this;
    if (client?.connected) {
      const setting = await getSetting(this.database.db, "sensors");
      if (setting?.enabled) {
        await within(GOODBYE_MS, client.publishAsync(topicsFor(setting.id).status, "offline", { qos: 1, retain: true }));
      }
    }
    await this.disconnect();
    // It needs the database, which closes next.
    await within(GOODBYE_MS, this.sharpening);
  }

  /** Runs after what is already queued. A failure is logged: the next check or connection tries again. */
  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queued++;
    this.queue = this.queue.then(async () => {
      try {
        if (!this.stopped) await work();
      } catch (err) {
        // Next time, send it all.
        this.sent.clear();
        this.seen = "";
        log.warn(`Home Assistant sensors failed: ${errorMessage(err)}`);
      } finally {
        this.queued--;
      }
    });
    return this.queue;
  }

  private async disconnect(): Promise<void> {
    const { client } = this;
    this.stopChecks?.();
    this.stopChecks = null;
    this.client = null;
    this.error = null;
    if (!client) return;
    // Properly if it can: cut off, the broker would say "offline" for ZETA, and keep that after sensors were removed.
    if (client.connected) await within(GOODBYE_MS, client.endAsync());
    client.end(true);
  }

  private async connect(): Promise<void> {
    const { broker } = this;
    const setting = await getSetting(this.database.db, "sensors");
    if (!broker || this.client || !(setting?.enabled || setting?.remove)) return;
    // Only loaded when sensors are used.
    const { default: mqtt } = await import("mqtt");
    if (this.stopped) return;
    const { protocol, hostname, port } = new URL(broker.url);
    const tls = protocol === "mqtts:";
    // In parts, not as a URL: the library reads those with a function that Node warns about.
    const client = mqtt.connect({
      protocol: tls ? "mqtts" : "mqtt",
      // IPv6 addresses only have brackets in a URL.
      host: hostname.replace(/^\[(.*)\]$/, "$1"),
      port: Number(port) || (tls ? 8883 : 1883),
      username: broker.username,
      password: broker.password,
      // Always the same, so a ZETA that lost its connection replaces the old one. As a new client, the
      // broker would give up on the old one later, and say "offline" while this one is connected.
      clientId: `zeta_${setting.id}`,
      reconnectPeriod: this.retryMs,
      // Also after a refused login: the broker may still be starting.
      reconnectOnConnackError: true,
      connectTimeout: 10 * SECOND,
      will: { topic: topicsFor(setting.id).status, payload: Buffer.from("offline"), qos: 1, retain: true },
    });
    this.client = client;
    client.on("connect", () => {
      if (this.client !== client) return;
      this.error = null;
      log.info(`Connected to the MQTT broker at ${new URL(broker.url).host}`);
      // The broker may have restarted and lost everything: send it all.
      this.connections++;
      this.sent.clear();
      this.seen = "";
      void this.enqueue(() => this.update());
    });
    client.on("error", (err) => {
      if (this.client !== client) return;
      const error = brokerError(err, broker, this.homeAssistant);
      // Once per reason, not once per try.
      if (error !== this.error) log.warn(error);
      this.error = error;
    });
    this.stopChecks = repeat("Home Assistant sensors", this.checkEveryMs, async () => {
      // A message can wait long for a lost broker. Don't line up more checks behind it.
      if (client.connected && !this.queued) await this.enqueue(() => this.update());
    });
  }

  /**
   * Brings the broker up to date. Cheap when nothing changed: SQLite counts
   * the rows changed on its one connection, so no other code has to tell this
   * class about a change. A new day changes the last 7 days and the year.
   */
  private async update(): Promise<void> {
    const { client } = this;
    if (!client?.connected || this.fingerprint() === this.seen) return;
    const connection = this.connections;
    // One transaction, so half of someone else's change is never sent.
    const { seen, setting, shown } = await this.database.db.transaction(async (tx) => {
      const found = await getSetting(tx, "sensors");
      return { seen: this.fingerprint(), setting: found, shown: found?.enabled ? await readState(tx) : null };
    });
    if (!setting) return;
    const topics = topicsFor(setting.id);
    if (!shown) {
      // An empty message takes a kept one off the broker. Discovery first, which removes the device.
      for (const topic of [topics.discovery, topics.state, topics.cover, topics.status]) await this.send(client, topic, "");
      await this.removed();
      return;
    }
    const { now } = shown;
    const coverName = imageName(now?.game.coverUrl ?? null);
    const cover = coverName ? await this.images.read(coverName) : null;
    const state: SensorsState = { ...shown.state, cover: !!cover };
    await this.send(client, topics.discovery, JSON.stringify(discoveryMessage(setting.id, topics, this.version, cover?.type ?? "image/jpeg")));
    // The name is a hash of the image, so it stands for its bytes.
    await this.send(client, topics.cover, cover ? Buffer.from(cover.bytes) : "", cover ? (coverName ?? "") : "");
    await this.send(client, topics.state, JSON.stringify(state));
    await this.send(client, topics.status, "online");
    // On a new connection since, some of this went to the old one: the update queued by it must send it all.
    if (connection === this.connections) this.seen = seen;
    // Not waited for: a slow IGDB must not hold up the sensors.
    if (now && cover) this.sharpening = Promise.all([this.sharpening, this.sharpenCover(now, cover.bytes)]).then(() => {});
  }

  /**
   * Cards show the cover large, and older ones were saved small: gets the
   * game's larger one. Saving it changes the database, so the next check sends
   * it. Once a day for each game while IGDB is away, and never again (until
   * ZETA restarts) for one that has no larger cover.
   */
  private async sharpenCover({ game }: LibraryEntry, bytes: Uint8Array): Promise<void> {
    const size = jpegSize(bytes);
    if (game.customCover || igdbIdOf(game) === null || !size || size.width > SMALL_COVER.width || size.height > SMALL_COVER.height) return;
    const today = localIsoDate();
    const due = () => !this.stopped && !this.noLargerCover.has(game.id) && this.coverTried.get(game.id) !== today;
    if (!due()) return;
    try {
      const provider = await this.lookups.provider();
      // Asked again: another update may have started meanwhile.
      if (!provider || !due()) return;
      this.coverTried.set(game.id, today);
      if (!(await sharpenCover(this.database.db, provider, this.images, game, size))) this.noLargerCover.add(game.id);
    } catch (err) {
      if (err instanceof LookupsOffError) return;
      log.warn(`Couldn't get a sharper cover for Home Assistant: ${errorMessage(err)}`);
    }
  }

  /** The broker is clean: forget to do it again, and hang up unless sensors went back on meanwhile. */
  private async removed(): Promise<void> {
    const on = await this.database.db.transaction(async (tx) => {
      const now = await getSetting(tx, "sensors");
      if (now?.enabled) return true;
      if (now) await setSetting(tx, "sensors", { ...now, remove: false });
      return false;
    });
    this.sent.clear();
    this.seen = "";
    if (!on) await this.disconnect();
  }

  private fingerprint(): string {
    return `${localIsoDate()} ${this.database.sqlite.prepare("SELECT total_changes() AS n").get()?.n}`;
  }

  /** Sends a message the broker keeps, unless it has it already. */
  private async send(client: MqttClient, topic: string, payload: string | Buffer, mark = String(payload)): Promise<void> {
    if (this.sent.get(topic) === mark) return;
    await client.publishAsync(topic, payload, { qos: 1, retain: true });
    this.sent.set(topic, mark);
  }
}
