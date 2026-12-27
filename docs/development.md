# Development

You only need this to work on ZETA itself. To run it, see [Install](../README.md#install).

## Set up

You need Node 26 LTS (see [`.nvmrc`](../.nvmrc)) and pnpm 12.

```sh
pnpm install
pnpm dev        # server on :8080, data in apps/server/data
pnpm dev:web    # in a second terminal: builds @zeta/ui, then the web app on :5173 with hot reload
```

Open `http://localhost:5173`. It sends `/api` calls to the server on :8080.

Editing `@zeta/ui` too? Also run `pnpm --filter @zeta/ui dev`.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm build` | Builds everything. Run it once before `typecheck` and `test`, which need `@zeta/ui` built |
| `pnpm lint` | Checks code rules and formatting (Biome) |
| `pnpm format` | Fixes the formatting |
| `pnpm typecheck` | Checks types |
| `pnpm test` | Runs all tests |
| `pnpm storybook` | Shows the components on :6006 |
| `docker build -t zeta .` | Builds the Docker image |

To run your own build with Compose, uncomment `build: .` in [`docker-compose.yml`](../docker-compose.yml) and run `docker compose up -d --build`.

CI runs the same checks and tests the Docker image. It also fails if `pnpm build` or `pnpm --filter @zeta/server db:generate` leaves uncommitted files.

## Packages

A pnpm workspaces monorepo in TypeScript 7 and React 19.

| Package | What |
| --- | --- |
| [`apps/web`](../apps/web) | `@zeta/web`: the web app (Vite, React, TanStack Router and Query, typed Hono client) |
| [`apps/server`](../apps/server) | `@zeta/server`: the Hono API. Also serves the web app. SQLite through `node:sqlite` and Drizzle |
| [`apps/site`](../apps/site) | `@zeta/site`: the website on GitHub Pages. Its game art is not MIT: see [its licenses](../apps/site/README.md#art) |
| [`packages/shared`](../packages/shared) | `@zeta/shared`: Zod schemas and types for server and web |
| [`packages/ui`](../packages/ui) | `@zeta/ui`: design tokens, theming and the component library |

[`deploy`](../deploy) has the Home Assistant app and the Render demo.

## Database

One SQLite file, `zeta.db` in the data folder. Migrations run when the server starts.

After changing `apps/server/src/db/schema.ts`:

```sh
pnpm --filter @zeta/server db:generate
```

Then commit the new files in `apps/server/drizzle`.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org): `type(scope): summary`. For example:

- `feat(discover): hide picks by genre`
- `fix(server): keep Steam playtime on relink`

They decide the next version: see [Releasing](releasing.md#which-version-comes-next).

PRs are squash-merged under the PR title (or, for a PR with one commit, that commit's message). CI checks the title and every commit. `pnpm install` adds a git hook that checks your commits locally.
