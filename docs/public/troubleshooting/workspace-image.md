---
title: "YRD-IMAGE-001: The workspace image could not be prepared"
slug: troubleshooting/workspace-image
description: Downloading or building the image every workspace starts from failed.
section: Reference
order: 41
updated: 2026-11-11
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/cli.ts
---

**Error `YRD-IMAGE-001`.** Every workspace container starts from one image (about 4 GB once unpacked). Preparing it failed, most often because the download was cut off or the disk filled up.

## Fix it

- **Yard for desktop:** press **Try again**. The parts already downloaded are kept.
- **In a terminal:** `yard runner setup --rebuild`.

## If it keeps failing

- Check free space: see [YRD-DISK-001](/docs/troubleshooting/disk-space).
- A company proxy or VPN can block the download: try another network once.
- Docker Desktop must be running: see [YRD-DOCKER-002](/docs/troubleshooting/docker-not-running).
