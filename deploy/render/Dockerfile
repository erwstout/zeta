# syntax=docker/dockerfile:1

# ZETA for a hosted demo on Render (see render.yaml). Same app as ../../Dockerfile,
# with one change: Render mounts its disk at /data owned by root, so the
# container starts as root, hands /data to the node user, then drops to it.
# Keep the build steps in step with ../../Dockerfile (CI builds both).

ARG PNPM_VERSION=12.30.1

# Pinned by digest, like ../../Dockerfile. Dependabot keeps both current.
FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
RUN pnpm fetch

COPY . .
ARG ZETA_VERSION=demo
RUN pnpm install --offline --frozen-lockfile --filter "@zeta/server..." --filter "@zeta/web..." \
 && ZETA_VERSION=${ZETA_VERSION} pnpm --filter "@zeta/server..." --filter "@zeta/web..." build

FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    ZETA_DATA_DIR=/data \
    ZETA_WEB_DIR=/app/web
WORKDIR /app

COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/drizzle ./drizzle
COPY --from=build /repo/apps/web/dist ./web

EXPOSE 8080
# chown only when /data isn't node's yet (first boot), so restarts stay fast.
CMD ["sh", "-c", "mkdir -p /data && { [ \"$(stat -c %U /data)\" = node ] || chown -R node:node /data; } && exec setpriv --reuid=node --regid=node --init-groups node dist/index.js"]
