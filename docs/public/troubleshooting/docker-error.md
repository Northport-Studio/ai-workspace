---
title: "YRD-DOCKER-005: Docker answered with an error"
slug: troubleshooting/docker-error
description: Docker reported a problem Yard does not recognise.
section: Reference
order: 34
updated: 2026-11-11
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/docker-install.ts
---

**Error `YRD-DOCKER-005`.** Docker answered `docker version` with an error Yard has no specific guide for. Yard shows Docker's own words under the error.

## What to try

1. Restart Docker Desktop (or `sudo systemctl restart docker` on Linux), then press **Check again**.
2. Restart the computer: Docker's background parts sometimes stay stuck after an update or sleep.
3. Search Docker's documentation for the exact message shown.
4. Still stuck? Press **Copy details for support** in Yard for desktop and send it with your question. It holds the version, the checks and recent log lines, with tokens removed.
