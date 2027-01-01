---
title: "YRD-TOKEN-001: Yard did not accept this computer"
slug: troubleshooting/token-refused
description: The sign-in this computer was set up with was refused.
section: Reference
order: 42
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/cli.ts
  - apps/web/src/lib/settings/sections/machines/**
  - apps/runner/src/cli/config-cmd.ts
---

**Error `YRD-TOKEN-001`.** Yard refused this computer's token. Usually the machine was removed in Yard (**Settings**, **Machines**), or its token was rotated while this computer was off.

## Fix it

- **Yard for desktop:** press **Connect again**. The app registers the computer again and keeps your workspaces' files.
- **In a terminal:** if you have the machine's new token, run `yard runner config set token <token>`; Yard checks it before it saves it. Otherwise join again: in **Settings**, **Machines**, press **Add a machine**, **Make a code**, and run the command it shows on this computer.

The background service stops retrying after this error (exit code 78), so it does not flood Yard with refused connections.
