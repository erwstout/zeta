# syntax=docker/dockerfile:1

# ZETA: one container with the server, API and web app. Data lives in /data.
# Multi-arch: linux/amd64 and linux/arm64 (Raspberry Pi 4/5).

# Build stage runs on the build machine's own arch: the output is plain JS, so
# cross builds need no emulation.
# Base image pinned by digest (a tag can be moved to other contents).
# Dependabot keeps the digest current. Both stages must use the same one.
FROM --platform=$BUILDPLATFORM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS build
WORKDIR /repo

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
# The pnpm version comes from package.json "packageManager" (e.g. pnpm@12.30.1).
RUN npm install -g "$(node -p 'require("./package.json").packageManager.split("+")[0]')"
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm fetch

COPY . .
ARG ZETA_VERSION
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --offline --frozen-lockfile --filter "@zeta/server..." --filter "@zeta/web..." \
 && ZETA_VERSION=${ZETA_VERSION} pnpm --filter "@zeta/server..." --filter "@zeta/web..." build \
 && find apps/web/dist -name '*.map' -delete \
 && mkdir -p /out/data \
 && node scripts/third-party-licenses.mjs /out/THIRD-PARTY-LICENSES.txt "@zeta/server..." "@zeta/web..."

FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    ZETA_DATA_DIR=/data \
    ZETA_WEB_DIR=/app/web
WORKDIR /app

# The server bundle has no node_modules: a few JS files plus SQL migrations,
# and the built web app as static files.
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/apps/server/drizzle ./drizzle
COPY --from=build /repo/apps/web/dist ./web
COPY --from=build /out/THIRD-PARTY-LICENSES.txt /repo/LICENSE ./

# No RUN steps here, so arm64 images build without CPU emulation.
COPY --from=build --chown=node:node /out/data /data
USER node
VOLUME ["/data"]
EXPOSE 8080

# http.get starts faster than fetch, and this runs all day on a Pi.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=2s --retries=3 \
  CMD ["node", "-e", "const h=process.env.HOST;const host=!h||h==='0.0.0.0'||h==='::'?'127.0.0.1':h;http.get({host,port:process.env.PORT,path:'/api/health'},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"]

CMD ["node", "dist/index.js"]
