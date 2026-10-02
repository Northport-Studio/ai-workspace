# The image every Horus box runs: one container per workspace and one per
# task container. Agents, git, shells and repository code run here, as the
# workspace's own uid, never on the runner host.
#
#   docker build -t horus-box:latest docker/box
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg git git-lfs openssh-client \
      bash less nano jq ripgrep unzip zip xz-utils procps psmisc \
      python3 python3-pip python3-venv build-essential pkg-config \
      chromium xvfb xauth x11-utils imagemagick mesa-utils \
      fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

# GitHub CLI
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

# Node 22 and pnpm
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm

# Bun, installed where every uid can run it
ENV BUN_INSTALL=/opt/bun
RUN curl -fsSL https://bun.sh/install | bash \
    && ln -s /opt/bun/bin/bun /usr/local/bin/bun \
    && ln -s /opt/bun/bin/bunx /usr/local/bin/bunx \
    && chmod -R a+rX /opt/bun

# Agent CLIs. Versions are pinned so a new release cannot silently change the
# output the runner parses; bump them together with the parser fixtures.
ARG CLAUDE_CODE_VERSION=latest
ARG CODEX_VERSION=latest
RUN npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} @openai/codex@${CODEX_VERSION}

# Cursor's CLI installs into $HOME/.local; put it somewhere shared.
RUN HOME=/opt/cursor bash -c 'curl -fsS https://cursor.com/install | bash' \
    && ln -s /opt/cursor/.local/bin/cursor-agent /usr/local/bin/cursor-agent \
    && chmod -R a+rX /opt/cursor

# Playwright drives the system Chromium for screenshots.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_PATH=/usr/lib/node_modules
RUN npm install -g playwright-core

# Runner helpers: PTY relay, the git credential helper, and the display and
# screenshot tools agents and people use from a terminal.
COPY horus-pty.py askpass.sh horus-display.sh horus-shot.ts /opt/horus/
RUN chmod 755 /opt/horus/horus-pty.py /opt/horus/askpass.sh /opt/horus/horus-display.sh \
    && mkdir -p /opt/horus/bin \
    && ln -s /opt/horus/horus-display.sh /opt/horus/bin/horus-display \
    && printf '#!/bin/sh\nexec bun /opt/horus/horus-shot.ts "$@"\n' > /opt/horus/bin/horus-shot \
    && chmod 755 /opt/horus/bin/horus-shot

# Boxes run as an arbitrary uid with HOME set to the workspace home.
ENV PATH=/opt/horus/bin:/usr/local/bin:/usr/bin:/bin \
    GIT_TERMINAL_PROMPT=0

CMD ["sleep", "infinity"]
