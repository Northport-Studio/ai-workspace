---
title: "YRD-ONLINE-001: This computer cannot reach Yard"
slug: troubleshooting/offline
description: The runner runs but has no connection to Yard.
section: Reference
order: 44
updated: 2026-11-11
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/link.ts
---

**Error `YRD-ONLINE-001`.** The runner is running but cannot connect to Yard. It keeps trying by itself and reconnects as soon as it can.

## Check

- Is the computer online? Open [useyard.app](https://useyard.app) in a browser.
- The runner dials **out** to `api.useyard.app` on port 443 over a WebSocket. It needs no open port of its own. A company firewall or proxy that blocks WebSockets stops it: ask for `api.useyard.app` to be allowed.
- A VPN that just connected or dropped can leave the old connection hanging: press **Restart Yard**.
- After a laptop wakes from sleep the runner reconnects within a minute.

`yard runner service logs` shows why the last connection attempt failed.
