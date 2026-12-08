# The Yard API. Stateless apart from Postgres and the master key file. The
# image also carries this release's runner archives (dist/runner, built and
# signed once by `bun run release build runner`), which the API serves for
# download (docs/runner.md); nothing is compiled here.
#
#   bun run release build runner [--sign]   # first: dist/runner/<version>
#   docker build -f apps/api/Dockerfile -t yard-api .
#
# `bun run release build images` does both. With RELEASE_STORE set, the API
# serves the runner and desktop releases from there instead.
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
RUN bun install --frozen-lockfile --ignore-scripts --production

COPY packages/shared packages/shared
COPY packages/monitors packages/monitors
COPY apps/api apps/api
# Yard's own mods (catalog.ts reads /app/mods). Without them the Mods list is
# empty and every By Yard feature page says `No mod "<id>"`.
COPY mods mods
# .dockerignore lets dist/runner (and dist/web) through and keeps the rest of dist out.
COPY dist/runner /app/dist/runner

ENV NODE_ENV=production \
    PORT=8787 \
    MASTER_KEY_PATH=/data/master.key \
    RUNNER_DIST_DIR=/app/dist/runner
EXPOSE 8787
USER bun
WORKDIR /app/apps/api
CMD ["bun", "src/index.ts"]
