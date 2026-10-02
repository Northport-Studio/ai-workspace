# The Horus API. Stateless apart from Postgres and the master key file.
#
#   docker build -f apps/api/Dockerfile -t horus-api .
FROM oven/bun:1.3-debian

WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/runner/package.json apps/runner/
COPY packages/shared/package.json packages/shared/
RUN bun install --frozen-lockfile --production

COPY packages/shared packages/shared
COPY apps/api apps/api

ENV NODE_ENV=production \
    PORT=8787 \
    MASTER_KEY_PATH=/data/master.key
EXPOSE 8787
USER bun
WORKDIR /app/apps/api
CMD ["bun", "src/index.ts"]
