<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wordmark.svg">
    <img src="docs/images/wordmark-on-dark.svg" alt="ZETA" width="240">
  </picture>
</h1>

**A privacy-focused video game backlog tracker that you host yourself.**

[![CI](https://github.com/erwstout/zeta/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/erwstout/zeta/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/erwstout/zeta?color=8B5CF6)](https://github.com/erwstout/zeta/releases)
![Docker](https://img.shields.io/badge/docker-amd64_%7C_arm64-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)

[Website](https://erwstout.github.io/zeta/) · [Install](#install) · [Update](#update) · [Documentation](#documentation) · [Development](#development)

<p>
  <img src="apps/site/src/screens/home.webp" alt="Home: the game you're playing, and what's up next" width="32%">
  <img src="apps/site/src/screens/library.webp" alt="Library: your games as covers" width="32%">
  <img src="apps/site/src/screens/stats.webp" alt="Stats: where your time went" width="32%">
</p>

<sub>The games pictured are open source: [art credits](apps/site/README.md#art).</sub>

## What it does

- **Track your games:** status, rating, notes, platforms, and the stores and formats you own them in.
- **Plan and log:** an ordered Up next queue, and a play log of your sessions.
- **Discover:** a random pick, games you can finish this weekend, and new games based on what you like.
- **Stats:** your playtime by month and year, and what you finished.
- **Import:** from Steam, Playnite (Epic, GOG, Xbox and more), Backloggd-style files or any CSV.
- **Home Assistant:** [sensors](deploy/home-assistant/DOCS.md#sensors) for your game and stats, and [dashboard cards](https://github.com/erwstout/zeta-ha-cards) to show them.
- **Keep your data:** nightly backups, and an export to one file.

## Privacy

There is no account, telemetry or ads, and your library stays on your server. ZETA calls these services, and you control each one:

| Service | When | Default |
| --- | --- | --- |
| [IGDB](docs/game-lookups.md) | Game search, art and details, with your own free key | Nothing is sent until you add a key |
| [Steam](docs/importing.md#steam) | Library import, playtime sync and auto-import of new games | Off |
| [Home Assistant](deploy/home-assistant/DOCS.md#sensors) | Sensors for your dashboards, sent to your own MQTT broker | Off |
| [GitHub](docs/updating.md) | Checking for a new version | Only when you press **Check now** |

## Install

ZETA is one container with one data folder. It runs on amd64 and arm64, including a Raspberry Pi 4 or 5 with a 64-bit OS.

### Docker Compose (recommended)

Save [`docker-compose.yml`](docker-compose.yml) in a folder, then run this in it:

```sh
docker compose up -d
```

### Docker run

```sh
docker run -d --name zeta --restart unless-stopped \
  -p 8080:8080 -v zeta-data:/data \
  ghcr.io/erwstout/zeta:latest
```

### Home Assistant

Needs Home Assistant OS, version 2026.12 or newer.

1. [Add ZETA to your app store](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Ferwstout%2Fzeta). Or do it by hand: Settings → Apps → the app store, then ⋮ → Repositories, and add `https://github.com/erwstout/zeta`.
2. Install ZETA from the list and start it.
3. Press **Open web UI**. Turn on **Show in sidebar** to keep ZETA there. It opens wherever Home Assistant does, also away from home.

[The app's guide](deploy/home-assistant/DOCS.md) covers its options, backups and updates.

### First run

With Docker, open `http://<your-server>:8080`. Setup asks for:

1. **A password.** Optional, but without one anyone on your network can open ZETA.
2. **Your time zone.** Your device's is already picked.
3. **Game lookups or fully offline.** Lookups need a [free IGDB key](docs/game-lookups.md#get-a-key), which you can add later.
4. **Import or start fresh.** You can [import](docs/importing.md) at any time.

## Update

With Docker Compose:

```sh
docker compose pull
docker compose up -d
```

Your data stays in its volume. If an update changes the database, ZETA backs it up first.

[The update guide](docs/updating.md) covers `docker run`, updating from ZETA's Settings, and going back to an older version.

| Image tag | What you get |
| --- | --- |
| `latest` | The newest release |
| `0.27` | The newest patch of 0.27 |
| `0.27.0` | Exactly that version, until you change it |

## Documentation

| Using ZETA | |
| --- | --- |
| [Configuration](docs/configuration.md) | Environment variables, data folder, login, host names, reverse proxy |
| [Game lookups](docs/game-lookups.md) | Getting an IGDB key, and what IGDB sees |
| [Importing games](docs/importing.md) | CSV, Backloggd, Steam, Steam playtime sync and auto-import |
| [Importing from Playnite](docs/import-playnite.md) | Step by step |
| [Backups and export](docs/backups.md) | What is saved, and how to restore it |
| [Updating](docs/updating.md) | By hand or from Settings, and how to go back |
| [Home Assistant](deploy/home-assistant/DOCS.md) | The Home Assistant app |

| Working on ZETA | |
| --- | --- |
| [Development](docs/development.md) | Setup, commands, packages, commit messages |
| [Releasing](docs/releasing.md) | How releases, approvals and candidates work |
| [Hosted demo](docs/demo.md) | Running a demo on Render |

## Development

You need Node 26 and pnpm 12.

```sh
pnpm install
pnpm dev        # server on :8080
pnpm dev:web    # in a second terminal: web app on :5173
```

See [Development](docs/development.md) for the rest.

## Help and license

Questions and bugs go in [Issues](https://github.com/erwstout/zeta/issues).

ZETA's code is under the [MIT license](LICENSE). The game art on the website and in the screenshots above has [its own licenses](apps/site/README.md#art).
