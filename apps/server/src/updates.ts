import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import semver from "semver";
import { type ReleaseInfo, type UpdateJob, type UpdateStatus, z } from "@zeta/shared";
import type { Backups } from "./backups.ts";
import type { Db } from "./db/client.ts";
import { AppError, errorMessage, networkErrorMessage } from "./errors.ts";
import { parseJson } from "./json.ts";
import { repeat } from "./schedule.ts";
import { getSetting, isOn, setSetting } from "./settings.ts";
import { log } from "./log.ts";
import { DAY, HOUR, MINUTE, SECOND } from "./time.ts";

/** Where releases are published. Only this one URL is ever asked. */
export const RELEASES_URL = "https://api.github.com/repos/erwstout/zeta/releases/latest";
const RELEASE_PAGE = "https://github.com/erwstout/zeta/releases/";
/** The image Watchtower is asked to update (its name, without a tag). */
export const DEFAULT_IMAGE = "ghcr.io/erwstout/zeta";

const RETRY_AFTER_ERROR = 4 * HOUR;
/** Release notes longer than this are cut (the full notes are on GitHub). */
const MAX_NOTES = 20_000;
/** Pulling an image on a Pi can be slow. */
const WATCHTOWER_TIMEOUT_MS = 15 * MINUTE;

const releaseSchema = z.object({
  tag_name: z.string(),
  name: z.string().nullish(),
  body: z.string().nullish(),
  html_url: z.string(),
  published_at: z.string().nullish(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
});

/** Watchtower's HTTP API (ZETA_WATCHTOWER_URL + ZETA_WATCHTOWER_TOKEN). */
export interface WatchtowerConfig {
  url: string;
  token: string;
  /** Image name to update, e.g. ghcr.io/erwstout/zeta. */
  image: string;
}

/**
 * Sends one request to Watchtower, and gives the status it answers with. That
 * comes once the new image is pulled, and Node's fetch gives up on an answer
 * after 5 minutes whatever its signal says: so this uses node:http.
 */
const requestWatchtower = (url: URL, method: "GET" | "POST", token: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const signal = AbortSignal.timeout(WATCHTOWER_TIMEOUT_MS);
    const req = send(url, { method, headers: { Authorization: `Bearer ${token}` }, signal }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });

export interface UpdatesOptions {
  db: Db;
  backups: Backups;
  /** The running version. */
  version: string;
  fetch?: typeof fetch;
  /** Set when a Watchtower helper can do the update; otherwise updates are manual. */
  watchtower?: WatchtowerConfig | null;
  /** Running as a Home Assistant app: updates are done there. */
  homeAssistant?: boolean;
}

/**
 * Release notes as plain text: Settings never renders outside text as HTML.
 * semantic-release writes Markdown with links and commit hashes; keep the words.
 */
export function plainNotes(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/^Docker image \([\s\S]*$/m, "") // the release's pull command and digest: not for Settings
    .replace(/```[\s\S]*?```/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1") // [text](url) → text
    .replace(/\s*\([0-9a-f]{7,40}\)/g, "") // (4111b73) commit links
    .replace(/\s*\(#\d+\)/g, "") // (#32) PR links
    .replace(/^#{1,2} .*\n*/m, "") // the version heading: the release name says it
    .replace(/^#{1,6} +/gm, "")
    .replace(/^[ \t]*[*-] +/gm, "• ")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** GitHub's answer as a ReleaseInfo. Anything unexpected is an error, not a guess. */
export function parseRelease(body: unknown): ReleaseInfo {
  const parsed = releaseSchema.safeParse(body);
  if (!parsed.success) throw new Error("GitHub sent an answer ZETA can't read");
  const r = parsed.data;
  const version = semver.valid(semver.clean(r.tag_name) ?? "");
  if (!version || r.draft || r.prerelease) throw new Error(`Unexpected release "${r.tag_name}"`);
  // The link is shown in Settings: only ever this project's release pages.
  const url = r.html_url.startsWith(RELEASE_PAGE) ? r.html_url : `${RELEASE_PAGE}tag/v${version}`;
  const notes = plainNotes(r.body ?? "");
  return {
    version,
    name: r.name?.trim() || `v${version}`,
    notes: notes.length > MAX_NOTES ? `${notes.slice(0, MAX_NOTES)}…` : notes,
    url,
    publishedAt: r.published_at ?? null,
  };
}

/** True when `latest` is a newer release than `current`. Source builds ("dev") never are. */
export function isNewer(latest: string, current: string): boolean {
  const cur = semver.valid(current);
  return !!cur && semver.gt(latest, cur);
}

/**
 * Update checks and in-app updates.
 *
 * Checking asks GitHub for the newest release: by hand from Settings, or once
 * a day when turned on (off by default: GitHub sees the server's address).
 * Updating backs up the database, then asks Watchtower to pull the new image
 * and re-create this container. Watchtower stops this process when it does,
 * so success shows up as the web app seeing a new version in /api/health.
 */
export class Updates {
  private readonly db: Db;
  private readonly backups: Backups;
  private readonly version: string;
  private readonly fetchImpl: typeof fetch;
  private readonly watchtower: WatchtowerConfig | null;
  private readonly homeAssistant: boolean;
  private checking: Promise<void> | null = null;
  private job: UpdateJob = { state: "idle", error: null, target: null };
  private stopSchedule: (() => void) | null = null;

  constructor({ db, backups, version, fetch: fetchImpl = fetch, watchtower = null, homeAssistant = false }: UpdatesOptions) {
    this.db = db;
    this.backups = backups;
    this.version = version;
    this.fetchImpl = fetchImpl;
    this.watchtower = watchtower;
    this.homeAssistant = homeAssistant;
  }

  async status(): Promise<UpdateStatus> {
    const [last, autoCheck] = await Promise.all([getSetting(this.db, "updateCheck"), isOn(this.db, "updateAutoCheck")]);
    const latest = last?.latest ?? null;
    return {
      current: this.version,
      latest,
      available: !!latest && isNewer(latest.version, this.version),
      checkedAt: last?.at ?? null,
      checkError: last?.error ?? null,
      autoCheck,
      method: this.watchtower ? "watchtower" : this.homeAssistant ? "home-assistant" : "manual",
      job: { ...this.job },
    };
  }

  /** Asks GitHub now. One check at a time; a failed check keeps the last known release. */
  async check(): Promise<UpdateStatus> {
    this.checking ??= this.fetchLatest().finally(() => {
      this.checking = null;
    });
    await this.checking;
    return this.status();
  }

  async setAutoCheck(enabled: boolean): Promise<UpdateStatus> {
    await setSetting(this.db, "updateAutoCheck", { enabled });
    if (enabled) await this.checkIfStale();
    return this.status();
  }

  /** Backs up, then hands the update to Watchtower. Returns at once; poll status() and /api/health. */
  async start(): Promise<UpdateStatus> {
    if (!this.watchtower) throw new AppError("Updating from here needs Watchtower. See the update guide.", 409);
    if (this.busy()) return this.status();
    const status = await this.status();
    // Checked again: another request may have started one while status() ran.
    if (this.busy()) return this.status();
    if (!status.latest || !status.available) throw new AppError("ZETA is already up to date", 409);
    this.job = { state: "backing-up", error: null, target: status.latest.version };
    void this.run(this.watchtower);
    return this.status();
  }

  private busy(): boolean {
    return this.job.state === "backing-up" || this.job.state === "updating";
  }

  /** Checks once an hour whether the daily check is due (when it's on). */
  startSchedule(): void {
    this.stopSchedule = repeat("Update check", HOUR, () => this.checkIfStale());
  }

  stop(): void {
    this.stopSchedule?.();
    this.stopSchedule = null;
  }

  private async checkIfStale(): Promise<void> {
    if (!(await isOn(this.db, "updateAutoCheck"))) return;
    const last = await getSetting(this.db, "updateCheck");
    // A failed check is tried again sooner, still at most every few hours.
    if (last && Date.now() - Date.parse(last.at) < (last.error ? RETRY_AFTER_ERROR : DAY)) return;
    await this.check();
  }

  private async fetchLatest(): Promise<void> {
    const at = new Date().toISOString();
    const previous = await getSetting(this.db, "updateCheck");
    try {
      const res = await this.fetchImpl(RELEASES_URL, {
        // GitHub needs a User-Agent. Nothing else is sent: no version, no id.
        headers: { Accept: "application/vnd.github+json", "User-Agent": "ZETA" },
        signal: AbortSignal.timeout(15 * SECOND),
      });
      if (res.status === 404) throw new Error("No releases found (GitHub answered 404)");
      // Unauthenticated calls get 60 an hour per address.
      if (res.status === 403 || res.status === 429) throw new Error("GitHub's rate limit was reached; try again in an hour");
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const latest = parseRelease(parseJson(await res.text()));
      await setSetting(this.db, "updateCheck", { at, latest, error: null });
      log.info(`Update check: newest release is ${latest.version} (running ${this.version})`);
    } catch (err) {
      const error = `Couldn't check for updates: ${networkErrorMessage(err)}`;
      log.warn(error);
      await setSetting(this.db, "updateCheck", { at, latest: previous?.latest ?? null, error });
    }
  }

  private async run(watchtower: WatchtowerConfig): Promise<void> {
    try {
      // A way back: the backup is a complete copy that can replace zeta.db.
      if (this.backups.status().available) {
        const b = await this.backups.run();
        log.info(`Backup before update written: ${b.name}`);
      }
      this.job = { ...this.job, state: "updating" };
      log.info(`Asking Watchtower to update ${watchtower.image} to ${this.job.target}`);
      await this.callWatchtower(watchtower);
      // Still running: Watchtower answered without replacing this container.
      throw new Error("Watchtower finished without restarting ZETA. Check that ZETA's container has the watchtower enable label and uses the latest tag.");
    } catch (err) {
      const error = errorMessage(err);
      log.error(`Update failed: ${error}`);
      this.job = { ...this.job, state: "failed", error };
    }
  }

  private async callWatchtower({ url, token, image }: WatchtowerConfig): Promise<void> {
    const target = new URL("/v1/update", url);
    target.searchParams.set("image", image);
    let status: number;
    try {
      status = await requestWatchtower(target, "POST", token);
      // Older Watchtower builds only answer GET.
      if (status === 405) status = await requestWatchtower(target, "GET", token);
    } catch (err) {
      throw new Error(`Couldn't reach Watchtower at ${target.origin}: ${networkErrorMessage(err)}`);
    }
    if (status === 401 || status === 403) throw new Error("Watchtower refused the token (check ZETA_WATCHTOWER_TOKEN)");
    if (status < 200 || status > 299) throw new Error(`Watchtower answered ${status}`);
  }
}
