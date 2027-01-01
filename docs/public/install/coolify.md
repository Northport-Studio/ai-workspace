---
title: Run a computer on Coolify
slug: install/coolify
description: Deploy a Yard computer as a Docker Compose resource on a Coolify server, and host apps on it next to Coolify's own proxy.
section: Install
order: 3
updated: 2026-12-30
covers:
  - compose.yml
  - apps/api/src/lib/install-scripts.ts
  - apps/runner/src/config.ts
  - apps/runner/src/hosting/index.ts
  - apps/runner/src/hosting/docker.ts
  - apps/runner/src/cli/hosting.ts
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/web/src/lib/state/runner-hosting.svelte.ts
---

A server that runs [Coolify](https://coolify.io) can also be a Yard computer.
Yard runs there as a container that Coolify deploys. It starts each workspace
in a container of its own through the server's Docker. This page covers
deploying it and hosting apps on it. Coolify's proxy already holds ports 80
and 443, so hosting needs one extra setting.

## Before you start

- A Coolify server running Linux, with at least the resources in
  [Sizing](runner.md#sizing). Workspaces and apps share the server with
  everything else Coolify runs.
- An organization in Yard where you are an admin, to make the machine its
  computer (or just yourself, for a personal computer).

## 1. Get the compose file

Yard serves it at `https://api.useyard.app/runner-compose.yml` (a
self-hosted Yard at its own address). It needs no token.

## 2. Deploy it in Coolify

1. In Coolify, add a resource to a project and choose **Docker Compose
   Empty**.
2. Paste the compose file. Leave `RUNNER_DATA_DIR` unset, as explained in
   [Docker Compose](runner.md#docker-compose); set `YARD_SERVER` only
   for a self-hosted Yard.
3. Do not add a domain to the resource. The computer opens no web port, and it
   connects out to Yard.
4. Deploy, and open the resource's log. The first start prints a code and a
   link (`Code K7QM-4P2X`, `Open https://useyard.app/connect?code=…`).
5. Open the link where you are signed in to Yard, check the code, choose
   **Run workspaces and agents' commands on it**, pick **Who can use it**
   (your organization, or **Only me**) and confirm. The machine keeps its
   token in `/var/lib/yard` and shows under **Settings**, **Machines** within
   a minute.

A machine that already has a token works the same: set `YARD_SERVER` and
`RUNNER_TOKEN` under **Environment Variables** to its values.

If Yard shows a red notice about the data directory, see
[When the data directory is wrong](runner.md#when-the-data-directory-is-wrong).

## 3. Turn on hosting

Hosting is turned on in the machine's Hosting settings, which are not on the
new **Settings**, **Machines** page yet: see
[where the Hosting settings are](behind-proxy.md#settings) for what you can set
on the machine itself.

### Why it shows "Down" on Coolify {#why-down}

`coolify-proxy` (Traefik) owns ports 80 and 443 on the server. Yard's own
proxy wants 443, and port 80 as well with TLS **Automatic (HTTP-01)**, so it
cannot start. The computer then shows the proxy as **Down** with *port 80 is
taken by coolify-proxy* (or 443). Hosting has to run **behind** Coolify's
proxy: Yard listens on a private address with TLS off, and Coolify's Traefik
terminates TLS and forwards your domain to it.

When nobody chose a listen address, the computer does this by itself: it listens
on the first free port from `127.0.0.1:8443` (and keeps it), turns TLS off and
takes no port 80. The settings say so
(*Found coolify-proxy on the port, so this computer went behind it by
itself*). If the settings still show **Down**, set it by hand:

1. Set the **Listen address** to `127.0.0.1:8443` (or the bridge address from
   [step 5](#upstream)), or set `RUNNER_HOSTING_LISTEN` on the resource (see
   [Setting the address on the machine instead](#machine)).
2. Set **TLS** to **Behind another proxy** (`off`).
3. **Save hosting**.

Both are needed. A listen address alone leaves TLS on HTTP-01, which still
asks for port 80. **TLS: Automatic (HTTP-01)** cannot work behind Coolify:
the certificate challenge needs port 80, and Coolify's proxy holds it.
Coolify's Traefik issues the certificates instead (see [step 6](#certificates)).

**Free subdomain** and **Tunnel (no open port)** only affect the free
`yrd.sh` name. They do not move a custom domain behind Coolify: a custom
domain always needs the listen address and TLS settings above.

Then choose how visitors reach your apps.

### Option A: a free subdomain (no DNS) {#free-subdomain}

This is the simplest route. It needs no open port, no domain and no change in
Coolify.

1. Turn on **Free subdomain on yrd.sh** and pick **Tunnel (no open port)**.
2. **Save hosting**.

Apps get names such as `web-x7k2.yrd.sh`. Visitors reach them through the
computer's outbound tunnel. **On the machine** should read *Proxy: Running* and
*Tunnel: Connected to the edge*.

### Option B: your own domain, served by Coolify's proxy {#own-domain}

Use this option when apps should live under your own domain, such as
`web-atlas.apps.example.com`. Steps 1 to 7 below are all needed.

#### 1. DNS records

The computer's Hosting settings list the records. In your DNS provider:

1. Add the `_yard-verify` TXT record shown there, then choose **Verify**.
2. Point `apps.example.com` and `*.apps.example.com` at the server: an `A`
   (and `AAAA`) record to its IP address, or a `CNAME` to a name that
   resolves to it.

#### 2. Hosting settings

Listen address and TLS as in [Why it shows "Down"](#why-down). In the
**Behind another proxy** block, the settings show the Coolify / Traefik config
for your verified domain.

#### 3. Add the wildcard route in Coolify {#route}

1. In Coolify, open **Servers**, choose your server, then **Proxy**, then
   **Dynamic Configurations**.
2. Choose **Add**.
3. Set the file name to `yard-<runner>.yaml` (the settings show the exact
   name; each computer has its own file).
4. Paste the config from the Yard settings (**Copy**). It looks like this
   (the upstream URL is explained in [step 5](#upstream)):

   ```yaml
   http:
     routers:
       yard-apps-example-com:
         rule: 'HostRegexp(`^.+\.apps\.example\.com$`) || Host(`apps.example.com`)'
         priority: 1
         entryPoints:
           - https
         service: yard-apps-example-com
         tls:
           certResolver: letsencrypt
           domains:
             - main: apps.example.com
               sans:
                 - "*.apps.example.com"
     services:
       yard-apps-example-com:
         loadBalancer:
           passHostHeader: true
           servers:
             - url: "http://127.0.0.1:8443"
   ```

   - `HostRegexp` matches every app under the domain.
   - `entryPoints: https` is Coolify's HTTPS entrypoint.
   - `priority: 1` is the lowest, so the exact `Host()` routers Coolify
     writes for its own apps win.
   - `certResolver` names the resolver that issues the certificate (see
     [step 6](#certificates)).
5. Save. Coolify writes `/data/coolify/proxy/dynamic/yard-<runner>.yaml` on
   the server.

You can also create that file on the server yourself. Traefik watches the
directory and reloads by itself, so nothing needs restarting. If the route
does not show up, choose **Restart Proxy** on the server's **Proxy** page.

#### 4. Redeploy the computer {#4-redeploy-the-runner}

If you set `RUNNER_HOSTING_LISTEN` on the resource, it must be a **runtime**
variable (not build-only), and saving it is not enough: **redeploy** the
resource so the container starts with it. A value set in Yard's Hosting
settings applies without a redeploy.

#### 5. Make the upstream reachable {#upstream}

Traefik runs in a container. `127.0.0.1:8443` in the YAML is **Traefik's own
loopback**, not the server's, so the route returns an error even though the
computer is listening. Check how your proxy runs (`docker inspect coolify-proxy`
shows its network mode):

| Traefik runs … | Upstream URL in `yard-<runner>.yaml` | Computer listens on |
| --- | --- | --- |
| On the host network (`network_mode: host`) | `http://127.0.0.1:8443` | `127.0.0.1:8443` |
| On a Docker bridge network (Coolify's default) | `http://<bridge gateway>:8443`, usually `http://172.17.0.1:8443` | The same gateway address, such as `172.17.0.1:8443` |

In the Behind another proxy block choose **Proxy in a container (Docker
bridge)**. The settings then write the bridge gateway address into the config
and show it, so copy the file again and set that address as the **Listen
address**. This is what the product generates. `host.docker.internal` is not
generated: it only works if you added it to the proxy container yourself
(`extra_hosts: host.docker.internal:host-gateway`), and it resolves to the same
gateway, so the listen address must be that interface too.

Never listen on `0.0.0.0` or a public address. Close the port to the
internet in the server's firewall and allow only the bridge subnet (see
[Firewall](behind-proxy.md#security)).

#### 6. Certificates {#certificates}

Every app gets its own name, so the choice is:

- **HTTP-01 certificates per host** are enough when Coolify's resolver can
  issue them name by name and port 80 is open to the internet. Each new app
  name waits for its own certificate on the first request.
- **A wildcard certificate** (`*.apps.example.com`) is needed to serve every
  app at once, with no wait. Let's Encrypt only issues it with **DNS-01**.
  Configure the DNS challenge on Coolify's `letsencrypt` resolver, as
  [Wildcard certificates](behind-proxy.md#wildcard) describes.

#### 7. Test it

Choose **Test route** in the Hosting settings. It requests a sample host the
way a visitor would and names what is missing: DNS, the router, the
certificate or the upstream. The causes are in [Check
it](behind-proxy.md#doctor).

## More than one computer on the server {#more-than-one-runner-on-the-server}

Every computer needs its own listen port (8443, 8444, …, chosen once and kept),
its own `yard-<runner>.yaml` file, and its own domain or subdomain zone:
one wildcard domain maps to exactly one computer. If the port of a computer
changes, the settings show that the Coolify file is stale and offer the
updated YAML. See [Several computers on one
server](behind-proxy.md#several).

## When hosting does not start

Run the doctor inside the computer's container. In Coolify, open the
resource's **Terminal**:

```sh
yard runner hosting doctor
```

The doctor prints the listen address in use and where it came from: the
computer's Hosting settings in Yard, `RUNNER_HOSTING_LISTEN`, the machine's
config.json, or the default. It names any container that holds the port.
Common causes:

| What you see | What to do |
| --- | --- |
| `port 443 is taken by coolify-proxy` | Choose **Run behind another proxy** (or leave the listen address empty so the computer picks it). |
| Test route says *no available server* or *no router* | No Traefik router matched the host: `yard-<runner>.yaml` is not loaded, its entrypoint is not `https`, or another router outranks it. See [No available server](behind-proxy.md#no-server); `yard hosting doctor` names the cause. |
| Test route says *HTTP 502/503* | The router matched but Traefik cannot reach the computer. See [step 5](#upstream). |
| The browser warns *Did you mean …?* | The app name resembles a domain. See [Names](behind-proxy.md#names). |
| `port 8443 is taken by …` | Another resource or computer holds the port this computer chose earlier. The settings suggest the next free one: apply it, save, and copy the updated file. |
| The **Listen address** hint says the machine sets another one | The resource's environment has `RUNNER_HOSTING_LISTEN`, or someone ran `yard runner hosting set --listen` on the machine. The machine's value wins. Remove the variable and redeploy, or run `yard runner hosting set --listen yard` and restart the computer's Yard service. |
| The hint says the computer's Yard is too old | Restart the resource. Yard fetches the newest build when it starts. Or set `RUNNER_HOSTING_LISTEN=127.0.0.1:8443` in Coolify and redeploy. |
| *Tunnel: Cannot reach the edge* | The server must be able to make outgoing https connections to `edge.yrd.sh`. |

## Setting the address on the machine instead {#machine}

You can also set the address on the server, without Yard. Add it to the
resource's environment in Coolify and redeploy:

```
RUNNER_HOSTING_LISTEN=127.0.0.1:8443
```

Make it a runtime variable, not build-only, and redeploy: saving it does not
change the running container. The machine's value wins over the one set in
Yard, and the **Listen address** field says so. To change the address from Yard again, remove the
variable and redeploy.

## Security {#security}

- Do not expose the listen port to the internet. Keep it on `127.0.0.1` or on
  the Docker bridge address, with the port firewalled. The firewall rules are
  on [Hosting behind Coolify or another proxy](behind-proxy.md#security).
- Apps default to **team** visibility: opening an app asks for a Yard sign-in, and only people
  who can see the project get in. Make a port **public** only when you mean to
  (see [Apps](../features/apps.md)).
- Only people who can write to `/data/coolify/proxy/dynamic` on the server
  (or to Coolify's Proxy settings) can change routing. Treat that access as
  root.

Which address the computer listens on behind an existing proxy, and how to read a 502: [Behind an existing proxy](behind-proxy.md#existing).
