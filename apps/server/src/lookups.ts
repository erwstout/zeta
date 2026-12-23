import type { IgdbCredentials, LookupStatus } from "@zeta/shared";
import type { Db } from "./db/client.ts";
import { IgdbProvider } from "./providers/igdb.ts";
import { type GameProvider, LookupsOffError } from "./providers/types.ts";
import { deleteSetting, getSetting, setSetting } from "./settings.ts";

/**
 * Game database lookups: whether they are on, and the provider to use.
 * Keeps one provider per saved key so its token is reused. Turning lookups off
 * or deleting the key also stops work that already has a provider (an import,
 * a Discover refresh): "off" means nothing more goes to IGDB.
 */
export class Lookups {
  private cached: { key: string; provider: IgdbProvider } | null = null;
  /** Aborted, then replaced, when lookups can't be used any more. Every provider made meanwhile listens to it. */
  private off = new AbortController();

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
    const { off } = this;
    const [creds, lookups] = await Promise.all([getSetting(this.db, "igdb"), getSetting(this.db, "lookups")]);
    // Turned off while reading: what was read may be from before that.
    if (off !== this.off) return this.provider();
    if (!creds || lookups?.enabled === false) return null;
    return this.providerFor(creds);
  }

  /** The provider, for requests that can't do without it: a 409 when lookups are off or no key is saved. */
  async requireProvider(): Promise<GameProvider> {
    const provider = await this.provider();
    if (!provider) throw new LookupsOffError();
    return provider;
  }

  /** Checks the key with Twitch, then saves it. Throws ProviderError if refused. */
  async saveCredentials(creds: IgdbCredentials): Promise<void> {
    const { off } = this;
    const provider = this.newProvider(creds);
    await provider.verify();
    await setSetting(this.db, "igdb", creds);
    if (off === this.off) this.cached = { key: keyOf(creds), provider };
  }

  async clearCredentials(): Promise<void> {
    await deleteSetting(this.db, "igdb");
    this.stopAll();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await setSetting(this.db, "lookups", { enabled });
    if (!enabled) this.stopAll();
  }

  private stopAll(): void {
    this.off.abort();
    this.off = new AbortController();
    this.cached = null;
  }

  private newProvider(creds: IgdbCredentials): IgdbProvider {
    return new IgdbProvider(creds, this.fetchImpl, this.minIntervalMs, this.off.signal);
  }

  private providerFor(creds: IgdbCredentials): IgdbProvider {
    const key = keyOf(creds);
    if (this.cached?.key !== key) this.cached = { key, provider: this.newProvider(creds) };
    return this.cached.provider;
  }
}

const keyOf = (c: IgdbCredentials) => `${c.clientId}\n${c.clientSecret}`;
