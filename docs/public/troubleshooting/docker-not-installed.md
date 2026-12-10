---
title: "YRD-DOCKER-001: No container engine is installed"
slug: troubleshooting/docker-not-installed
description: Yard runs each workspace in a container, and this computer has no container engine yet.
section: Reference
order: 30
updated: 2026-12-10
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/docker-install.ts
---

**Error `YRD-DOCKER-001`.** Yard runs each workspace in its own container, so the computer needs a container engine. None was found.

## Fix it

- **Yard Desktop:** press **Install** next to *Container engine*. On Windows, Yard installs Docker Desktop with `winget` and Windows asks once for an administrator. On a Mac, Yard downloads Docker Desktop for your processor and opens it. Then start Docker Desktop once and accept its terms.
- **In a terminal:** run `yard server install docker`, or install [Docker Desktop](https://docs.docker.com/get-docker/) yourself. On Linux as root, `yard server up` offers Docker Engine (`get.docker.com`).

OrbStack, Colima and Rancher Desktop work too: Yard uses whatever answers `docker version`.

## If it still says not installed

- Close and reopen Yard Desktop, or open a new terminal: a program installed a moment ago is not on the `PATH` of windows that were already open.
- Run `yard server check` and look at the *Container engine* line.

Cannot use a container engine at all? A computer can run **without containers** (`yard server up --mode direct`), but agents then run with your account and your files in reach: read [Connect a computer](/docs/install/runner) first.
