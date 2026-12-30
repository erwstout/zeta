# Importing games

Go to Settings → **Import games**. ZETA matches every game to your library and, with [game lookups](game-lookups.md) on, to IGDB. Then it shows you the matches.

- **You decide:** nothing is added until you confirm.
- **No duplicates:** a game you already have is merged. Its status, notes, rating and play log stay, only empty fields are filled, and its Steam link and playtime are added.

| From | What you need |
| --- | --- |
| [CSV or Backloggd](#csv) | A file with a title column |
| [Playnite](import-playnite.md) | A free Playnite add-on. Brings in Epic, GOG, Xbox and other stores |
| [Steam](#steam) | Your own Steam key |

## CSV

Only a “Title” or “Game” column is needed. ZETA also reads status, rating, platform, store, year, notes, dates and Steam app id when they are there. A file can have up to 5,000 games and 5 MB.

Backloggd has no export of its own. CSVs from export tools work as they are: pick **Backloggd (CSV)** as the file type.

## Steam

Steam import is off by default, because Steam sees the request.

1. Turn on Settings → Steam → **Steam import**.
2. Add your [Steam Web API key](https://steamcommunity.com/dev/apikey) and your SteamID64 (the 17-digit number in your profile link). Both must be from the same Steam account.
3. Press **Import library**, then **Import from Steam**.

No games or hours? Set **Game details** to Public in Steam's privacy settings.

Turning Steam import off also removes the saved key.

## Steam playtime sync

Sync keeps the hours of games you have linked to Steam up to date. An import links them. Turn it on at Settings → Steam → **Sync playtime**. It's off by default and never adds games ([auto-import](#steam-auto-import) does).

Every 6 hours it:

- counts your Steam hours as the game's playtime
- adds new play to your play log, on the day you last played, marked “From Steam”
- moves a backlog, paused or wishlist game to Playing

Good to know:

- **Status:** a status you pick after playing is kept. Completed and dropped games never move.
- **First sync:** it only catches up the hours. They have no day, so they count in the all-time stats but not in a year's or in “this week”.
- **Your own hours:** if you also entered hours yourself, ZETA shows whichever total is more. If you log a session for the same game and day, the longer one counts.
- **Time zone:** check Settings → Time zone. If it's wrong, evening play can land on the next day and count twice.
- **Wrong SteamID?** Fix it, then turn sync off and on to read the hours again.
- **Turning it off** takes Steam's total out of your playtime again. What is in the play log stays.

## Steam auto-import

Auto-import adds games you buy on Steam to your backlog by itself. Turn it on at Settings → Steam → **Auto-import new games**. It's off by default.

Every 6 hours it looks for games that weren't in your Steam library before:

- a game IGDB knows by its Steam id is added, or merged if you already have it
- the rest, such as games matched only by title, wait under Settings → Steam until you **Review** them. With [game lookups](game-lookups.md) off, that is every game you don't have yet

Good to know:

- **Games you already own** when you turn it on aren't added. Use **Import library** for those.
- **Deleted or skipped games** don't come back by themselves. Import library still finds them.
- **Free games** count once you've played them, as Steam lists them in your library then.
- **Turning it off and on** starts over from what you own at that moment.
- **A game on your wishlist** is merged and stays on your wishlist. Playtime sync moves it to Playing once you play it.
