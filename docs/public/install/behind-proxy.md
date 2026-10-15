---
title: Hosting behind Coolify or another proxy
slug: install/behind-proxy
description: Run Yard hosting on a machine where Coolify's Traefik, nginx or Caddy already holds ports 80 and 443, with every app under one domain.
section: Install
order: 4
updated: 2026-10-15
covers:
  - apps/runner/src/hosting/index.ts
  - apps/runner/src/hosting/docker.ts
  - apps/runner/src/hosting/proxy.ts
  - apps/runner/src/cli/hosting.ts
  - packages/shared/src/protocol/behind-proxy.ts
  - packages/shared/src/protocol/route-check.ts
  - packages/shared/src/slug.ts
  - apps/api/src/lib/apps/resolve.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/web/src/lib/state/runner-hosting.svelte.ts
---

Some machines already run a reverse proxy: Coolify's `coolify-proxy`
(Traefik), nginx or Caddy. It holds ports 80 and 443, so the proxy Yard
starts for hosting cannot have them. Yard then runs **behind** the other
proxy. The other proxy keeps the ports and the certificates and sends your
domain on to the runner.

This page explains what the runner does by itself and what you add to the
other proxy. The Coolify install is on [Run a runner on Coolify](coolify.md).

## What happens by itself {#detect}

When you turn hosting on and nobody chose a listen address, the runner checks
who holds the port it wants (443, and 80 with HTTP-01). It looks at Docker
(`docker ps`) first and then at the host (`ss`). If another container or
process holds it, the runner:

- listens on `127.0.0.1:8443` (the next free port when 8443 is taken), never
  on `0.0.0.0`;
- turns TLS off on its side and binds no port 80, so there is no HTTP-01;
- refuses any `Host` outside your verified domains before it routes;
- says so in the Hosting settings: *Found coolify-proxy on the port, so this
  runner went behind it*.

A listen address or TLS mode that you chose (in Yard, in
`RUNNER_HOSTING_LISTEN`, or on the machine) is kept as it is. Detection never
picks `0.0.0.0` on its own.

If the port was taken and you set the address yourself, the settings name the
owner (*Port 443 is held by coolify-proxy*) and offer **Run behind another
proxy**: one click sets `127.0.0.1:8443` and TLS off.

## Put the config into the other proxy {#snippet}

With **TLS: Behind another proxy**, the Hosting settings show a ready config
for each of your verified domains, with tabs for Coolify / Traefik, nginx and
Caddy, and a **Copy** button. Nothing in it is secret.

**Coolify / Traefik.** Save it as `/data/coolify/proxy/dynamic/yard.yaml` on
the Coolify server (Coolify's *Proxy → Dynamic Configurations* does the same).
The file holds:

- a router with the rule `HostRegexp(`^.+\.apps\.example\.com$`) ||
  Host(`apps.example.com`)` at **priority 1**, the lowest, so the exact
  `Host()` routers Coolify writes for its own apps always win;
- `tls.domains` with the wildcard (`*.apps.example.com`), and `certResolver`
  when you give one;
- a service whose URL is the runner's listen address, with the Host header
  passed on.

The entrypoint is `https` (Coolify's name) and the resolver `letsencrypt`;
change them in the file if yours differ.

**The proxy runs in a container.** `127.0.0.1` inside `coolify-proxy` is the
container itself, not the machine. Choose **Proxy in a container (Docker
bridge)** next to the config: it writes the bridge address
(for example `172.17.0.1:8443`). Make the runner listen on that address and
close the port to everything but the proxy (see [Firewall](#security)).

## Behind an existing proxy {#existing}

Where the runner listens depends on what holds port 443 on the machine. The
runner detects it and proposes the address; the "Run behind it" button in the
runner's Hosting settings applies it.

| What holds 443 | Runner listens on | Why |
|---|---|---|
| A container (Coolify's Traefik, a Caddy or nginx container) | `<bridge gateway>:8443`, for example `172.17.0.1:8443` | The proxy container reaches the host through the Docker bridge gateway, not through its own loopback. Falls back to `127.0.0.1:8443` when no gateway is found. |
| A process on the host (nginx, Caddy as a service) | `127.0.0.1:8443` | The proxy and the runner share the host's loopback. |
| Nothing | `0.0.0.0:443` | No other proxy: the runner serves visitors itself. |

### Which 502 is it? {#502}

- **Cloudflare's own 502 page** (a Cloudflare-branded error): Cloudflare
  could not reach your origin, which is the other proxy. Check that it is
  running and that its router for the host exists.
- **Plain text from Yard**, with one of these messages, means the other proxy
  did reach the runner:
  - *The app did not answer.* / *The app refused the connection.*: the app's
    container is stopped or not listening on its port.
  - *This app's runner is not connected right now.* / *…not reachable right
    now.*: the edge (tunnel mode) has no live connection to the runner.

### Check the hop from the proxy {#verify}

From inside the other proxy's container, send a request to the listen address
with the app's host:

```sh
docker exec <proxy-container> curl -sS -H 'Host: app.example.com' http://172.17.0.1:8443/
```

A response from the app, or Yard's own sign-in redirect, means the runner is
reachable. A connection error means the address is wrong or a firewall blocks
the bridge subnet ([Security](#security)).

### Several apps on one port {#same-port}

Two apps that both listen on `5173` do not conflict. Each app runs in its own
container and the runner routes by `Host()`, so
`one.example.com` and `two.example.com` each reach their own app.

After you open an app from Yard, the runner redirects to the app's own
`https://` address, whatever address the other proxy used to reach the runner.

## Wildcard certificates need DNS-01 {#wildcard}

Every app gets its own name under the domain. One certificate for
`*.apps.example.com` covers them all, and Let's Encrypt only issues a
wildcard through the **DNS-01** challenge. HTTP-01, which answers on port 80
for one name at a time, cannot. So the proxy in front needs DNS-01 for your
DNS provider:

- **Coolify**: add the provider's DNS challenge to the proxy's static
  configuration (a `certificatesResolvers.letsencrypt.acme.dnsChallenge`
  block with the provider and its API token in the container's environment),
  as Coolify's documentation describes.
- **Caddy**: a build with your DNS provider's module and
  `tls { dns <provider> … }`.
- **nginx**: `certbot` with the provider's DNS plugin.

When the runner's TLS mode is HTTP-01, the settings remind you of this.
HTTP-01 also needs port 80, which the other proxy holds, so it cannot be the
runner's own mode here.
Yard's own `dns01` mode (Cloudflare) is unchanged: it is for a runner that
holds the ports itself.

DNS records stay as on the [Runner page](runner.md): the `_yard-verify` TXT
record, and `apps.example.com` and `*.apps.example.com` pointing at the
server.

## Check it {#doctor}

**Test route**, in the Hosting settings, makes a request to a sample host
(`doctor-xxxxxx.apps.example.com`) the way a visitor would, and says what is
missing. On the machine, `yard runner hosting doctor` does the same and adds
the upstream test: it asks the other proxy's container to open the runner's
address.

| What it says | What it means | What to do |
| --- | --- | --- |
| `*.apps.example.com does not resolve` | DNS has no wildcard record. | Create `*.apps.example.com` pointing at the server. |
| `Nothing answered on https` | Port 443 is closed, or the record points elsewhere. | Open 443 to the other proxy; check the record. |
| `certificate that does not cover *.apps.example.com` | The proxy has no wildcard certificate. | Issue it with DNS-01 and list `domains` in the router. |
| `no router … "404 page not found" / no available server` | Traefik has no router for the host. | Load the file, check the entrypoint name, and that no router outranks it. |
| `could not reach the runner (HTTP 502/503)` | The router matched but the upstream is wrong. | Use the bridge address for a containerised proxy; allow the port. |
| `answered … but not as this runner` | Another router or site takes the name. | Give Yard's router a rule that matches, or remove the other. |

## "No available server" {#no-server}

Traefik answers *no available server* (or `404 page not found`) when no
router matched the host. The runner never saw the request. Check, in this
order:

1. The file is loaded: it is in Traefik's dynamic directory (Coolify: *Proxy →
   Dynamic Configurations*), and the proxy's log shows no error for it.
   Choose **Restart Proxy** if Traefik did not pick it up.
2. The router's `entryPoints` names an entrypoint that exists (`https` on
   Coolify).
3. The rule matches the host you opened: the domain is the verified one.
4. No router with a higher priority claims the name. Yard's router has
   priority 1 on purpose.

**Test route** and `yard runner hosting doctor` run these checks for a sample
host. The provider-specific steps for Coolify are on [Run a runner on
Coolify](coolify.md#route).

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

Chrome's *Did you mean …?* warning appears because app hostnames are
`<app>-<workspace>.<domain>`. A workspace named like a domain, such as
`useyard.app`, gives `api-useyard-app`, which reads like it. To avoid it,
rename the workspace slug or the app so it carries no domain-like ending.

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
- **Firewall.** Only the other proxy should reach the upstream port. For
  `ufw`: `ufw deny 8443`, then allow the bridge subnet:
  `ufw allow from 172.17.0.0/16 to any port 8443`. Docker bypasses `ufw` for
  published ports: put the rule in the `DOCKER-USER` chain
  (`iptables -I DOCKER-USER -p tcp --dport 8443 ! -s 172.17.0.0/16 -j DROP`).
  A listener on `127.0.0.1` needs no rule.
