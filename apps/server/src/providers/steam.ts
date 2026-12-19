import type { SteamKey } from "@zeta/shared";
import { ProviderError } from "./types.ts";

const OWNED_GAMES_URL = "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/";
const TIMEOUT_MS = 30_000;

/** A game in my Steam library. */
export interface SteamOwnedGame {
  appId: number;
  title: string;
  /** Total playtime in minutes. */
  minutes: number;
}

interface RawOwnedGames {
  response?: { game_count?: number; games?: { appid?: number; name?: string; playtime_forever?: number }[] };
}

/**
 * The official Steam Web API, with my own key. Only called when Steam import
 * is switched on and I start an import. The key goes in the query string
 * (Steam's API requires it), so URLs are never logged.
 */
export async function steamOwnedGames(key: SteamKey, fetchImpl: typeof fetch = fetch): Promise<SteamOwnedGame[]> {
  const url = new URL(OWNED_GAMES_URL);
  url.search = new URLSearchParams({
    key: key.apiKey,
    steamid: key.steamId,
    include_appinfo: "1",
    include_played_free_games: "1",
    format: "json",
  }).toString();

  let res: Response;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } });
  } catch (err) {
    throw new ProviderError(`Can't reach Steam: ${(err as Error).message}`);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError("Steam refused the API key", true);
  if (res.status === 400) throw new ProviderError("Steam didn't accept that SteamID", true);
  if (!res.ok) throw new ProviderError(`Steam request failed (${res.status})`);

  const body = (await res.json().catch(() => ({}))) as RawOwnedGames;
  // A private profile answers 200 with an empty response.
  if (!body.response || body.response.game_count === undefined) {
    throw new ProviderError("Steam sent no games. In Steam, set Privacy → Game details to Public, then try again.");
  }
  return (body.response.games ?? [])
    .filter((g): g is { appid: number; name: string; playtime_forever?: number } => Number.isSafeInteger(g.appid) && !!g.name?.trim())
    .map((g) => ({ appId: g.appid, title: g.name.trim(), minutes: Math.max(0, Math.round(g.playtime_forever ?? 0)) }));
}
