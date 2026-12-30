---
title: Behind Caddy
slug: install/behind-caddy
description: Run Yard hosting behind Caddy that holds ports 80 and 443.
section: Install
order: 6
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

1. In the machine's Hosting settings ([where they are](behind-proxy.md#settings)) choose **TLS: Behind another proxy**. The
   computer listens on `127.0.0.1:8443`.
2. Copy the **Caddy** tab into your Caddyfile. It reverse-proxies the wildcard
   and the bare domain to the listen address.
3. Wildcard certificates need DNS-01: a Caddy build with your DNS provider's
   module and `tls { dns <provider> … }`.
4. `caddy reload`, then **Test route**.

Caddy as a host process uses loopback. If Caddy runs in a container, use the
gateway of a network it is on; the doctor reads it and proposes the address.
