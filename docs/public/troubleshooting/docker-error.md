---
title: "YRD-DOCKER-005: Docker answered with an error"
slug: troubleshooting/docker-error
description: Docker reported a problem Yard does not recognise.
section: Reference
order: 34
updated: 2026-12-07
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/docker-install.ts
---

**Error `YRD-DOCKER-005`.** Docker answered `docker version` with an error Yard has no specific guide for. Yard shows Docker's own words under the error.

## What to try

1. Restart Docker Desktop (Yard for desktop offers **Start Docker Desktop**), or `sudo systemctl restart docker` on Linux. Then press **Check again** in setup, **Check this computer again** under **Settings → Help** in the app, or run `yard runner check`.
2. Restart the computer: Docker's background parts sometimes stay stuck after an update or sleep.
3. Search Docker's documentation for the exact message shown.
4. Still stuck? Press **Copy details for support** in Yard for desktop (under **Settings → Help**, or on the **Logs** page) and send it with your question. It holds the version, the checks and recent log lines, with tokens removed.
