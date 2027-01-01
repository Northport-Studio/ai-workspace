# The Yard API. Stateless apart from Postgres and the master key file. The
# image also carries this release's runner archives (dist/runner), which the
# API serves for download (docs/runner.md).
#
# Where the runner archives come from (DIST):
#   source    built here from the checkout (the default): what `docker compose up --build` and Coolify use.
#             RUNNER_TARGETS=all builds every target; a list such as linux-x64,linux-arm64 builds fewer.
#             These archives are unsigned.
#   prebuilt  this release's dist/runner, built (and signed) once by `bun run release build runner [--sign]`;
#             `bun run release build images` passes it.
#
#   docker build -f apps/api/Dockerfile -t yard-api .
#   docker build -f apps/api/Dockerfile --build-arg DIST=prebuilt -t yard-api .   # after `bun run release build runner`
#
# With RELEASE_STORE set, the API serves the runner and desktop releases from there instead.
ARG DIST=source

FROM oven/bun:1.3-debian AS source
ARG RUNNER_TARGETS=all
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile \
    && if [ "$RUNNER_TARGETS" = all ]; then bun run release build runner; else bun run release build runner --targets "$RUNNER_TARGETS"; fi \
    && rm -rf dist/runner/.build

FROM scratch AS prebuilt
# .dockerignore lets dist/runner (and dist/web) through and keeps the rest of dist out.
COPY dist/runner /app/dist/runner

FROM ${DIST} AS dist

FROM oven/bun:1.3-debian

# curl is what container health checks call (`curl -f http://localhost:8787/health`); the base image has neither curl nor wget.
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
COPY packages/monitors/package.json packages/monitors/
COPY packages/pane/package.json packages/pane/
# The mods' API routes (mods/<mod>/api/) import hono, drizzle and @yard/api from mods/node_modules.
COPY mods/package.json mods/
RUN bun install --frozen-lockfile --ignore-scripts --production

COPY packages/shared packages/shared
COPY packages/monitors packages/monitors
# Pane's tokens and styles: the status page and template sites read them at runtime.
COPY packages/pane packages/pane
COPY apps/api apps/api
# Yard's own mods (catalog.ts reads /app/mods, lib/mods/routes.ts loads their
# api/). Without them the Mods list is empty, every By Yard feature page says
# `No mod "<id>"` and the features' REST routes are missing.
COPY mods mods
# The static list of those api/ files the API imports (not committed).
RUN bun run apps/api/scripts/mod-routes.ts
COPY --from=dist /app/dist/runner /app/dist/runner

ENV NODE_ENV=production \
    PORT=8787 \
    MASTER_KEY_PATH=/data/master.key \
    RUNNER_DIST_DIR=/app/dist/runner
EXPOSE 8787
USER bun
WORKDIR /app/apps/api
CMD ["bun", "src/index.ts"]
