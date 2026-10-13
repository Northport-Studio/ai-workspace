---
title: Run a runner on Coolify
slug: install/coolify
description: Deploy a Yard runner as a Docker Compose resource on a Coolify server, and host apps on it next to Coolify's own proxy.
section: Install
order: 3
updated: 2026-10-13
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

By default the runner's proxy (`yard-proxy`) listens on port 443. On Coolify
that port belongs to `coolify-proxy`, so the proxy cannot start. The Hosting
settings show it under **On the machine**:

```
port 443 is taken by coolify-proxy: set another listen address in the runner's Hosting settings in Yard …
```

The settings also offer **Use 127.0.0.1:8443**. Choose it, or type a free
address in **Listen address**, then **Save hosting**. The runner moves the
proxy to that address at once, without a restart or a redeploy in Coolify.

Then choose how visitors reach your apps. You have two options.

### Option A: a free subdomain (no DNS) {#free-subdomain}

This is the simplest route, and it needs no open port.

1. **Listen address**: `127.0.0.1:8443`. It is reachable only from the
   server itself.
2. Turn on **Free subdomain on yrd.sh** and pick **Tunnel (no open port)**.
3. **Save hosting**.

Apps get names such as `web-x7k2.yrd.sh`. Visitors reach them through the
runner's outbound tunnel. You do not need DNS records, a certificate or a
firewall change on the server. **On the machine** should read *Proxy:
Running* and *Tunnel: Connected to the edge*.

### Option B: your own domain, served by Coolify's proxy {#own-domain}

Use this option when apps should live under your own domain, such as
`web-atlas.apps.example.com`. Coolify's Traefik holds the certificate and
passes requests on to the runner's proxy.

1. **Listen address**: `0.0.0.0:8443`, so `coolify-proxy` can reach it from
   its container. Close port 8443 to the internet in the server's firewall.
2. **Domain**: `apps.example.com`. Create the DNS records Yard lists: the
   `_yard-verify` TXT record, and `apps.example.com` and `*.apps.example.com`
   pointing at the server. Then choose **Verify**.
3. **TLS**: **Off**. The runner's proxy speaks plain http, and Coolify's
   proxy handles https.
4. **Save hosting**.
5. In Coolify, open **Servers → your server → Proxy → Dynamic
   Configurations** and add a file such as `yard.yaml`:

   ```yaml
   http:
     routers:
       yard:
         rule: "HostRegexp(`^(.+\\.)?apps\\.example\\.com$`)"
         entryPoints: [https]
         service: yard
         tls:
           certResolver: letsencrypt
           domains:
             - main: apps.example.com
               sans: ["*.apps.example.com"]
     services:
       yard:
         loadBalancer:
           passHostHeader: true
           servers:
             - url: "http://host.docker.internal:8443"
   ```

   A wildcard certificate needs a DNS challenge. Set one up for Coolify's
   proxy as Coolify's documentation describes, or list each app's name under
   `sans` and use the default resolver. If `host.docker.internal` does not
   resolve in `coolify-proxy`, use the Docker bridge address, usually
   `http://172.17.0.1:8443`.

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
| `port 443 is taken by coolify-proxy` | Set **Listen address** as in step 3. |
| `port 8443 is taken by …` | Another resource publishes 8443. Pick another free port, such as `127.0.0.1:9443`. |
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
