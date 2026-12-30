import { eq, isNotNull, sql } from "drizzle-orm";
import { localIsoDate, NEW_GAMES_LABEL, STEAM_SYNC_HOURS, type SteamKey, type SteamStatus } from "@zeta/shared";
import type { Conn, Db } from "./db/client.ts";
import { games, importJobs, libraryEntries } from "./db/schema.ts";
import { AppError, errorMessage } from "./errors.ts";
import { log } from "./log.ts";
import { NO_GAMES_HELP, type SteamLibrary, type SteamOwnedGame, steamOwnedGames } from "./providers/steam.ts";
import { addSteamPlay, applyToEntry, startsWhenPlayed } from "./sessions.ts";
import { repeat } from "./schedule.ts";
import { deleteSetting, getSetting, isOn, type SteamAutoImportState, setSetting } from "./settings.ts";
import { HOUR, MINUTE } from "./time.ts";

const SYNC_EVERY = STEAM_SYNC_HOURS * HOUR;
const RETRY_AFTER_ERROR = HOUR;
/** How often the schedule looks whether a sync is due. Costs no request. */
const CHECK_EVERY = 10 * MINUTE;

/** isNewGamesReview, for a query. */
export const newGamesReview = sql`(${importJobs.source} = 'steam' and ${importJobs.label} is ${NEW_GAMES_LABEL} and ${importJobs.status} = 'review')`;

/** What came of adding new games: why some are left for the next check, or "busy" when another import is running. */
export type NewGamesOutcome = { problem: string | null } | "busy";

/** When a game was played, never later than now. Now, when Steam doesn't say. */
const playedAt = (at: Date | null) => (at && at.getTime() < Date.now() ? at : new Date());

/**
 * Steam settings (import on/off, key), the playtime sync and auto-import.
 *
 * With either on, my library is read from Steam every few hours, in one request for both.
 *
 * The sync takes my hours from it, for games already
 * linked to a Steam app. New hours go in the play log on the day Steam says the
 * game was last played, and move a backlog, paused or wishlist game to Playing.
 * While sync is on, Steam's total counts as the game's playtime (see
 * playedMinutes). It never adds games.
 *
 * Auto-import adds games I didn't own when it was turned on (see Imports.addNewSteamGames).
 */
export class Steam {
  private readonly db: Db;
  private readonly fetchImpl: typeof fetch;
  private syncing: Promise<void> | null = null;
  private stopSchedule: (() => void) | null = null;
  /** Imports the games of an account that auto-import hasn't seen. Set by Imports, which needs this class itself. */
  addNewGames: ((steamId: string, owned: SteamOwnedGame[]) => Promise<NewGamesOutcome>) | null = null;

  constructor(db: Db, fetchImpl: typeof fetch = fetch) {
    this.db = db;
    this.fetchImpl = fetchImpl;
  }

  async status(): Promise<SteamStatus> {
    const [key, enabled, sync, state, autoImport, autoState, review] = await Promise.all([
      getSetting(this.db, "steam"),
      isOn(this.db, "steamEnabled"),
      isOn(this.db, "steamSync"),
      getSetting(this.db, "steamSyncState"),
      isOn(this.db, "steamAutoImport"),
      getSetting(this.db, "steamAutoImportState"),
      this.waitingForReview(),
    ]);
    return {
      enabled,
      configured: !!key,
      steamId: key?.steamId ?? null,
      sync: { enabled: sync, syncedAt: state?.synced?.at ?? null, error: state?.error ?? null, moved: state?.moved ?? null },
      autoImport: { enabled: autoImport, checkedAt: autoState?.checkedAt ?? null, error: autoState?.error ?? null, added: autoState?.added ?? null, review },
    };
  }

  /** New games auto-import wasn't sure about. */
  private async waitingForReview(): Promise<SteamStatus["autoImport"]["review"]> {
    const jobs = await this.db.select({ id: importJobs.id, games: importJobs.progressTotal }).from(importJobs).where(newGamesReview).all();
    const [job, another] = jobs;
    return job ? { games: jobs.reduce((sum, j) => sum + j.games, 0), jobId: another ? null : job.id } : null;
  }

  /** Off also removes the saved key and turns sync and auto-import off: off means nothing of Steam's is kept. */
  async setEnabled(enabled: boolean): Promise<SteamStatus> {
    await this.db.transaction(async (tx) => {
      await setSetting(tx, "steamEnabled", { enabled });
      if (enabled) return;
      await deleteSetting(tx, "steam");
      await forgetSync(tx);
      await forgetAutoImport(tx);
    });
    return this.status();
  }

  /**
   * Checks the key and SteamID with Steam, then saves them. Only while Steam
   * import is on. With sync or auto-import on, it checks at once: an old key's error clears,
   * and another account catches up.
   */
  async saveKey(key: SteamKey): Promise<SteamStatus> {
    const requireEnabled = async (db: Conn) => {
      if (!(await isOn(db, "steamEnabled"))) throw new AppError("Turn on Steam import first", 409);
    };
    await requireEnabled(this.db);
    await this.ownedGames(key);
    await this.db.transaction(async (tx) => {
      // Turned off while Steam was answering: then no key is kept.
      await requireEnabled(tx);
      await setSetting(tx, "steam", key);
    });
    if (!(await this.checksOn())) return this.status();
    // A sync still running has the old key.
    await this.syncing?.catch(() => {});
    return this.syncNow();
  }

  /** Also turns sync and auto-import off: a key added later doesn't start them again on its own. */
  async clearKey(): Promise<SteamStatus> {
    await this.db.transaction(async (tx) => {
      await deleteSetting(tx, "steam");
      await forgetSync(tx);
      await forgetAutoImport(tx);
    });
    return this.status();
  }

  /** The saved key, while Steam import is on. */
  async requireKey(db: Conn = this.db): Promise<SteamKey> {
    const [on, key] = await Promise.all([isOn(db, "steamEnabled"), getSetting(db, "steam")]);
    if (!on) throw new AppError("Steam import is off. Turn it on in Settings.", 409);
    if (!key) throw new AppError("Add your Steam key and SteamID in Settings first", 409);
    return key;
  }

  ownedGames(key: SteamKey): Promise<SteamLibrary> {
    return steamOwnedGames(key, this.fetchImpl);
  }

  // ── Playtime sync and auto-import ─────────────────────────────────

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

  /** Turning it on notes what I own now; only games that turn up later are added. Turning it off forgets that. */
  async setAutoImport(enabled: boolean): Promise<SteamStatus> {
    if (!enabled) {
      await this.db.transaction((tx) => forgetAutoImport(tx));
      return this.status();
    }
    await this.db.transaction(async (tx) => {
      await this.requireKey(tx);
      await setSetting(tx, "steamAutoImport", { enabled });
    });
    // A check still running may be past the point where it would look for new games.
    await this.syncing?.catch(() => {});
    return this.syncNow();
  }

  private async checksOn(): Promise<boolean> {
    const [sync, autoImport] = await Promise.all([isOn(this.db, "steamSync"), isOn(this.db, "steamAutoImport")]);
    return sync || autoImport;
  }

  /** Does what is on now, or joins the check already running. A failure is in the status, not thrown. */
  async syncNow(): Promise<SteamStatus> {
    const key = await this.requireKey();
    if (!(await this.checksOn())) throw new AppError("Turn on playtime sync or auto-import first", 409);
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

  /** Checks when there's a key, and the last try of sync or auto-import, whichever is on, is long enough ago. */
  async syncIfDue(): Promise<void> {
    const [enabled, key, sync, syncState, autoImport, autoState] = await Promise.all([
      isOn(this.db, "steamEnabled"),
      getSetting(this.db, "steam"),
      isOn(this.db, "steamSync"),
      getSetting(this.db, "steamSyncState"),
      isOn(this.db, "steamAutoImport"),
      getSetting(this.db, "steamAutoImportState"),
    ]);
    if (!enabled || !key) return;
    const due = (triedAt: string | undefined, soon: boolean) => !triedAt || Date.now() - Date.parse(triedAt) >= (soon ? RETRY_AFTER_ERROR : SYNC_EVERY);
    const syncDue = sync && due(syncState?.triedAt, !!syncState?.error);
    if (!syncDue && !(autoImport && due(autoState?.triedAt, !!autoState?.retrySoon))) return;
    await this.sync(key);
  }

  private sync(key: SteamKey): Promise<void> {
    this.syncing ??= this.run(key).finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async run(key: SteamKey): Promise<void> {
    let library: SteamLibrary = { games: [], unreadable: [] };
    let error: string | null = null;
    try {
      library = await this.ownedGames(key);
    } catch (err) {
      error = errorMessage(err);
      log.warn(`Steam sync failed: ${error}`);
    }
    // First: a game added now has its hours noted below, so the next ones count as new play.
    await this.autoImport(key, library, error);
    const at = new Date().toISOString();
    await this.db.transaction(async (tx) => {
      // Turned off, or the account changed, while Steam was answering: drop the answer.
      const [on, current] = await Promise.all([isOn(tx, "steamSync"), getSetting(tx, "steam")]);
      if (!on || current?.steamId !== key.steamId) return;
      const last = await getSetting(tx, "steamSyncState");
      if (error) {
        await setSetting(tx, "steamSyncState", { triedAt: at, error, synced: last?.synced ?? null, moved: last?.moved ?? null });
        return;
      }
      // The first sync of an account only catches up: hours from before it say nothing about what I play now.
      const catchUp = last?.synced?.steamId !== key.steamId;
      const titles = await updateHours(tx, library.games, catchUp);
      if (titles.length) log.info(`Steam sync moved ${titles.length} game(s) to Playing`);
      await setSetting(tx, "steamSyncState", {
        triedAt: at,
        error: null,
        synced: { at, steamId: key.steamId },
        moved: titles.length ? { at, titles } : (last?.moved ?? null),
      });
    });
  }

  /**
   * Adds the games that are new, when auto-import is on. `failed`: why Steam didn't answer, if it didn't.
   * The first answer for an account only notes what's in it. Never throws: the playtime sync goes on.
   */
  private async autoImport(key: SteamKey, { games: owned, unreadable }: SteamLibrary, failed: string | null): Promise<void> {
    if (!(await isOn(this.db, "steamAutoImport"))) return;
    const first = !(await seenSteamGames(this.db, key.steamId));
    let error = failed;
    let retrySoon = !!failed;
    // Noting an empty library would make every game new if Steam only hid them for now.
    if (!error && first && !owned.length) {
      error = unreadable.length ? "Steam didn't send enough about your games to know which are new" : `Steam sent no games. ${NO_GAMES_HELP}`;
      retrySoon = true;
    }
    if (!error && !first) {
      try {
        if (!this.addNewGames) throw new Error("Nothing was set up to add games with");
        const outcome = await this.addNewGames(key.steamId, owned);
        // Nothing is saved, so this stays due and the schedule soon looks again.
        if (outcome === "busy") return;
        error = outcome.problem;
      } catch (err) {
        error = errorMessage(err);
        retrySoon = true;
        log.warn(`Steam auto-import failed: ${error}`);
      }
    }
    const at = new Date().toISOString();
    await this.db.transaction(async (tx) => {
      const [on, current, last] = await Promise.all([isOn(tx, "steamAutoImport"), getSetting(tx, "steam"), getSetting(tx, "steamAutoImportState")]);
      // Turned off, or the account changed, meanwhile: drop the answer.
      if (!on || current?.steamId !== key.steamId) return;
      const state: SteamAutoImportState = { seen: null, added: null, checkedAt: null, ...last, triedAt: at, error, retrySoon };
      if (!error) state.checkedAt = at;
      if (!error && first) {
        state.seen = { steamId: key.steamId, appIds: [...owned.map((g) => g.appId), ...unreadable.filter((id) => id !== null)] };
      }
      await setSetting(tx, "steamAutoImportState", state);
    });
  }
}

async function forgetAutoImport(tx: Conn): Promise<void> {
  await deleteSetting(tx, "steamAutoImport");
  await deleteSetting(tx, "steamAutoImportState");
}

/** The Steam apps auto-import is done with, or null when it's off, for another account, or hasn't noted this one's games yet. */
export async function seenSteamGames(db: Conn, steamId: string): Promise<Set<number> | null> {
  const [on, key, state] = await Promise.all([isOn(db, "steamAutoImport"), getSetting(db, "steam"), getSetting(db, "steamAutoImportState")]);
  return on && key?.steamId === steamId && state?.seen?.steamId === steamId ? new Set(state.seen.appIds) : null;
}

/** Marks Steam apps as done with, so auto-import never adds them (again). `added`: what it just added. */
export async function rememberSteamGames(tx: Conn, steamId: string, appIds: number[], added: SteamAutoImportState["added"] = null): Promise<void> {
  const [seen, state] = await Promise.all([seenSteamGames(tx, steamId), getSetting(tx, "steamAutoImportState")]);
  if (!seen || !state) return;
  for (const id of appIds) seen.add(id);
  await setSetting(tx, "steamAutoImportState", { ...state, seen: { steamId, appIds: [...seen] }, added: added ?? state.added });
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
    await applyToEntry(tx, entry.id, day, { finished: false, start, newDay: true });
    if (start) moved.push(entry.title);
  }
  return moved;
}
