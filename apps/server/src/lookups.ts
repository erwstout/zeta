import type { LookupStatus } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { IgdbProvider, type IgdbCredentials } from "./providers/igdb.ts";
import type { GameProvider } from "./providers/types.ts";
import { deleteSetting, getSetting, setSetting } from "./settings.ts";

/**
 * Game database lookups: whether they are on, and the provider to use.
 * Keeps one provider per saved key so its token is reused.
 */
export class Lookups {
  private cached: { key: string; provider: IgdbProvider } | null = null;

  private readonly db: Db;
  private readonly fetchImpl: typeof fetch;
  /** Gap between IGDB calls. Default: IGDB's rate limit. */
  private readonly minIntervalMs?: number;

  constructor(db: Db, fetchImpl: typeof fetch = fetch, minIntervalMs?: number) {
    this.db = db;
    this.fetchImpl = fetchImpl;
    this.minIntervalMs = minIntervalMs;
  }

  async status(): Promise<LookupStatus> {
    const [creds, lookups] = await Promise.all([getSetting(this.db, "igdb"), getSetting(this.db, "lookups")]);
    const enabled = lookups?.enabled ?? true;
    return { configured: !!creds, enabled, available: !!creds && enabled };
  }

  /** The provider, or null when lookups are off or no key is saved. */
  async provider(): Promise<GameProvider | null> {
    const [creds, lookups] = await Promise.all([getSetting(this.db, "igdb"), getSetting(this.db, "lookups")]);
    if (!creds || lookups?.enabled === false) return null;
    return this.providerFor(creds);
  }

  /** Checks the key with Twitch, then saves it. Throws ProviderError if refused. */
  async saveCredentials(creds: IgdbCredentials): Promise<void> {
    const provider = new IgdbProvider(creds, this.fetchImpl, this.minIntervalMs);
    await provider.verify();
    await setSetting(this.db, "igdb", creds);
    this.cached = { key: keyOf(creds), provider };
  }

  async clearCredentials(): Promise<void> {
    await deleteSetting(this.db, "igdb");
    this.cached = null;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await setSetting(this.db, "lookups", { enabled });
  }

  private providerFor(creds: IgdbCredentials): IgdbProvider {
    const key = keyOf(creds);
    if (this.cached?.key !== key) this.cached = { key, provider: new IgdbProvider(creds, this.fetchImpl, this.minIntervalMs) };
    return this.cached.provider;
  }
}

const keyOf = (c: IgdbCredentials) => `${c.clientId}\n${c.clientSecret}`;
