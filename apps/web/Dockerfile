# The Yard web app: a static build served by Caddy. The API origin is
# given at run time (PUBLIC_API_URL), so one image works everywhere.
#
#   docker build -f apps/web/Dockerfile -t yard-web .
FROM oven/bun:1.3-debian AS build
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
# The legal pages are rendered from these at build time.
COPY docs/legal docs/legal
# The docs pages are rendered from these at build time.
COPY docs/public docs/public
COPY tsconfig.base.json ./
# Run the build from the package directory instead of through
# `bun --filter`, which aborted (exit 134) in the image build.
WORKDIR /app/apps/web
RUN bun run build

FROM caddy:2-alpine
COPY --from=build /app/apps/web/build /srv
COPY deploy/Caddyfile.web /etc/caddy/Caddyfile
ENV PUBLIC_API_URL=http://localhost:8787
EXPOSE 8080
