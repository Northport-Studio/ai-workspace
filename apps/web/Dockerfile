# The Yard web app: a static build served by Caddy. The API origin is
# given at run time (PUBLIC_API_URL), so one image works everywhere. The
# build is this release's dist/web, made once by `bun run release build web`
# (the runner embeds the same files), so nothing is built here.
#
#   bun run release build web   # first: dist/web
#   docker build -f apps/web/Dockerfile -t yard-web .
#
# `bun run release build images` does both.
FROM caddy:2-alpine
# .dockerignore lets dist/web (and dist/runner) through and keeps the rest of dist out.
COPY dist/web /srv
COPY deploy/Caddyfile.web /etc/caddy/Caddyfile
ENV PUBLIC_API_URL=http://localhost:8787
EXPOSE 8080
