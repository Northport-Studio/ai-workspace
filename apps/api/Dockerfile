# The Yard API. Stateless apart from Postgres and the master key file. The
# image also carries the compiled runner for every platform, which the API
# serves for download (docs/runner.md).
#
#   docker build -f apps/api/Dockerfile -t yard-api .
#   docker build --build-arg RUNNER_TARGETS=linux-x64 …   # fewer runner builds (faster image builds)

# ---- web app, embedded in the runner for `yard server` -----------------------
# Same steps as the build stage of apps/web/Dockerfile. It needs the dev
# dependencies (vite), which the runner stage below does not install.
FROM oven/bun:1.3-debian AS web-build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
COPY packages/monitors/package.json packages/monitors/
RUN bun install --frozen-lockfile --ignore-scripts
COPY packages/shared packages/shared
COPY packages/monitors packages/monitors
COPY apps/web apps/web
# The build generates the OpenAPI types and document (packages/shared/src/generated) from the API's routes.
COPY apps/api apps/api
COPY docs/legal docs/legal
COPY docs/public docs/public
COPY tsconfig.base.json ./
# From the package directory: `bun --filter` aborted (exit 134) in image builds.
WORKDIR /app/apps/web
RUN bun run build

# ---- runner builds ---------------------------------------------------------
FROM oven/bun:1.3-debian AS runner-dist
WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
COPY packages/monitors/package.json packages/monitors/
RUN bun install --frozen-lockfile --ignore-scripts --production
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/monitors packages/monitors
# The runner embeds the API (`yard server` imports apps/api/src) and its
# migrations (apps/api/drizzle), and the built web app: with apps/web/build
# present, build-runner.ts does not build the web app again.
COPY apps/api apps/api
COPY --from=web-build /app/apps/web/build apps/web/build
COPY apps/runner apps/runner
COPY docker/box docker/box
COPY scripts scripts
# Comma-separated <os>-<arch> list, or "all".
ARG RUNNER_TARGETS=all
RUN if [ "$RUNNER_TARGETS" = "all" ]; then bun run scripts/build-runner.ts --out /dist/runner; else bun run scripts/build-runner.ts --out /dist/runner --targets "$RUNNER_TARGETS"; fi

# ---- API -------------------------------------------------------------------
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
COPY --from=runner-dist /dist/runner /app/dist/runner

ENV NODE_ENV=production \
    PORT=8787 \
    MASTER_KEY_PATH=/data/master.key \
    RUNNER_DIST_DIR=/app/dist/runner
EXPOSE 8787
USER bun
WORKDIR /app/apps/api
CMD ["bun", "src/index.ts"]
