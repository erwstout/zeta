import { type SteamKey, z } from "@zeta/shared";
import { errorMessage } from "../errors.ts";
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

/** Steam's answer, checked as it arrives. A game that doesn't fit is skipped. */
const rawOwnedGames = z.object({
  response: z
    .object({
      game_count: z.number().optional(),
      games: z.array(z.unknown()).optional(),
    })
    .optional(),
});

const rawOwnedGame = z.object({
  appid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  name: z.string().trim().min(1),
  playtime_forever: z.number().optional(),
});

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
    throw new ProviderError(`Can't reach Steam: ${errorMessage(err)}`);
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError("Steam refused the API key", true);
  if (res.status === 400) throw new ProviderError("Steam didn't accept that SteamID", true);
  if (!res.ok) throw new ProviderError(`Steam request failed (${res.status})`);

  const parsed = rawOwnedGames.safeParse(await res.json().catch(() => null));
  const body = parsed.success ? parsed.data : {};
  // A private profile answers 200 with an empty response.
  if (!body.response || body.response.game_count === undefined) {
    throw new ProviderError("Steam sent no games. In Steam, set Privacy → Game details to Public, then try again.");
  }
  return (body.response.games ?? []).flatMap((item) => {
    const g = rawOwnedGame.safeParse(item);
    return g.success ? [{ appId: g.data.appid, title: g.data.name, minutes: Math.max(0, Math.round(g.data.playtime_forever ?? 0)) }] : [];
  });
}
