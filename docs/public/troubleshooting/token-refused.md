---
title: "YRD-TOKEN-001: Yard did not accept this computer"
slug: troubleshooting/token-refused
description: The sign-in this computer was set up with was refused.
section: Reference
order: 42
updated: 2026-12-07
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/cli.ts
---

**Error `YRD-TOKEN-001`.** Yard refused this computer's token. Usually the computer was removed in Yard (Computers page), or its token was rotated while this computer was off.

## Fix it

- **Yard for desktop:** press **Connect again**. The app registers the computer again and keeps your workspaces' files.
- **In a terminal:** in Yard open **Computers**, the computer's settings, then **Machine and token → Rotate token**, copy the new token, and run `yard runner config set token <token>`. A removed computer needs a new token: register it again on the **Computers** page, then `yard runner up --token <token>`.

The background service stops retrying after this error (exit code 78), so it does not flood Yard with refused connections.
