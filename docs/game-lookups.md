# Game lookups

ZETA can look games up on [IGDB](https://www.igdb.com): search, covers and art, release dates, ratings, time to beat, screenshots and new games for Discover. It's optional and uses your own free key.

## Get a key

1. Register an app at [dev.twitch.tv](https://dev.twitch.tv/console/apps). IGDB belongs to Twitch, so its keys come from there.
2. Copy the app's **Client ID** and **Client Secret**.
3. Paste both in ZETA: Settings → Game database. ZETA checks them with Twitch before saving.

## What IGDB sees

Your server makes every request, never your browser. Your ratings, notes, statuses and play log are never sent.

| When | What IGDB sees |
| --- | --- |
| You search or add a game | What you searched for, and the game you added |
| You import games, or Steam auto-import finds new ones | The titles, and the Steam ids of games from Steam, to match them |
| You open a game's page | That game, for its screenshots, related games and details |
| In the background | Which games are in your library, to keep their details current |
| You use the [Home Assistant sensors](../deploy/home-assistant/DOCS.md#sensors) | The game you're playing, if its saved cover is small, to get a larger one. At most once a day |
| Discover finds new games (daily, once you've rated 5) | The similar games and series of games you've played or rated, and lists that are the same for everyone |
| You hide other versions of your games (Settings → Discover) | The originals, remasters and remakes ZETA looks up for them |

Discover chooses and scores its picks on your server. It downloads its art ahead of time, so IGDB can see which images your server fetched.

ZETA keeps the art it downloads: see [Data folder](configuration.md#data-folder).

## Fully offline

Turn off Settings → Game database → Game lookups. ZETA then asks IGDB for nothing. You can still add games by hand, with your own covers, and the art and details already saved in your library stay.
