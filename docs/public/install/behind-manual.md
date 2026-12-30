---
title: Behind a proxy, by hand
slug: install/behind-manual
description: Run Yard hosting behind a proxy on a machine where Yard is started by hand or by systemd, without Docker.
section: Install
order: 8
updated: 2026-12-30
covers:
  - apps/runner/src/hosting/doctor.ts
  - packages/shared/src/protocol/behind-proxy.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
---

Read [Hosting behind another proxy](behind-proxy.md) first for the concepts.
When something fails, run `yard hosting doctor`: it is read-only and names
what to change.

## When this applies

Yard runs directly on the machine (by hand or under systemd) and the other
proxy runs on the host too. There is no Docker or compose in this picture.

## Steps

1. Set the listen address to `127.0.0.1:8443` and TLS to **Behind another
   proxy** (Hosting settings, [where they are](behind-proxy.md#settings), or `yard runner hosting set --listen
   127.0.0.1:8443`).
2. Copy the config for your proxy from the Hosting settings into the proxy's
   configuration and reload it.
3. Give the proxy a DNS-01 wildcard certificate.
4. Run `yard hosting doctor`. With no Docker the checks that need it are
   listed as skipped, with the reason; the rest still run.

The proxy and Yard are on the same host, so loopback is enough and the
doctor proposes no change.
