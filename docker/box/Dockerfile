# The image every Yard box runs: one container per workspace and one per
# task container. Agents, git, shells and repository code run here, as the
# workspace's own uid, never on the runner host.
#
#   docker build -t yard-box:latest docker/box
FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

# git lfs install --system: Git LFS's filters for every clone in the box, so repositories that use LFS get their
# files, not pointer files. libvips-tools (vips, vipsthumbnail, vipsheader): Photos' thumbnails and edits
# (apps/runner/src/photos); ffmpeg: a run's display recording.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg git git-lfs openssh-client \
      bash less nano jq ripgrep unzip zip xz-utils procps psmisc \
      python3 python3-pip python3-venv build-essential pkg-config \
      postgresql postgresql-client redis-server \
      chromium xvfb xauth x11-utils imagemagick mesa-utils \
      libvips-tools ffmpeg \
      fonts-liberation fonts-noto-core fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/* \
    && git lfs install --system --skip-repo

# GitHub CLI
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

# The Docker CLI with compose and buildx. No daemon: with "Docker inside containers" on, DOCKER_HOST points at the
# workspace's sandboxed sidecar (apps/runner/src/box/docker-sidecar.ts); without it, docker has nothing to talk to.
RUN install -m 0755 -d /etc/apt/keyrings \
    && curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc \
    && chmod a+r /etc/apt/keyrings/docker.asc \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian bookworm stable" > /etc/apt/sources.list.d/docker.list \
    && apt-get update && apt-get install -y --no-install-recommends docker-ce-cli docker-compose-plugin docker-buildx-plugin \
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

# Desktop apps: what Tauri 2 (and other GTK/WebKitGTK apps) need to build and open a window on the virtual display
# (https://v2.tauri.app/start/prerequisites/#linux). libwebkit2gtk-4.1-dev brings libgtk-3-dev and libsoup-3.0-dev.
RUN apt-get update && apt-get install -y --no-install-recommends \
      file wget libssl-dev libxdo-dev \
      libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev libayatana-appindicator3-dev \
    && rm -rf /var/lib/apt/lists/*

# Rust (stable, minimal profile) through rustup, installed where every uid can run it. The toolchains in
# RUSTUP_HOME are read-only to the box's user; CARGO_HOME (the registry, git checkouts and `cargo install`) is set
# to the persistent $HOME/.cargo by the runner when it starts a box (`cacheEnv` in apps/runner/src/box/manager.ts).
ENV RUSTUP_HOME=/opt/rust/rustup \
    CARGO_HOME=/opt/rust/cargo
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal --default-toolchain stable \
      --component clippy,rustfmt \
    && chmod -R a+rX /opt/rust \
    && for tool in cargo rustc rustup rustfmt cargo-clippy clippy-driver rustdoc; do ln -s "/opt/rust/cargo/bin/$tool" "/usr/local/bin/$tool"; done

# Agent CLIs. Versions are pinned so a new release cannot silently change the
# output the runner parses; bump them together with the parser fixtures.
ARG CLAUDE_CODE_VERSION=latest
ARG CODEX_VERSION=latest
RUN npm install -g @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} @openai/codex@${CODEX_VERSION}

# Cursor's CLI installs into $HOME/.local; put it somewhere shared.
RUN HOME=/opt/cursor bash -c 'curl -fsS https://cursor.com/install | bash' \
    && ln -s /opt/cursor/.local/bin/cursor-agent /usr/local/bin/cursor-agent \
    && chmod -R a+rX /opt/cursor

# Grok's CLI, run through yard-acp. Its installer's location and version switch come from secondary guides, not xAI's
# own docs, so a failed install leaves the image working without it: a Grok turn then reports that `grok` is missing.
ARG GROK_VERSION=latest
RUN (HOME=/opt/grok GROK_VERSION=${GROK_VERSION} bash -c 'curl -fsSL https://x.ai/cli/install.sh | bash' \
      && grok_bin="$(find /opt/grok -name grok \( -type f -o -type l \) -perm -u+x | head -n 1)" \
      && [ -n "$grok_bin" ] \
      && ln -sf "$grok_bin" /usr/local/bin/grok \
      && chmod -R a+rX /opt/grok) \
    || echo "warning: the Grok CLI was not installed"

# Playwright drives the system Chromium for screenshots. Its recordings
# (`yard-shot --record`) need Playwright's own small ffmpeg build, kept where
# every user of the box can read it.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 \
    PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium \
    PLAYWRIGHT_BROWSERS_PATH=/opt/ms-playwright \
    NODE_PATH=/usr/lib/node_modules
RUN npm install -g playwright-core \
    && (PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=0 playwright-core install ffmpeg && chmod -R a+rX /opt/ms-playwright) \
    || echo "warning: Playwright's ffmpeg was not installed: yard-shot --record will not work"

# Runner helpers: PTY relay, the git credential helper, and the display and
# screenshot tools agents and people use from a terminal, yard-canvas,
# which asks the runner to put a repository file on the canvas, and yard,
# this workspace's projects and worktrees through the runner's link.
# A terminal is a login shell (`bash -l`): /etc/profile resets PATH to the
# system default, which drops /opt/yard/bin. /usr/local/bin is on that
# default, so the tools are linked there too.
# `free` reports the box's own memory limit (its cgroup), not the machine's; it is found before /usr/bin/free.
# `bun` (yard-bun.sh, before /usr/local/bin/bun) makes what an install creates writable to the other members.
COPY yard-pty.py askpass.sh yard-git-auth.py yard-display.sh yard-oom.sh yard-procs.sh yard-shot.ts yard-canvas.ts yard.ts yard-acp.ts yard-edit.ts yard-edit-guard.ts yard-check.js yard-bun.sh free /opt/yard/
# yard-acp resolves the ACP SDK from /opt/yard/node_modules: keep the version with apps/runner/package.json.
ARG ACP_SDK_VERSION=2.2.0
RUN npm install --prefix /opt/yard --no-save --no-package-lock @agentclientprotocol/sdk@${ACP_SDK_VERSION} \
    && chmod -R a+rX /opt/yard/node_modules
# yard-bun.sh runs /opt/bun/bin/bun by its full path, so /usr/local/bin/bun (for login shells) can point at it: no loop.
RUN chmod 755 /opt/yard/yard-bun.sh /opt/yard/yard-pty.py /opt/yard/askpass.sh /opt/yard/yard-git-auth.py /opt/yard/yard-display.sh /opt/yard/yard-procs.sh /opt/yard/free \
    && chmod 644 /opt/yard/yard-oom.sh \
    && ln -s /opt/yard/yard-oom.sh /etc/profile.d/yard-oom.sh \
    && mkdir -p /opt/yard/bin \
    && ln -s /opt/yard/yard-display.sh /opt/yard/bin/yard-display \
    && ln -s /opt/yard/free /opt/yard/bin/free \
    && ln -s /opt/yard/yard-bun.sh /opt/yard/bin/bun \
    && ln -sf /opt/yard/bin/bun /usr/local/bin/bun \
    && printf '#!/bin/sh\nexec bun /opt/yard/yard-shot.ts "$@"\n' > /opt/yard/bin/yard-shot \
    && printf '#!/bin/sh\nexec bun /opt/yard/yard-canvas.ts "$@"\n' > /opt/yard/bin/yard-canvas \
    && printf '#!/bin/sh\nexec bun /opt/yard/yard.ts "$@"\n' > /opt/yard/bin/yard \
    && printf '#!/bin/sh\nexec bun /opt/yard/yard-acp.ts "$@"\n' > /opt/yard/bin/yard-acp \
    && chmod 755 /opt/yard/bin/yard-shot /opt/yard/bin/yard-canvas /opt/yard/bin/yard /opt/yard/bin/yard-acp \
    && for tool in yard yard-acp yard-canvas yard-shot yard-display free; do ln -s "/opt/yard/bin/$tool" "/usr/local/bin/$tool"; done

# Boxes run as an arbitrary uid with HOME set to the workspace home. Package caches are pinned under $HOME/.cache
# (bun, npm, pnpm) by the runner when it starts a box (`cacheEnv` in apps/runner/src/box/manager.ts): $HOME is
# known only then, and it persists and moves with the workspace.
# Every bash a command runs in (`bash -c` from an agent CLI) sources yard-oom.sh, which names a memory kill in the
# command's own output; login shells (`bash -lc`) get it from /etc/profile.d. Cursor runs commands with `$SHELL -c`,
# which is sh without SHELL: bash, so it gets the hook too.
ENV PATH=/opt/yard/bin:/usr/local/bin:/usr/bin:/bin \
    GIT_TERMINAL_PROMPT=0 \
    SHELL=/bin/bash \
    BASH_ENV=/opt/yard/yard-oom.sh

CMD ["sleep", "infinity"]
