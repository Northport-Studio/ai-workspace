---
title: Run a runner on Coolify
slug: install/coolify
description: Deploy a Yard runner as a Docker Compose resource on a Coolify server, and host apps on it next to Coolify's own proxy.
section: Install
order: 3
updated: 2026-10-15
covers:
  - docker-compose.runner.yml
  - apps/runner/src/config.ts
  - apps/runner/src/hosting/index.ts
  - apps/runner/src/hosting/docker.ts
  - apps/runner/src/cli/hosting.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/web/src/lib/state/runner-hosting.svelte.ts
---

A server that runs [Coolify](https://coolify.io) can also be a Yard runner.
The runner runs as a container that Coolify deploys. It starts each workspace
in a container of its own through the server's Docker. This page covers
deploying it and hosting apps on it. Coolify's proxy already holds ports 80
and 443, so hosting needs one extra setting.

## Before you start

- A Coolify server running Linux, with at least the resources in
  [Sizing](runner.md#sizing). Workspaces and apps share the server with
  everything else Coolify runs.
- An organization in Yard where you are an admin, to register the runner.

## 1. Register the runner in Yard

On your organization's **Runners** page, choose **Register runner**, give it
a name and pick **Docker Compose**. Yard shows the compose file and two
values: `RUNNER_API_URL` and `RUNNER_TOKEN`. Keep the page open. The token is
shown only once.

## 2. Deploy it in Coolify

1. In Coolify, add a resource to a project and choose **Docker Compose
   Empty**.
2. Paste the compose file from Yard. The API also serves it at
   `https://api.useyard.app/runner-compose.yml`.
3. Under **Environment Variables**, set `RUNNER_API_URL` and `RUNNER_TOKEN`
   to the values Yard showed. Leave `RUNNER_DATA_DIR` unset, as explained in
   [Docker Compose](runner.md#docker-compose).
4. Do not add a domain to the resource. The runner opens no web port, and it
   connects out to Yard.
5. Deploy. The runner shows as **Online** in Yard within a minute.

If Yard shows a red notice about the data directory, see
[When the data directory is wrong](runner.md#when-the-data-directory-is-wrong).

## 3. Turn on hosting

Open the runner's **Settings** in Yard and turn **Hosting** on.

On Coolify, port 443 belongs to `coolify-proxy`. The runner notices that on
its own and goes **behind** it: it listens on the first free port from `127.0.0.1:8443` (and keeps it), turns TLS off
and takes no port 80. The Hosting settings say so (*Found coolify-proxy on
the port, so this runner went behind it by itself*). If you had chosen
another address yourself, they name the holder and offer **Run behind another
proxy** instead. The page [Hosting behind Coolify or another
proxy](behind-proxy.md) explains each part.

Then choose how visitors reach your apps. You have two options.

### Option A: a free subdomain (no DNS) {#free-subdomain}

This is the simplest route, and it needs no open port, and no domain.

1. Turn on **Free subdomain on yrd.sh** and pick **Tunnel (no open port)**.
2. **Save hosting**.

Apps get names such as `web-x7k2.yrd.sh`. Visitors reach them through the
runner's outbound tunnel. You do not need DNS records, a certificate or a
firewall change on the server. **On the machine** should read *Proxy:
Running* and *Tunnel: Connected to the edge*.

### Option B: your own domain, served by Coolify's proxy {#own-domain}

Use this option when apps should live under your own domain, such as
`web-atlas.apps.example.com`. Coolify's Traefik holds the certificate and
passes requests on to the runner.

1. **Domain**: `apps.example.com`. Create the DNS records Yard lists: the
   `_yard-verify` TXT record, and `apps.example.com` and `*.apps.example.com`
   pointing at the server. Then choose **Verify**.
2. **TLS**: **Behind another proxy** (already chosen when it was detected).
   **Save hosting**.
3. `coolify-proxy` is a container, so it cannot reach the runner's
   `127.0.0.1`. In the **Behind another proxy** block choose **Proxy in a
   container (Docker bridge)**. The settings then show the address (usually
   `172.17.0.1:8443`). Set it as **Listen address** and save again, and close
   that port to the internet in the server's firewall.
4. Copy the **Coolify / Traefik** config and save it on the server as
   `/data/coolify/proxy/dynamic/yard-<runner>.yaml` (the settings show the
   exact name; each runner has its own file). Coolify's Traefik loads it
   without a restart. It has a low-priority router, so Coolify's own apps
   are not affected.
5. Give Coolify's proxy a **wildcard certificate** for `apps.example.com` and
   `*.apps.example.com` with the DNS-01 challenge (see [Wildcard
   certificates](behind-proxy.md#wildcard)). HTTP-01 cannot issue a wildcard.
6. Choose **Test route**. It reports whether the wildcard reaches the runner
   and what is missing: DNS, the router, or the certificate.

## More than one runner on the server

Every runner needs its own listen port (8443, 8444, …, chosen once and kept),
its own `yard-<runner>.yaml` file, and its own domain or subdomain zone:
one wildcard domain maps to exactly one runner. If the port of a runner
changes, the settings show that the Coolify file is stale and offer the
updated YAML. See [Several runners on one
server](behind-proxy.md#several).

## When hosting does not start

Run the doctor inside the runner's container. In Coolify, open the
resource's **Terminal**:

```sh
yard runner hosting doctor
```

The doctor prints the listen address in use and where it came from: the
runner's Hosting settings in Yard, `RUNNER_HOSTING_LISTEN`, the machine's
config.json, or the default. It names any container that holds the port.
Common causes:

| What you see | What to do |
| --- | --- |
| `port 443 is taken by coolify-proxy` | Choose **Run behind another proxy** (or leave the listen address empty so the runner picks it). |
| Test route says *no available server* or *no router* | Coolify's Traefik did not load the `yard-<runner>.yaml` file, or its entrypoint is not `https`. See [Check it](behind-proxy.md#doctor). |
| `port 8443 is taken by …` | Another resource or runner holds the port this runner chose earlier. The settings suggest the next free one: apply it, save, and copy the updated file. |
| The **Listen address** hint says the machine sets another one | The resource's environment has `RUNNER_HOSTING_LISTEN`, or someone ran `yard runner hosting set --listen` on the machine. The machine's value wins. Remove the variable and redeploy, or run `yard runner hosting set --listen yard` and restart the runner. |
| The hint says the runner is too old | Restart the resource. The runner fetches the newest build when it starts. Or set `RUNNER_HOSTING_LISTEN=127.0.0.1:8443` in Coolify and redeploy. |
| *Tunnel: Cannot reach the edge* | The server must be able to make outgoing https connections to `edge.yrd.sh`. |

## Setting the address on the machine instead

You can also set the address on the server, without Yard. Add it to the
resource's environment in Coolify and redeploy:

```
RUNNER_HOSTING_LISTEN=127.0.0.1:8443
```

The machine's value wins over the one set in Yard, and the **Listen
address** field says so. To change the address from Yard again, remove the
variable and redeploy.
