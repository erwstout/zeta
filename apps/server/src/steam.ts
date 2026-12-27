import { eq, isNotNull } from "drizzle-orm";
import { localIsoDate, STEAM_SYNC_HOURS, type SteamKey, type SteamStatus } from "@zeta/shared";
import type { Conn, Db } from "./db/client.ts";
import { games, libraryEntries } from "./db/schema.ts";
import { AppError, errorMessage } from "./errors.ts";
import { log } from "./log.ts";
import { type SteamLibrary, type SteamOwnedGame, steamOwnedGames } from "./providers/steam.ts";
import { addSteamPlay, applyToEntry, startsWhenPlayed } from "./sessions.ts";
import { repeat } from "./schedule.ts";
import { deleteSetting, getSetting, setSetting } from "./settings.ts";
import { HOUR, MINUTE } from "./time.ts";

const SYNC_EVERY = STEAM_SYNC_HOURS * HOUR;
const RETRY_AFTER_ERROR = HOUR;
/** How often the schedule looks whether a sync is due. Costs no request. */
const CHECK_EVERY = 10 * MINUTE;

/** When a game was played, never later than now. Now, when Steam doesn't say. */
const playedAt = (at: Date | null) => (at && at.getTime() < Date.now() ? at : new Date());

/**
 * Steam settings (import on/off, key) and the playtime sync.
 *
 * The sync reads my hours from Steam every few hours, for games already
 * linked to a Steam app. New hours go in the play log on the day Steam says the
 * game was last played, and move a backlog, paused or wishlist game to Playing.
 * While sync is on, Steam's total counts as the game's playtime (see
 * playedMinutes). It never adds games: Import does, with a review.
 */
export class Steam {
  private readonly db: Db;
  private readonly fetchImpl: typeof fetch;
  private syncing: Promise<void> | null = null;
  private stopSchedule: (() => void) | null = null;

  constructor(db: Db, fetchImpl: typeof fetch = fetch) {
    this.db = db;
    this.fetchImpl = fetchImpl;
  }

  async status(): Promise<SteamStatus> {
    const [key, enabled, sync, state] = await Promise.all([
      getSetting(this.db, "steam"),
      getSetting(this.db, "steamEnabled"),
      getSetting(this.db, "steamSync"),
      getSetting(this.db, "steamSyncState"),
    ]);
    return {
      enabled: enabled?.enabled ?? false,
      configured: !!key,
      steamId: key?.steamId ?? null,
      sync: { enabled: sync?.enabled ?? false, syncedAt: state?.synced?.at ?? null, error: state?.error ?? null, moved: state?.moved ?? null },
    };
  }

  /** Off also removes the saved key and turns sync off: off means nothing of Steam's is kept. */
  async setEnabled(enabled: boolean): Promise<SteamStatus> {
    await this.db.transaction(async (tx) => {
      await setSetting(tx, "steamEnabled", { enabled });
      if (enabled) return;
      await deleteSetting(tx, "steam");
      await forgetSync(tx);
    });
    return this.status();
  }

  /**
   * Checks the key and SteamID with Steam, then saves them. Only while Steam
   * import is on. With sync on, it syncs at once: an old key's error clears,
   * and another account catches up.
   */
  async saveKey(key: SteamKey): Promise<SteamStatus> {
    const requireEnabled = async (db: Conn) => {
      if (!(await getSetting(db, "steamEnabled"))?.enabled) throw new AppError("Turn on Steam import first", 409);
    };
    await requireEnabled(this.db);
    await this.ownedGames(key);
    await this.db.transaction(async (tx) => {
      // Turned off while Steam was answering: then no key is kept.
      await requireEnabled(tx);
      await setSetting(tx, "steam", key);
    });
    if (!(await this.status()).sync.enabled) return this.status();
    // A sync still running has the old key.
    await this.syncing?.catch(() => {});
    return this.syncNow();
  }

  /** Also turns sync off: a key added later doesn't start it again on its own. */
  async clearKey(): Promise<SteamStatus> {
    await this.db.transaction(async (tx) => {
      await deleteSetting(tx, "steam");
      await forgetSync(tx);
    });
    return this.status();
  }

  /** The saved key, while Steam import is on. */
  async requireKey(db: Conn = this.db): Promise<SteamKey> {
    const [on, key] = await Promise.all([getSetting(db, "steamEnabled"), getSetting(db, "steam")]);
    if (!on?.enabled) throw new AppError("Steam import is off. Turn it on in Settings.", 409);
    if (!key) throw new AppError("Add your Steam key and SteamID in Settings first", 409);
    return key;
  }

  ownedGames(key: SteamKey): Promise<SteamLibrary> {
    return steamOwnedGames(key, this.fetchImpl);
  }

  // ── Playtime sync ─────────────────────────────────────────────────

  /** Turning it on syncs at once. Turning it off forgets what past syncs did. */
  async setSync(enabled: boolean): Promise<SteamStatus> {
    if (!enabled) {
      await this.db.transaction((tx) => forgetSync(tx));
      return this.status();
    }
    await this.db.transaction(async (tx) => {
      // In the transaction: a key deleted meanwhile must not leave sync on for the next one.
      await this.requireKey(tx);
      await setSetting(tx, "steamSync", { enabled });
    });
    return this.syncNow();
  }

  /** Syncs now, or joins the sync already running. A failure is in the status, not thrown. */
  async syncNow(): Promise<SteamStatus> {
    const key = await this.requireKey();
    if (!(await this.status()).sync.enabled) throw new AppError("Turn on playtime sync first", 409);
    await this.sync(key);
    return this.status();
  }

  startSchedule(): void {
    this.stopSchedule = repeat("Steam sync", CHECK_EVERY, () => this.syncIfDue());
  }

  stop(): void {
    this.stopSchedule?.();
    this.stopSchedule = null;
  }

  /** Syncs when it's on, has a key, and the last try is long enough ago. */
  async syncIfDue(): Promise<void> {
    const [status, key, state] = await Promise.all([this.status(), getSetting(this.db, "steam"), getSetting(this.db, "steamSyncState")]);
    if (!status.enabled || !status.sync.enabled || !key) return;
    if (state && Date.now() - Date.parse(state.triedAt) < (state.error ? RETRY_AFTER_ERROR : SYNC_EVERY)) return;
    await this.sync(key);
  }

  private sync(key: SteamKey): Promise<void> {
    this.syncing ??= this.run(key).finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async run(key: SteamKey): Promise<void> {
    let owned: SteamOwnedGame[] = [];
    let error: string | null = null;
    try {
      owned = (await this.ownedGames(key)).games;
    } catch (err) {
      error = errorMessage(err);
      log.warn(`Steam sync failed: ${error}`);
    }
    const at = new Date().toISOString();
    await this.db.transaction(async (tx) => {
      // Turned off, or the account changed, while Steam was answering: drop the answer.
      const [on, current] = await Promise.all([getSetting(tx, "steamSync"), getSetting(tx, "steam")]);
      if (!on?.enabled || current?.steamId !== key.steamId) return;
      const last = await getSetting(tx, "steamSyncState");
      if (error) {
        await setSetting(tx, "steamSyncState", { triedAt: at, error, synced: last?.synced ?? null, moved: last?.moved ?? null });
        return;
      }
      // The first sync of an account only catches up: hours from before it say nothing about what I play now.
      const catchUp = last?.synced?.steamId !== key.steamId;
      const titles = await updateHours(tx, owned, catchUp);
      if (titles.length) log.info(`Steam sync moved ${titles.length} game(s) to Playing`);
      await setSetting(tx, "steamSyncState", {
        triedAt: at,
        error: null,
        synced: { at, steamId: key.steamId },
        moved: titles.length ? { at, titles } : (last?.moved ?? null),
      });
    });
  }
}

async function forgetSync(tx: Conn): Promise<void> {
  await deleteSetting(tx, "steamSync");
  await deleteSetting(tx, "steamSyncState");
}

/**
 * Saves new hours on linked games. Returns the titles moved to Playing.
 *
 * Hours gained since the last sync are new play: they go in the play log, and
 * a game not started yet (or paused) goes to Playing, unless I picked its
 * status after I last played. Hours never go down, as in an import.
 *
 * With `catchUp`, nothing counts as new play, and hours are saved as Steam has
 * them, which clears those of a wrong account. A game missing from the answer
 * keeps its hours, but what the last sync saw is forgotten: counted from there,
 * all its hours would be one day's play if it turns up later.
 */
async function updateHours(tx: Conn, owned: SteamOwnedGame[], catchUp: boolean): Promise<string[]> {
  const byApp = new Map(owned.map((g) => [g.appId, g]));
  // 0 for one game means not played; 0 for all of them more likely means Steam hides playtime.
  const hasHours = owned.some((g) => g.minutes > 0);
  const linked = await tx
    .select({
      id: libraryEntries.id,
      appId: libraryEntries.steamAppId,
      minutes: libraryEntries.steamMinutes,
      synced: libraryEntries.steamSyncedMinutes,
      updatedAt: libraryEntries.updatedAt,
      status: libraryEntries.status,
      statusSetAt: libraryEntries.statusSetAt,
      title: games.title,
    })
    .from(libraryEntries)
    .innerJoin(games, eq(games.id, libraryEntries.gameId))
    .where(isNotNull(libraryEntries.steamAppId))
    .all();
  // Hours alone aren't an edit of mine: keep updatedAt, which "Recently updated" sorts by.
  const saveHours = ({ id, updatedAt }: { id: number; updatedAt: string }, hours: { steamMinutes: number | null; steamSyncedMinutes: number | null }) =>
    tx
      .update(libraryEntries)
      .set({ ...hours, updatedAt })
      .where(eq(libraryEntries.id, id))
      .run();
  const moved: string[] = [];
  for (const entry of linked) {
    const game = entry.appId == null ? undefined : byApp.get(entry.appId);
    if (!game) {
      if (catchUp && entry.synced != null) await saveHours(entry, { steamMinutes: entry.minutes, steamSyncedMinutes: null });
      continue;
    }
    // One low answer from Steam must not lower the hours, or make the next normal
    // one look like new play. A catch-up takes the hours as they are, since another
    // account can have fewer, unless Steam has none for any game.
    const steamMinutes = !catchUp || !hasHours ? Math.max(game.minutes, entry.minutes ?? 0) : game.minutes;
    // With playtime hidden there's nothing to compare the next hours with: they'd all look like new play.
    // Keep what was last seen, or nothing if this is a catch-up.
    const before = catchUp ? null : entry.synced;
    const synced = hasHours ? Math.max(game.minutes, before ?? 0) : before;
    if (steamMinutes !== entry.minutes || synced !== entry.synced) await saveHours(entry, { steamMinutes, steamSyncedMinutes: synced });
    // A game no sync has seen yet has nothing to compare with, so its hours aren't known to be new play.
    if (catchUp || entry.synced == null || game.minutes <= entry.synced) continue;
    const at = playedAt(game.lastPlayedAt);
    const day = localIsoDate(at);
    await addSteamPlay(tx, entry.id, day, game.minutes - entry.synced, at);
    const pickedSince = !!entry.statusSetAt && !!game.lastPlayedAt && game.lastPlayedAt.toISOString() <= entry.statusSetAt;
    const start = startsWhenPlayed(entry.status) && !pickedSince;
    // Also fills in a missing start date, as a session logged by hand does.
    await applyToEntry(tx, entry.id, day, { finished: false, start });
    if (start) moved.push(entry.title);
  }
  return moved;
}
