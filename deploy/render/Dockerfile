# syntax=docker/dockerfile:1

# ZETA for a hosted demo on Render (see render.yaml). Same app as ../../Dockerfile,
# with one change: Render mounts its disk at /data owned by root, so the
# container starts as root, hands /data to the node user, then drops to it.

ARG NODE_VERSION=26
ARG PNPM_VERSION=12.30.1

FROM node:${NODE_VERSION}-slim AS build
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN pnpm fetch

COPY . .
RUN pnpm install --offline --frozen-lockfile --filter "@zeta/server..." --filter "@zeta/web..." \
 && ZETA_VERSION=demo pnpm --filter "@zeta/server..." --filter "@zeta/web..." build

FROM node:${NODE_VERSION}-slim
ENV NODE_ENV=production \
    PORT=8080 \
    ZETA_DATA_DIR=/data \
    ZETA_WEB_DIR=/app/web
WORKDIR /app

COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/drizzle ./drizzle
COPY --from=build /repo/apps/web/dist ./web

EXPOSE 8080
CMD ["sh", "-c", "mkdir -p /data && chown -R node:node /data && exec setpriv --reuid=node --regid=node --init-groups node dist/index.js"]
