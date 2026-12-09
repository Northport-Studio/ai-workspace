# The Yard web app: a static build served by Caddy. The API origin is
# given at run time (PUBLIC_API_URL), so one image works everywhere.
#
# Where the static build comes from (DIST):
#   source    built here from the checkout (the default): what `docker compose up --build` and Coolify use.
#   prebuilt  this release's dist/web, made once by `bun run release build web` (the runner embeds the same files);
#             `bun run release build images` passes it.
#
#   docker build -f apps/web/Dockerfile -t yard-web .
#   docker build -f apps/web/Dockerfile --build-arg DIST=prebuilt -t yard-web .   # after `bun run release build web`
ARG DIST=source

FROM oven/bun:1.3-debian AS source
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile && bun run release build web

FROM scratch AS prebuilt
# .dockerignore lets dist/web (and dist/runner) through and keeps the rest of dist out.
COPY dist/web /app/dist/web

FROM ${DIST} AS dist

FROM caddy:2-alpine
COPY --from=dist /app/dist/web /srv
COPY deploy/Caddyfile.web /etc/caddy/Caddyfile
ENV PUBLIC_API_URL=http://localhost:8787
EXPOSE 8080
