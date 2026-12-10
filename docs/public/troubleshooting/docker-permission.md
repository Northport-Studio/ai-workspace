---
title: "YRD-DOCKER-003: This account may not use Docker"
slug: troubleshooting/docker-permission
description: Docker runs, but the account Yard runs as is not allowed to use it.
section: Reference
order: 32
updated: 2026-12-10
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/docker-install.ts
---

**Error `YRD-DOCKER-003`.** Docker runs, but the account Yard runs as may not use it. This happens on Linux, where Docker is limited to the `docker` group.

## Fix it (Linux)

1. Add the account to the group, as root or with `sudo`: `sudo usermod -aG docker <your user name>`.
2. Sign out and in again (or open a new SSH session). A shell that was open before keeps its old groups: `newgrp docker` works for that one shell.
3. Run `yard server check` again.

On a Mac or Windows with Docker Desktop this error means Docker Desktop was installed for another account on the computer: install it for yours, or start it while signed in as you.
