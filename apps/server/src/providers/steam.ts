import { type SteamKey, z } from "@zeta/shared";
import { parseJson } from "../json.ts";
import { log } from "../log.ts";
import { ProviderError, reaching } from "./types.ts";

const OWNED_GAMES_URL = "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/";
const TIMEOUT_MS = 30_000;

/**
 * What to try when Steam's answer has no games. A key made by the same account
 * should see a private profile too, so Public is a fallback, not a must.
 */
export const NO_GAMES_HELP =
  "Check that the API key and the SteamID are from the same Steam account. If they are, set Game details to Public in Steam's privacy settings, then try again.";

/** A game in my Steam library. */
export interface SteamOwnedGame {
  appId: number;
  /** Null when Steam leaves it out. */
  title: string | null;
  /** Total playtime in minutes. */
  minutes: number;
  /** When I last played it, or null when Steam doesn't say. */
  lastPlayedAt: Date | null;
}

/** What Steam says I own. */
export interface SteamLibrary {
  games: SteamOwnedGame[];
  /** One per game in the answer that ZETA couldn't read: its app id, or null when that didn't fit either. Not in `games`. */
  unreadable: (number | null)[];
}

/** Steam's answer, checked as it arrives. A game that doesn't fit is skipped and counted. */
const rawOwnedGames = z.object({
  response: z
    .object({
      game_count: z.number().optional(),
      games: z.array(z.unknown()).optional(),
    })
    .optional(),
});

const appId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** What is left of a game that doesn't fit: enough to name it. */
const rawAppId = z.object({ appid: appId });

const rawOwnedGame = z.object({
  appid: appId,
  name: z.string().trim().min(1).nullable().catch(null),
  playtime_forever: z.number().optional(),
  /** Unix seconds. 0 = never. Steam only sends it to the profile's owner. */
  rtime_last_played: z.number().int().optional().catch(undefined),
});

/** Before Steam existed (it answers 0 or a day in 1970 for "unknown"). */
const TOO_OLD = Date.UTC(2003, 0, 1) / 1000;
const lastPlayed = (seconds: number | undefined) => (seconds && seconds > TOO_OLD ? new Date(seconds * 1000) : null);

/**
 * The official Steam Web API, with my own key. Only called when Steam import
 * is switched on: when I save the key, start an import, or for playtime sync and auto-import. The key goes in the query string
 * (Steam's API requires it), so URLs are never logged.
 */
export async function steamOwnedGames(key: SteamKey, fetchImpl: typeof fetch = fetch): Promise<SteamLibrary> {
  const url = new URL(OWNED_GAMES_URL);
  url.search = new URLSearchParams({
    key: key.apiKey,
    steamid: key.steamId,
    include_appinfo: "1",
    include_played_free_games: "1",
    // Else Steam silently leaves out new and small games ("Steam is learning about this game", "Profile Features Limited").
    // Not in Valve's docs, but it is in the API's own parameter list:
    // https://github.com/SteamTracking/SteamTracking/blob/7e3842e11b61393018e21febde0902b8c56c8a01/API/IPlayerService.json
    skip_unvetted_apps: "false",
    format: "json",
  }).toString();

  const asked = Date.now();
  log.debug("Asking Steam for my games");
  const res = await reaching("Steam", () => fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } }));
  if (res.status === 401 || res.status === 403) throw new ProviderError("Steam refused the API key", true);
  if (res.status === 400) throw new ProviderError("Steam didn't accept that SteamID", true);
  if (res.status === 429) throw new ProviderError("Steam is limiting requests from your network. Wait a while, then try again.");
  if (!res.ok) throw new ProviderError(`Steam request failed (${res.status})`);

  const body = parseAnswer(await reaching("Steam", () => res.text()));
  const ms = Date.now() - asked;
  const unreadable: SteamLibrary["unreadable"] = [];
  const games = (body.response?.games ?? []).flatMap((item) => {
    const g = rawOwnedGame.safeParse(item);
    if (!g.success) {
      unreadable.push(rawAppId.safeParse(item).data?.appid ?? null);
      return [];
    }
    const { appid, name, playtime_forever, rtime_last_played } = g.data;
    return [{ appId: appid, title: name, minutes: Math.max(0, Math.round(playtime_forever ?? 0)), lastPlayedAt: lastPlayed(rtime_last_played) }];
  });
  log.info({ games: body.response?.game_count ?? null, unreadable: unreadable.length, ms }, "Steam answered");
  // A private profile answers 200 with an empty response.
  if (!body.response || body.response.game_count === undefined) {
    throw new ProviderError(`Steam sent no games. ${NO_GAMES_HELP}`);
  }
  return { games, unreadable };
}

/** Steam's answer. One that isn't JSON (an error page) isn't about my privacy settings, so it says so. */
function parseAnswer(text: string): z.infer<typeof rawOwnedGames> {
  const json = parseJson(text);
  if (json === undefined) throw new ProviderError("Steam sent an answer ZETA can't read. Try again later.");
  const parsed = rawOwnedGames.safeParse(json);
  return parsed.success ? parsed.data : {};
}
