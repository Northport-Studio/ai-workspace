# The runner daemon as a container. It talks to the host's Docker to start
# boxes, so the Docker socket and the data directory are mounted in — the
# data directory at the *same path* as on the host, because box bind mounts
# are resolved by the host's Docker daemon.
#
#   docker build -f apps/server/Dockerfile -t yard-runner .
FROM oven/bun:1.3-debian

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && install -m 0755 -d /etc/apt/keyrings \
    && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" > /etc/apt/sources.list.d/docker.list \
    && apt-get update && apt-get install -y --no-install-recommends docker-ce-cli \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json bun.lock ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY apps/desktop/package.json apps/desktop/
COPY packages/shared/package.json packages/shared/
COPY packages/monitors/package.json packages/monitors/
RUN bun install --frozen-lockfile --ignore-scripts --production

COPY packages/shared packages/shared
COPY packages/monitors packages/monitors
COPY apps/server apps/server
COPY docker/box docker/box

ENV RUNNER_POSIX_MODE=numeric
ENTRYPOINT ["bun", "apps/server/src/cli.ts"]
CMD ["server", "start"]
