---
title: Behind Traefik
slug: install/behind-traefik
description: Run Yard hosting behind a plain Traefik, not the one Coolify manages.
section: Install
order: 7
updated: 2026-12-30
covers:
  - apps/runner/src/hosting/doctor.ts
  - packages/shared/src/protocol/behind-proxy.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
---

Read [Hosting behind another proxy](behind-proxy.md) first for the concepts.
When something fails, run `yard hosting doctor`: it is read-only and names
what to change.

## Steps

1. In the machine's Hosting settings ([where they are](behind-proxy.md#settings)) choose **TLS: Behind another proxy**.
2. Copy the **Coolify / Traefik** tab into a file in Traefik's dynamic configuration
   directory (the one the file provider watches). The router has priority 1,
   so exact `Host()` routers of your other services win.
3. Check the entrypoint name (`websecure` or `https`) and the certificate
   resolver in the file, and give the resolver a DNS-01 challenge for the
   wildcard.
4. Traefik reloads the file by itself. Run **Test route**.

A Traefik in a container cannot reach the host's `127.0.0.1`. The doctor finds
the dynamic directory from the container's bind mounts and the gateway from its
networks, and proposes both.
