---
title: "YRD-DISK-001: Not enough free disk space"
slug: troubleshooting/disk-space
description: Yard needs room for the workspace image and your repositories.
section: Reference
order: 39
updated: 2026-12-06
covers:
  - packages/shared/src/runner-errors.ts
  - packages/shared/src/sizing.ts
  - apps/server/src/deps/check.ts
---

**Error `YRD-DISK-001`.** The disk that holds Yard's folder has less free space than a computer needs: about 4 GB for the workspace image, plus your repositories and what their builds write.

## Fix it

- Free some space on that disk, then press **Check again**.
- Or choose a folder on another disk: in Yard for desktop under *Choose a folder*, or `yard runner up --data-dir <folder>`.
- Docker keeps old images and build caches: Docker Desktop → *Troubleshoot → Clean / Purge data*, or `docker system prune` (it removes stopped containers and unused images, not your workspace files).

The sizes Yard checks against are on [Connect a computer](/docs/install/runner).
