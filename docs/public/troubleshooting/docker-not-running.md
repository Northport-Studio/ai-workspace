---
title: "YRD-DOCKER-002: The container engine is not running"
slug: troubleshooting/docker-not-running
description: Docker is installed but stopped, so Yard cannot start your workspaces.
section: Reference
order: 31
updated: 2026-11-11
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/docker-install.ts
---

**Error `YRD-DOCKER-002`.** Docker is installed but not running, so your workspaces are offline. Your files are safe: they can still be read in the browser.

## Fix it

- **Yard for desktop:** press **Start Docker Desktop**. Yard checks again every 30 seconds and the warning goes away on its own once Docker answers.
- **By hand:** open Docker Desktop (Start menu on Windows, Applications on a Mac) and wait until it says **Engine running**. On Linux: `sudo systemctl enable --now docker`.

## If it does not start

1. **Windows says WSL needs updating:** see [YRD-WSL-001](/docs/troubleshooting/wsl).
2. **Docker says virtualization is not enabled:** see [YRD-VIRT-001](/docs/troubleshooting/virtualization).
3. **It starts and stops again:** quit Docker Desktop, start it again, and look at its own troubleshooting page (the bug icon in its window). *Reset to factory defaults* there deletes Docker's images, which Yard downloads again.
4. Docker Desktop can start with your computer: *Settings → General → Start Docker Desktop when you sign in*. Yard for desktop starts it for you when it is set up.
