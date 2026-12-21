# Import your Playnite library

[Playnite](https://playnite.link) gathers your games from Steam, Epic, GOG, Xbox, PlayStation, itch.io and more. ZETA can import that whole library from a file, so it covers stores ZETA can't reach on its own. The file never leaves your network: you export it on your PC and upload it to your ZETA server.

Playnite can't export a library by itself, so you need one free add-on first.

## 1. Install the export add-on

Use **Library Exporter Advanced** (by darklinkpower). It is in Playnite's add-on browser and writes a CSV file.

1. In Playnite, open the main menu (the Playnite logo, top left) and choose **Add-ons…**.
2. Go to **Browse → Generic**, search for **Library Exporter Advanced**, and click **Install**.
3. Restart Playnite when it asks.

## 2. Choose what to export

1. Open the main menu → **Add-ons…** → **Extensions settings** → **Generic** → **Library Exporter Advanced**.
2. Under the fields to export, tick:
   - **Platforms**
   - **Sources** (the store or launcher: Steam, Epic, GOG…)
   - **Completion Status**
   - **Time Played**
   - **Last Played**
   - **Game Id** (lets ZETA link Steam games exactly)
   - Optional: **Release Date**, **User Score**, **Notes**
3. Click **Save**.

Name is always exported.

Library Exporter Advanced names the columns in Playnite's language. ZETA reads the English names, so set Playnite to English (Settings → General → Language) before you export.

## 3. Export

1. Open the main menu → **Extensions** → **Library Exporter Advanced** → **Open export window**.
2. Choose **Export all games** (or only filtered or selected games).
3. Save the `.csv` file.

## 4. Import into ZETA

1. In ZETA, go to **Settings → Import games**.
2. Under **From a file**, pick **Playnite (JSON or CSV)** and choose the file.
3. Click **Upload and match**.
4. Review the matches. You can change any match, skip games, select games and set their status in bulk. Then click **Import**.

## What ZETA reads

| Playnite | In ZETA |
| --- | --- |
| Name | Title (matched to IGDB when lookups are on) |
| Platforms | Platform (the first one) |
| Sources | Store |
| Completion Status | Status: Not Played and Plan to Play → Backlog, Playing → Playing, On Hold → Paused, Beaten and Completed → Completed, Abandoned → Dropped, Played → Backlog (it only means started at some point; change it in bulk on the review screen if you like) |
| Time Played | Steam games: Steam playtime. Others: earlier playtime (hours from before ZETA, not a play session), counted up to Last Played, only if the game has no play log or earlier playtime yet |
| Game Id (for Steam games) | Steam link, so a later Steam import merges into the same game |
| Release Date | Year, to tell remakes apart |
| User Score | Rating |
| Notes | Notes |

The same duplicate rules apply as for every import: a game already in your library is merged (its status, notes, rating and play log stay as they are, and only empty fields are filled), and anything ZETA isn't sure about goes to "Needs a look". Nothing is added until you click **Import**.

Dates in Playnite's CSV use your Windows date format. Dates with dots (05.12.2024) are read as day.month.year. For slashes, ZETA looks at the whole file: if any date starts with a number over 12, every date is read as day/month/year, otherwise as month/day/year (US).

## Another option: JSON with playnite-json

ZETA also reads the JSON file written by the [playnite-json](https://github.com/zachvlat/playnite-json) add-on (`games_export.json` in your Playnite folder). It has no published release, so you build it from source, and it has no completion status, so every game comes in as Backlog. Use the CSV route above unless you already use playnite-json.

## Troubleshooting

- **"No title column found"**: pick **Playnite** as the file type, and make sure the file has a header row with "Name". If the headers are in another language, switch Playnite to English and export again.
- **Every game is in "Not found"**: game lookups are off or have no IGDB key. Games can still be added by hand, or turn lookups on in Settings → Game database and import again.
- **Wrong times**: Playnite saves time played in seconds. If you edited the CSV in a spreadsheet, keep that column as plain numbers.
