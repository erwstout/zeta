# @zeta/site

ZETA's marketing site: one static page (Vite, no framework) on GitHub Pages. [`pages.yml`](../../.github/workflows/pages.yml) publishes it when it changes on `main`.

```sh
pnpm --filter "@zeta/site..." build   # @zeta/ui first (colors and fonts), then the site
pnpm --filter @zeta/site dev
```

Commit changes as `docs(site): …` so they don't release a new version of the app.

**Custom domain:** set it in the repo's Settings → Pages, then run the Site workflow again so the share links use it. Asset paths are relative, so nothing else changes.

## Themes

The "Dress it up" section lists every theme in `packages/ui/src/theme/tokens.ts`, so a new one shows up by itself. The phone in it is a drawing of the app's Home in `index.html`: when Home changes a lot, change it too. A visitor's own theme (`src/customTheme.ts`) is copied in the format the app takes in Settings → Display → Customize.

## Art

The MIT license doesn't cover the images in `src/art`, `src/screens` and `public/og.jpg`. They show game art, cropped and resized.

[Too Much Baggage](https://store.steampowered.com/app/5124540/Too_Much_Baggage/) belongs to Turbo Moth Games. Its creator gave permission to feature it on this site, and that permission doesn't extend to anyone else: remove `too-much-baggage-*` if you reuse the site. The hero is the background of its Steam page and the cover is cropped from a Steam screenshot.

The rest is from open source games, under these licenses:

| Game | Original | By | License |
| --- | --- | --- | --- |
| [0 A.D.](https://play0ad.com) | `pregame/backgrounds/hellenes1-1`, `hellenes1-2` (layered) | Wildfire Games | CC BY-SA 3.0 |
| [Unknown Horizons](https://unknown-horizons.org) | `background/mainmenu/bg_4.png` | Unknown Horizons Team | CC BY-SA 3.0 |
| [The Battle for Wesnoth](https://www.wesnoth.org) | `story/landscape-mountains-04.jpg` | Wesnoth contributors | GPL 2.0+ |
| [FreedroidRPG](https://www.freedroid.org) | `backgrounds/title_wide.jpg` | FreedroidRPG Team | GPL 2.0+ |
| [Warzone 2100](https://wz2100.net) | `texpages/bdrops/backdrop0.png` | Bruce V. Edwards | CC BY-SA 3.0 |
| [Widelands](https://www.widelands.org) | `loadscreens/splash.jpg` | Widelands Development Team | GPL 2.0+ |
| [SuperTuxKart](https://supertuxkart.net) | `tracks/cornfield_crossing/screenshot.jpg` | Jean-Manuel Clémençon | CC BY-SA 4.0 |
| [Flare: Empyrean Campaign](https://flarerpg.org) | `menus/backgrounds/fire_temple.png` | Clint Bellanger and others | CC BY-SA 3.0 |
| [Endless Sky](https://endless-sky.github.io) | `scene/sagittarius a.png` | Maximilian Korber | CC BY-SA 4.0 |

The GPL text is in [`src/art/LICENSE-GPL-2.0.txt`](src/art/LICENSE-GPL-2.0.txt).

The screenshots in `src/screens` are the app with the open source games in its library. `public/og.jpg` uses the 0 A.D. art.

To swap a game, replace its files, then edit [`src/art.ts`](src/art.ts) and this table. Don't add covers from IGDB: they belong to each game's publisher, and an IGDB key doesn't give the right to republish them here.
