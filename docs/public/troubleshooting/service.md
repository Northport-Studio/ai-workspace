---
title: "YRD-SERVICE-001: Yard could not start in the background"
slug: troubleshooting/service
description: The background service that keeps this computer online did not start.
section: Reference
order: 43
updated: 2026-12-10
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/service.ts
---

**Error `YRD-SERVICE-001`.** Yard runs in the background (a launch agent on a Mac, a scheduled task on Windows, a systemd unit on Linux) so your workspaces stay online after you close the app. That service did not start.

## Fix it

- **Yard for desktop:** press **Restart Yard**.
- **In a terminal:** `yard runner service status` says what the service manager reports and shows the last log lines; `yard runner service install` installs it again.

## Common causes

- **Linux, a dedicated account without a login session:** user services need lingering, `loginctl enable-linger <user>`. See [Connect a computer](/docs/install/runner).
- **The computer's Yard service exits at once with code 78:** its token was refused, see [YRD-TOKEN-001](/docs/troubleshooting/token-refused).
- **It starts, then stops at once because the server no longer accepts its version:** Yard for desktop shows that as [YRD-UPDATE-002](/docs/troubleshooting/runner-outdated), with the line the runner logged.
- **Mac, after moving the app:** open Yard for desktop once from its new place so the service points at it.
