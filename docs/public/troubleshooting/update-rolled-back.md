---
title: "YRD-UPDATE-001: An update did not start, so the previous version was put back"
slug: troubleshooting/update-rolled-back
description: The new version did not come online in time, so Yard went back to the one that worked.
section: Reference
order: 46
updated: 2026-12-07
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/desktop-update.ts
---

**Error `YRD-UPDATE-001`.** Yard for desktop updates itself without asking (unless you turned **Automatic updates** off): it downloads a new version, checks its signature, and installs it while no agent is working. This time the new version did not come online within two minutes, so the app put the previous version back. Your workspaces run on the version that worked.

## What happens next

Yard tries the same version again at its next check (every six hours) and skips it after two failed tries, until a newer one is out. Nothing for you to do.

## If it keeps happening

- Look at **Settings → Updates** in the app: its list of recent updates says which version was put back and why. The **Logs** page shows what Yard wrote meanwhile.
- **Check for updates** on the error looks for a version now instead of waiting for the next check.
- A firewall that blocks the new program from connecting is the most common cause on Windows: allow *Yard* when Windows asks.
- `yard runner service logs` shows what the new version said before it was put back.
