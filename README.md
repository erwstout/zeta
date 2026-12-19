# ZETA

[![CI](https://github.com/erwstout/zeta/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/erwstout/zeta/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-yellow)](LICENSE)
![Node](https://img.shields.io/badge/node-26_LTS-5FA04E?logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/docker-amd64_%7C_arm64-2496ED?logo=docker&logoColor=white)
![Lint](https://img.shields.io/badge/lint-Biome-60A5FA?logo=biome&logoColor=white)
![Self-hosted](https://img.shields.io/badge/self--hosted-no_tracking-8B5CF6)

A privacy-focused, self-hosted video game backlog tracker.

Monorepo (pnpm 12 workspaces, Node 26 LTS, TypeScript 7, React 19).

| Package | What |
| --- | --- |
| [`apps/web`](apps/web) | `@zeta/web`: the web app (Vite + React, TanStack Router + Query, typed Hono client) |
| [`apps/server`](apps/server) | `@zeta/server`: Hono API, serves the web app, SQLite via `node:sqlite` + Drizzle |
| [`packages/shared`](packages/shared) | `@zeta/shared`: Zod schemas and types for server and web |
| [`packages/ui`](packages/ui) | `@zeta/ui`: design tokens, theming and the component library |

```sh
pnpm install
pnpm dev        # server on :8080, data in apps/server/data
pnpm dev:web    # builds @zeta/ui, then the web app on :5173 with hot reload, /api proxied to :8080
                # editing @zeta/ui too? also run: pnpm --filter @zeta/ui dev
pnpm lint       # Biome
pnpm typecheck
pnpm test
pnpm build
pnpm storybook
```

## Run with Docker

One container, one volume. Published images come with the first release; until then, build from source. Images are built for amd64 and arm64 (Raspberry Pi 4/5).

```sh
docker compose up -d --build   # builds from source, see docker-compose.yml
# or without compose:
docker build -t zeta . && docker run -p 8080:8080 -v zeta-data:/data zeta
```

| Env var | Default | What |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `ZETA_DATA_DIR` | `/data` | Database (`zeta.db`), images and backups |
| `TZ` | `Etc/UTC` | Time zone for dates and nightly backups |
| `ZETA_TRUST_PROXY` | off | Set to `1` behind a reverse proxy: trust its `X-Forwarded-For` and `X-Forwarded-Host` |
| `ZETA_ALLOWED_HOSTS` | none | Extra host names (comma separated) ZETA answers to while login is off, e.g. `zeta.example.com` |
| `ZETA_RESET_LOGIN` | off | Set to `1` to forget a lost password (login turns off). Runs once until the variable is removed |

Health check: `GET /api/health`.

**Game search (optional):** ZETA looks games up on [IGDB](https://www.igdb.com) with your own free key. Register an app at [dev.twitch.tv](https://dev.twitch.tv/console/apps), then paste its Client ID and Client Secret in Settings → Game database. Lookups run on the server only, and art is downloaded once to `$ZETA_DATA_DIR/images`. Switch lookups off for fully offline use: adding games by hand (with a cover upload) always works.

**Bind mounts:** ZETA runs as uid 1000. For a host folder (`./zeta-data:/data`), run `sudo chown -R 1000:1000 ./zeta-data` first, or set `user: "<uid>:<gid>"` to the folder's owner. If the folder isn't writable, ZETA stops at startup and says how to fix it.

**First run:** ZETA walks you through setup: an optional password, then game lookups or fully offline.

**Login (optional):** one password (scrypt-hashed), with an httpOnly session cookie that lasts 30 days. The cookie is marked Secure when ZETA is reached over HTTPS (directly or via a proxy that sets `X-Forwarded-Proto`). With login off, anyone on your network can open ZETA, so only do that on a network you trust. Wrong passwords are limited to 5 per 15 minutes per address. Forgot the password? Start ZETA with `ZETA_RESET_LOGIN=1`, set a new password in Settings, then remove the variable. It only resets once: restarts with the variable still set leave the new password alone.

**Host names:** while login is off, the API only answers to local names (`localhost`, IP addresses, single-word names like `nas`, and `.local`, `.lan`, `.home.arpa`, `.internal`). That stops a web page from reaching ZETA by pointing its own domain at your server (DNS rebinding). To use another name, add it to `ZETA_ALLOWED_HOSTS` or turn login on.

**Reverse proxy:** set `ZETA_TRUST_PROXY=1` so the login limit counts each visitor separately (instead of everyone sharing the proxy's address) and the proxy's `X-Forwarded-Host` is used. ZETA reads the last value of each `X-Forwarded-*` header (the one your proxy added), so the proxy must set them: Caddy and Traefik do by default; for nginx add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, `proxy_set_header X-Forwarded-Host $host;` and `proxy_set_header X-Forwarded-Proto $scheme;`. This assumes one proxy in front of ZETA. Only set it when ZETA is reachable through the proxy alone: anyone talking to ZETA directly could fake those headers.

**Import:** Settings → Import games. Upload a CSV (only a “Title” or “Game” column is needed; status, rating, platform, year, notes and dates are read when present), a Backloggd-style CSV, or a Playnite export, which brings in Epic, GOG, Xbox and other stores ([how to export from Playnite](docs/import-playnite.md)). Steam import is off by default: turn it on in Settings → Steam (it warns that Steam sees the request), then add your own [Steam Web API key](https://steamcommunity.com/dev/apikey) and SteamID64, with Steam's Game details set to Public. ZETA matches every game to your library and IGDB, then shows the matches for review. Nothing is added until you confirm, and games you already have are merged (status, notes and play log kept; Steam link and playtime added), never duplicated.

**Export and backups:** Settings → Export downloads everything as one JSON file (no passwords or keys). Every night at 3:00 (server `TZ`) ZETA copies the database to `$ZETA_DATA_DIR/backups/zeta-YYYY-MM-DD.db` and keeps the last 7. Backups are full copies, so unlike the export they include the password hash and your IGDB and Steam keys: keep them private. To restore, stop ZETA, delete `zeta.db-wal` and `zeta.db-shm`, and replace `zeta.db` with a backup file.

## Database

SQLite file at `$ZETA_DATA_DIR/zeta.db`. Migrations run on startup.
After changing `apps/server/src/db/schema.ts`, run `pnpm --filter @zeta/server db:generate` and commit the new file in `apps/server/drizzle`.
