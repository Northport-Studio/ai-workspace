---
title: "YRD-ONLINE-001: This computer cannot reach Yard"
slug: troubleshooting/offline
description: The machine runs but has no connection to Yard.
section: Reference
order: 44
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/link.ts
  - apps/runner/src/cli/service-cmd.ts
  - apps/desktop/src/lib/screens/ProblemBanner.svelte
---

**Error `YRD-ONLINE-001`.** The machine is running but cannot connect to Yard. It keeps trying by itself and reconnects as soon as it can.

## Check

- Is the machine online? Open [useyard.app](https://useyard.app) in a browser.
- The machine dials **out** to `api.useyard.app` on port 443 over a WebSocket. It needs no open port of its own. A company firewall or proxy that blocks WebSockets stops it: ask for `api.useyard.app` to be allowed.
- A VPN that just connected or dropped can leave the old connection hanging: press **Restart Yard** in Yard Desktop, or run `yard runner service restart`.
- After a laptop wakes from sleep the machine reconnects within a minute.

`yard runner service logs` shows why the last connection attempt failed.

If it is your phone that has no connection, see [Yard on your phone](../install/phone.md).
