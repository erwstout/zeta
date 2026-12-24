import { type SteamKey, z } from "@zeta/shared";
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
  /** Games in the answer that ZETA couldn't read, so they aren't in `games`. */
  unreadable: number;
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

const rawOwnedGame = z.object({
  appid: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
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
 * is switched on: when I save the key, start an import, or sync playtime. The key goes in the query string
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
    // Not in Valve's docs, but it is in the API's own parameter list.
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
  log.info({ games: body.response?.game_count ?? null, ms: Date.now() - asked }, "Steam answered");
  // A private profile answers 200 with an empty response.
  if (!body.response || body.response.game_count === undefined) {
    throw new ProviderError(`Steam sent no games. ${NO_GAMES_HELP}`);
  }
  const sent = body.response.games ?? [];
  const games = sent.flatMap((item) => {
    const g = rawOwnedGame.safeParse(item);
    if (!g.success) return [];
    const { appid, name, playtime_forever, rtime_last_played } = g.data;
    return [{ appId: appid, title: name, minutes: Math.max(0, Math.round(playtime_forever ?? 0)), lastPlayedAt: lastPlayed(rtime_last_played) }];
  });
  return { games, unreadable: sent.length - games.length };
}

/** Steam's answer. One that isn't JSON (an error page) isn't about my privacy settings, so it says so. */
function parseAnswer(text: string): z.infer<typeof rawOwnedGames> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ProviderError("Steam sent an answer ZETA can't read. Try again later.");
  }
  const parsed = rawOwnedGames.safeParse(json);
  return parsed.success ? parsed.data : {};
}
