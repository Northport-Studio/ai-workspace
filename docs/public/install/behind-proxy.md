---
title: Hosting behind another proxy
slug: install/behind-proxy
description: Run Yard hosting on a machine where another proxy already holds ports 80 and 443, check it with the hosting doctor, and find the setup page for your proxy.
section: Install
order: 4
updated: 2026-10-15
covers:
  - apps/runner/src/hosting/index.ts
  - apps/runner/src/hosting/docker.ts
  - apps/runner/src/hosting/doctor.ts
  - apps/runner/src/hosting/doctor-apply.ts
  - apps/runner/src/hosting/proxy.ts
  - apps/runner/src/cli/hosting.ts
  - packages/shared/src/protocol/behind-proxy.ts
  - packages/shared/src/protocol/hosting-doctor.ts
  - packages/shared/src/protocol/route-check.ts
  - packages/shared/src/slug.ts
  - apps/api/src/lib/apps/resolve.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/web/src/lib/runners/HostingDoctor.svelte
  - apps/web/src/lib/state/runner-hosting.svelte.ts
---

Some machines already run a reverse proxy (nginx, Caddy, Traefik, Coolify).
It holds ports 80 and 443, so the proxy Yard starts for hosting cannot have
them. Yard then runs **behind** the other proxy: that proxy keeps the ports
and the certificates and sends your domain on to the runner.

This page holds the concepts. The steps for your proxy are on its own page:

| Your setup | Page |
| --- | --- |
| Coolify (`coolify-proxy`) | [Run a runner on Coolify](coolify.md) |
| nginx | [Behind nginx](behind-nginx.md) |
| Caddy | [Behind Caddy](behind-caddy.md) |
| Traefik, not from Coolify | [Behind Traefik](behind-traefik.md) |
| By hand or systemd, no container | [Behind a proxy, by hand](behind-manual.md) |

## Ask the hosting doctor {#doctor-first}

If something does not work, start with the doctor. It answers "why, and what
do I change":

- the deployment mode it found (runner on the host, in a container, Coolify,
  another proxy on the host, or nothing else on 80/443), with the holder named;
- a checklist, each line ok, warn, fail or skipped with a one-line reason;
- a proposed change as a diff.

Run it in the Hosting settings (**Hosting doctor**) or on the machine:
`yard hosting doctor` (`--json` for the report as data).

**It is read-only.** It reads ports, containers and files, and asks the proxy
container to fetch the runner's own address. It writes nothing, saves nothing
and restarts nothing. A change is made only when you click **Apply** (or run
`yard hosting doctor --apply`) on the proposal it showed, and the route is
tested again after. If the situation changed since the report, Apply is
refused and you run the check again. Checks it cannot make (no Docker socket,
no permission to read the firewall) are listed as skipped with the reason.
It never changes firewall rules, networks or the proxy's own configuration.

## Modes {#modes}

| Mode | What it means | Typical fix |
| --- | --- | --- |
| Runner on the host, directly | Started by hand or by systemd. | Listen on `127.0.0.1:8443`; a proxy on the host reaches it there. |
| Runner in a container | Plain `docker run` or compose. | The proxy shares a network with it, or reaches the published port. |
| Coolify | `coolify-proxy` holds 80/443. | The proxy is in a container: use its network's gateway. |
| Proxy on the host | nginx, Caddy or Traefik as a host process. | Loopback is enough. |
| Standalone | Nothing else on 80/443. | Not behind a proxy; Yard's own proxy takes the ports. |

## The listen address {#listen}

A proxy on the host reaches `127.0.0.1:8443`. A proxy in a container cannot:
`127.0.0.1` there is the container. It needs an address of the host that its
network can reach, and that is the **gateway of a network the proxy is on**.
It differs from machine to machine (`172.17.0.1` on the default bridge, another
one on Coolify's `coolify` network), so there is no default: the doctor reads
the proxy container's networks and proposes the right one.

## What happens by itself {#detect}

When you turn hosting on and nobody chose a listen address, the runner checks
who holds the port it wants (443, and 80 with HTTP-01) and, if another
container or process holds it, listens on `127.0.0.1:8443` (the next free port),
turns TLS off, binds no port 80 and refuses any `Host` outside your verified
domains. A listen address or TLS mode that you chose is kept as it is.

## The wildcard route {#route}

With **TLS: Behind another proxy**, the Hosting settings show a ready config
for each verified domain (Traefik, nginx, Caddy tabs, nothing secret in it).
It sends `*.apps.example.com` and `apps.example.com` to the runner's listen
address at the lowest priority and passes the Host header on.

## Wildcard certificates need DNS-01 {#wildcard}

Every app gets its own name under the domain. One certificate for
`*.apps.example.com` covers them all, and Let's Encrypt only issues a
wildcard through the **DNS-01** challenge, so the proxy in front needs DNS-01
for your DNS provider (see your proxy's page). DNS records stay as on the
[Runner page](runner.md): the `_yard-verify` TXT record, and
`apps.example.com` and `*.apps.example.com` pointing at the server.

## Test route {#test-route}

**Test route** requests a sample host (`doctor-xxxxxx.apps.example.com`) the
way a visitor would and says what is missing.

| What it says | What it means | What to do |
| --- | --- | --- |
| `*.apps.example.com does not resolve` | DNS has no wildcard record. | Create it, pointing at the server. |
| `Nothing answered on https` | Port 443 is closed, or the record points elsewhere. | Open 443 to the proxy; check the record. |
| `certificate that does not cover *.apps.example.com` | No wildcard certificate. | Issue it with DNS-01. |
| `no router …` | The proxy has no route for the host. | Load the route file; check the entrypoint name. |
| `could not reach the runner (HTTP 502/503/504)` | The route matched, but the proxy cannot reach the listen address. | Run the hosting doctor: it names the proxy's network and the address to use. |
| `answered … but not as this runner` | Another route or site takes the name. | Give Yard's route a rule that matches, or remove the other. |

## Names {#names}

Browsers warn about "lookalike" addresses, and `api-useyard-app.apps.example.com`
reads like the domain `useyard.app`. Hosted names never end in a TLD-like
word:

- a name with a dot (`useyard.app`) loses its dots and TLD tail, and gets a
  short stable id (`useyard-3k9x2p`), so `useyard.app` and `useyard.io` stay
  apart;
- a name that is already dashed (`useyard-app`) loses a trailing `app`, `io`,
  `com`, `dev`… and gets the same id;
- every other name keeps its label.

The workspace and project name fields warn when a name looks like a domain.

An app that already runs under a lookalike address **keeps it**: changing it
would silently break the old link. The Apps page marks such an app and offers
**Rename**. The new address is shown first, and the app restarts under it; the
old address stops working.

## Security {#security}

- The runner listens on `127.0.0.1` by default, and only loopback or private
  addresses are accepted for the generated config. The doctor warns when the
  upstream is `0.0.0.0` or a public address.
- The runner's proxy accepts only hosts under your verified domains in this
  mode; any other `Host` gets a 404 from the proxy before any routing.
- The config contains no token and no secret. Yard never writes one into it.
- Traefik's file provider is trusted: whoever can write a file in the dynamic
  directory can route any host to any service. Keep that directory writable
  by root only.
- **Firewall.** Only the other proxy should reach the upstream port. When the
  runner listens on a gateway address, allow that network's subnet and deny
  the rest (`ufw deny 8443`, then `ufw allow from <subnet> to any port 8443`).
  Docker bypasses `ufw` for published ports: put the rule in the `DOCKER-USER`
  chain. A listener on `127.0.0.1` needs no rule. The doctor only reads these
  rules; it never changes them.
