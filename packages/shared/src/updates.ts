import { z } from "./zod.ts";

/** Turn the daily update check on or off. */
export const updateAutoCheckSchema = z.object({ enabled: z.boolean() });

/** The newest ZETA release, as GitHub lists it. */
export interface ReleaseInfo {
  /** Plain version, no "v" (e.g. "0.7.0"). */
  version: string;
  /** Release title. */
  name: string;
  /** Release notes as plain text (Markdown links and commit hashes taken out). */
  notes: string;
  /** The release page on GitHub. */
  url: string;
  /** ISO time, or null when GitHub gives none. */
  publishedAt: string | null;
}

/**
 * How this server can be updated. `watchtower`: ZETA asks a Watchtower
 * helper (ZETA_WATCHTOWER_URL) to pull the new image and restart it.
 * `home-assistant`: Home Assistant updates it, like its other apps.
 * `manual`: the person runs the commands on the server.
 */
export type UpdateMethod = "watchtower" | "home-assistant" | "manual";

/** An update started from Settings. `idle` = none running. */
export type UpdateJobState = "idle" | "backing-up" | "updating" | "failed";

export interface UpdateJob {
  state: UpdateJobState;
  /** Why it failed, when `failed`. */
  error: string | null;
  /** The version being installed. */
  target: string | null;
}

export interface UpdateStatus {
  /** The running version ("dev" when run from source). */
  current: string;
  /** From the last check; null before the first or when it failed. */
  latest: ReleaseInfo | null;
  /** `latest` is newer than `current`. */
  available: boolean;
  /** When ZETA last asked GitHub (ISO), null if never. */
  checkedAt: string | null;
  /** Why the last check failed, or null. */
  checkError: string | null;
  /** Check once a day on its own. Off by default. */
  autoCheck: boolean;
  method: UpdateMethod;
  job: UpdateJob;
}
