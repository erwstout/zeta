<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wordmark.svg">
    <img src="docs/images/wordmark-on-dark.svg" alt="ZETA" width="240">
  </picture>
</h1>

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

- [Install and use](#install-and-use): run ZETA on your server with Docker.
- [Local development](#local-development): work on the code.

## Install and use

### Install

ZETA is one Docker container with one volume. Images are published to GitHub Container Registry for amd64 and arm64 (Raspberry Pi 4/5, 64-bit OS).

**Docker Compose** (recommended): save [`docker-compose.yml`](docker-compose.yml), then:

```sh
docker compose up -d
```

**Docker run:**

```sh
docker run -d --name zeta --restart unless-stopped \
  -p 8080:8080 -v zeta-data:/data \
  ghcr.io/erwstout/zeta:latest
```

Then open `http://<your-server>:8080` and follow the setup.

**Home Assistant** (Home Assistant OS): [add this repo to your app store](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Ferwstout%2Fzeta), or open Settings → Apps → the app store, then ⋮ → Repositories, and add `https://github.com/erwstout/zeta`. Install ZETA from the list, start it and press **Open web UI**. Updates and backups are Home Assistant's: see [the app's guide](deploy/home-assistant/DOCS.md).

**Update (Docker):** `docker compose pull && docker compose up -d` (or pull and re-create the container). Your data stays in the volume, and the database is upgraded on start. If an upgrade changes the database, ZETA backs it up first, so you can [go back](docs/updating.md#go-back-to-the-version-you-had). Settings → Updates shows when a new version is out (checked on request, or daily if you turn that on). With an optional [Watchtower](https://github.com/nicholas-fedor/watchtower) helper, ZETA can back up and update itself from there: see [docs/updating.md](docs/updating.md).

**Tags:** `latest` is the newest release, `0.1.0` an exact version, `0.1` the newest patch of 0.1. Pin an exact version to choose when you upgrade.

**Build from source** instead: `docker compose up -d --build` with the `build: .` line in `docker-compose.yml`, or `docker build -t zeta .`.

### Hosted demo (Render)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/erwstout/zeta)

For showing ZETA to others, not for your real library. [`render.yaml`](render.yaml) sets up one web service (Starter plan with a 1 GB disk, about $7/month) running the newest release through [`deploy/render/Dockerfile`](deploy/render/Dockerfile).

- **Set a password in Settings right after the first deploy.** Login starts off and the demo answers on any host name, so until then anyone with the URL could set one and lock you out. If that happens, add `ZETA_RESET_LOGIN=1` in Render's Environment, redeploy, set your password, then remove the variable.
- Share the password with people you want to show it to. They can't change it or turn login off (`ZETA_LOCK_LOGIN`). To change it yourself, use `ZETA_RESET_LOGIN=1` as above.
- Your IGDB key, once added, is used for every visitor's searches. Exports leave it out; backups include it.

### Settings and use

| Env var | Default | What |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `ZETA_DATA_DIR` | `/data` | Database (`zeta.db`), images and backups |
| `TZ` | `Etc/UTC` | Time zone until you pick one in setup or Settings, which then wins |
| `ZETA_TRUST_PROXY` | off | Set to `1` behind a reverse proxy: trust its `X-Forwarded-For` and `X-Forwarded-Host` |
| `ZETA_TRUSTED_PROXIES` | loopback | With `ZETA_TRUST_PROXY`: the proxy's IPs or CIDR ranges, comma separated (e.g. `172.18.0.0/16`). Forwarded headers from other addresses are ignored |
| `ZETA_CLIENT_IP_HEADER` | none | With `ZETA_TRUST_PROXY`: the header your proxy puts the visitor's address in, if that isn't the last `X-Forwarded-For` value, e.g. `CF-Connecting-IP` behind Cloudflare |
| `ZETA_ALLOWED_HOSTS` | none | Extra host names (comma separated) ZETA answers to while login is off, e.g. `zeta.example.com` |
| `ZETA_RESET_LOGIN` | off | Set to `1` to forget a lost password (login turns off). Runs once until the variable is removed |
| `ZETA_LOCK_LOGIN` | off | Set to `1` so a set password can't be changed or turned off in Settings. For a ZETA whose password you share |
| `ZETA_WATCHTOWER_URL` | none | Watchtower's API, e.g. `http://zeta-watchtower:8080`: turns on updating from Settings ([guide](docs/updating.md)) |
| `ZETA_WATCHTOWER_TOKEN` | none | Watchtower's `WATCHTOWER_HTTP_API_TOKEN`. Needed with `ZETA_WATCHTOWER_URL` |
| `ZETA_IMAGE` | `ghcr.io/erwstout/zeta` | The image name Watchtower updates, if you mirror or rename it |
| `ZETA_LOG_LEVEL` | `info` | Logs are JSON lines ([pino](https://getpino.io)). `debug` adds every API request, IGDB call and what art a game has (`pnpm dev` uses it, pretty-printed); also `warn`, `error`, `silent` |

Health check: `GET /api/health`.

**Game search (optional):** ZETA looks games up on [IGDB](https://www.igdb.com) with your own free key. Register an app at [dev.twitch.tv](https://dev.twitch.tv/console/apps), then paste its Client ID and Client Secret in Settings → Game database. Lookups run on the server only, and art is downloaded once to `$ZETA_DATA_DIR/images`. Screenshots on a game's page are asked for when you open it; ZETA keeps the ones it has shown in `$ZETA_DATA_DIR/igdb-cache`, up to 300 MB. While lookups are on, ZETA also checks IGDB in the background for the details of games in your library (release date, studio, game modes, ratings, time to beat): IGDB sees which games those are, and nothing else about them. Opening the page of a game you don't have asks IGDB about that game. If you choose to hide other versions of your games (Settings → Discover), it also sees which originals, remasters and remakes ZETA looks up for them. Switch lookups off for fully offline use: adding games by hand (with a cover upload) always works.

**Bind mounts:** ZETA runs as uid 1000. For a host folder (`./zeta-data:/data`), run `sudo chown -R 1000:1000 ./zeta-data` first, or set `user: "<uid>:<gid>"` to the folder's owner. If the folder isn't writable, ZETA stops at startup and says how to fix it.

**First run:** ZETA walks you through setup: an optional password, your time zone (your device's is already picked), then game lookups or fully offline. You can change the time zone later in Settings → Time zone.

**Login (optional):** one password (scrypt-hashed), with an httpOnly session cookie. A device logs in again after 30 days without use, and at least every 90 days. Settings lists the devices that are logged in (browser, phone model or system name, login date, last use; no addresses; the model only from Android browsers like Chrome, and only over HTTPS) and can log out one or all others. The cookie is marked Secure when ZETA is reached over HTTPS (directly or via a proxy that sets `X-Forwarded-Proto`). With login off, anyone on your network can open ZETA, so only do that on a network you trust. Wrong passwords are limited to 5 per 15 minutes per address, and 30 an hour from all addresses together. A device you've logged in on before keeps its own count, so someone guessing can't lock it out (a new device can be locked out while guessing goes on). Changing the password logs out and forgets every other device. Files holding secrets (the database and backups) are readable by ZETA's user only. Forgot the password? Start ZETA with `ZETA_RESET_LOGIN=1`, set a new password in Settings, then remove the variable. It only resets once: restarts with the variable still set leave the new password alone.

**Host names:** while login is off, the API only answers to local names (`localhost`, IP addresses, single-word names like `nas`, and `.local`, `.lan`, `.home.arpa`, `.internal`). That stops a web page from reaching ZETA by pointing its own domain at your server (DNS rebinding). To use another name, add it to `ZETA_ALLOWED_HOSTS` or turn login on.

**Reverse proxy:** set `ZETA_TRUST_PROXY=1` so the login limit counts each visitor separately (instead of everyone sharing the proxy's address) and the proxy's `X-Forwarded-Host` is used. ZETA reads the last value of each `X-Forwarded-*` header (the one your proxy added), so the proxy must set them: Caddy and Traefik do by default; for nginx add `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`, `proxy_set_header X-Forwarded-Host $host;` and `proxy_set_header X-Forwarded-Proto $scheme;`. This assumes one proxy in front of ZETA. With more (e.g. Cloudflare, then Caddy), the last address is another proxy's, and all its visitors share one login limit: set `ZETA_CLIENT_IP_HEADER` to the header that has the visitor's own address, such as `CF-Connecting-IP`. Only use a header visitors can't set themselves: Cloudflare sets that one, but anyone who can reach your proxy without going through Cloudflare could fake it. The headers are only read from the proxy's own address: by default loopback only (a proxy on the same machine, with host networking). A proxy in another container or on another machine must be listed in `ZETA_TRUSTED_PROXIES`, e.g. its Docker network `172.18.0.0/16`. Don't list your whole LAN: any device in the list can fake those headers.

**Import:** Settings → Import games. Upload a CSV (only a “Title” or “Game” column is needed; status, rating, platform, year, notes and dates are read when present), a Backloggd-style CSV, or a Playnite export, which brings in Epic, GOG, Xbox and other stores ([how to export from Playnite](docs/import-playnite.md), also in the app under Import → Step-by-step guide). Steam import is off by default: turn it on in Settings → Steam (it warns that Steam sees the request), then add your own [Steam Web API key](https://steamcommunity.com/dev/apikey) and SteamID64, both from the same Steam account. If no games or hours show up, set Game details to Public in Steam's privacy settings. ZETA matches every game to your library and IGDB, then shows the matches for review. Nothing is added until you confirm, and games you already have are merged (status, notes and play log kept; Steam link and playtime added), never duplicated.

**Steam playtime sync:** Settings → Steam → Sync playtime, once Steam import is on and your key is saved. Off by default. Every 6 hours it reads your hours from Steam for games you have linked (an import links them), counts them as the game's playtime, adds new play to your play log on the day you last played (marked “From Steam”), and moves a backlog, paused or wishlist game to Playing. The first sync only catches up the hours (turn sync off and on to read them afresh, e.g. after a wrong SteamID), a status you pick after playing is kept, and completed or dropped games never move. It never adds games. If you also entered hours yourself (sessions or earlier playtime), Played shows whichever is more, so nothing is counted twice. If you log a session for the same game and day, the longer one counts. Check Settings → Time zone, or evening play can land on the next day and count twice. Hours from before you turned sync on have no day, so they are in the all time stats but not in a year's or "this week". Turning sync off leaves Steam's total out of Played again; what is in the play log stays.

**Export and backups:** Settings → Export downloads everything as one JSON file (no passwords or keys). Every night at 3:00 (your time zone from Settings) ZETA copies the database to `$ZETA_DATA_DIR/backups/zeta-YYYY-MM-DD.db` and keeps the last 7. Before an upgrade changes the database, it also writes `zeta-before-<version>-db<number>.db` there and keeps the last 3 ([going back](docs/updating.md#go-back-to-the-version-you-had)). Backups are full copies, so unlike the export they include the password hash and your IGDB and Steam keys: keep them private. To restore, stop ZETA, delete `zeta.db-wal` and `zeta.db-shm`, and replace `zeta.db` with a backup file.

## Local development

You only need this to work on ZETA itself. To run it, see [Install and use](#install-and-use).

Needs Node 26 LTS (see `.nvmrc`) and pnpm 12. It's a pnpm workspaces monorepo (TypeScript 7, React 19).

| Package | What |
| --- | --- |
| [`apps/web`](apps/web) | `@zeta/web`: the web app (Vite + React, TanStack Router + Query, typed Hono client) |
| [`apps/server`](apps/server) | `@zeta/server`: Hono API, serves the web app, SQLite via `node:sqlite` + Drizzle |
| [`apps/site`](apps/site) | `@zeta/site`: the marketing site on GitHub Pages (its game art is not MIT: see [its licenses](apps/site/README.md#art)) |
| [`packages/shared`](packages/shared) | `@zeta/shared`: Zod schemas and types for server and web |
| [`packages/ui`](packages/ui) | `@zeta/ui`: design tokens, theming and the component library |

```sh
pnpm install
pnpm dev        # server on :8080, data in apps/server/data
pnpm dev:web    # builds @zeta/ui, then the web app on :5173 with hot reload, /api proxied to :8080
                # editing @zeta/ui too? also run: pnpm --filter @zeta/ui dev
pnpm lint       # Biome: code rules and formatting
pnpm format     # fixes the formatting
pnpm typecheck
pnpm test
pnpm build
pnpm storybook
```

CI also checks that `pnpm build` and `pnpm --filter @zeta/server db:generate` leave no uncommitted files.

### Database

SQLite file at `$ZETA_DATA_DIR/zeta.db`. Migrations run on startup.
After changing `apps/server/src/db/schema.ts`, run `pnpm --filter @zeta/server db:generate` and commit the new file in `apps/server/drizzle`.

### Releasing

Releases are automatic. [semantic-release](https://semantic-release.org) reads the commit messages on `main` and picks the version: `fix:`, `perf:` and `revert:` → patch, `feat:` → minor, anything else (`docs:`, `chore:`, `refactor:`, `test:`, `ci:`) → no release. While ZETA is 0.x a breaking change (`feat!:` or a `BREAKING CHANGE:` footer) is also a minor; to ship 1.0, remove the `releaseRules` line in `.releaserc.json` and merge a breaking change.

On each push to `main` that calls for a release, the Release workflow runs CI, then [waits for the owner's approval](#approving-a-release). Once approved, it builds the image for amd64 and arm64 and smoke-tests both. Then it tags the image (`0.1.0`, `0.1`, `latest`), updates `CHANGELOG.md` and the version the Home Assistant app and the Render demo use, creates the `v0.1.0` git tag, publishes a GitHub release with the notes, and puts that version on the Render demo. If it fails halfway, use **Re-run failed jobs**. The version shows in `GET /api/health`.

#### Approving a release

The run stops before anything is published and GitHub notifies the owner: open the run, **Review deployments** → `release` → **Approve and deploy**, or **Reject** to release nothing. The commits stay on `main`, so the next release includes them. A later merge waits behind an unanswered run: reject the older run, then approve the newer one, which releases both. Release candidates need no approval.

This needs one setup in Settings → Environments: an environment named `release` with **Required reviewers** ticked and the owner as the only reviewer. Leave **Prevent self-review** off, or the owner can't approve releases they started. The workflow fails if the reviewer is missing.

#### Trying a release first

To ship several PRs as one release, and try them together on the Render demo before that:

1. Create `release/<version>` from `main` (e.g. `release/0.22.0`), change the PRs' base to it and squash-merge them there.
2. Each push to the branch runs CI, then deploys it to the demo as a release candidate (e.g. `0.22.0-rc.7`, shown in Settings → Updates). Nothing is released: `latest`, the changelog and Home Assistant stay as they are.
3. Open a PR from the branch to `main` and use **Rebase and merge**, so every change gets its own line in the changelog. That publishes the version and moves the demo to it.

The commits decide the version, not the branch name. If they differ, the candidate's run fails and says which version it should be. To update the branch, rebase it on `main`.

The demo keeps its data from candidate to release. Once a candidate has run a database migration there, don't edit or drop that migration: add a new one. If two PRs each add a migration, regenerate the one you merge last on the release branch: the demo skips migrations older than its newest one (a test checks their order).

A hotfix released from `main` meanwhile leaves the demo on the candidate. Rebase the release branch on `main` to pick it up.

If you drop a release branch, delete `render-demo` too, or the demo stays on the candidate until a release passes its version. If the candidate had upgraded the database, also put back the demo's `zeta-before-…` backup ([how](docs/updating.md#go-back-to-the-version-you-had)) or start over with a new disk. Then deploy `main` from Render.

**Setup, once:** copy the Deploy Hook URL from the service's Settings on Render (it has `/deploy/srv-` in it; the Blueprint's own hook is a different one) into a repository secret named `RENDER_DEPLOY_HOOK_URL`. The first deploy through it turns off Render's own auto-deploy, so other merges to `main` leave the demo alone. If the service came from `render.yaml`, also set **Auto Sync** to **No** in its Blueprint's Settings, or a later change to that file turns auto-deploy back on. The `render-demo` branch is generated: don't edit it.

#### Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`, e.g. `feat(discover): hide picks by genre` or `fix(server): keep Steam playtime on relink`. PRs are squash-merged under the PR title (or, for a PR with one commit, that commit's message); CI checks the title and every commit. `pnpm install` adds a git hook that checks commits locally.
