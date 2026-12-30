---
title: Apps
slug: features/apps
description: Deploy a demo of a project to its own address, run a project's front end, API or database on a machine with hosting on, read its logs and open its URLs.
section: How-to
group: Run a project
order: 16
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/apps/**
  - apps/web/src/lib/apps/**
  - apps/web/src/lib/items/PreviewTab.svelte
  - apps/web/src/lib/runners/RunnerHostingSettings.svelte
  - apps/api/src/lib/hosted-apps.ts
  - apps/api/src/v1/hosted-apps.ts
  - apps/api/src/lib/apps/**
  - apps/api/src/lib/hosting.ts
  - apps/api/src/lib/hosting-domains.ts
  - apps/api/src/v1/apps.ts
  - apps/api/src/v1/public-hosting.ts
  - mods/hosting/api/app-config.ts
  - mods/hosting/api/app-env.ts
  - mods/hosting/api/app-proposals.ts
  - apps/runner/src/hosting/**
  - packages/shared/src/contract/apps.ts
  - packages/shared/src/contract/hosted-apps.ts
  - packages/shared/src/protocol/hosting.ts
  - docker/box/yard.ts
---

Yard runs your apps on a **machine with hosting on** and gives each one an
address under that machine's domain, so you set up DNS once, not per app.
There are two kinds:

- **Hosted apps**, in the **Apps** app of the rail. A hosted app is a bundle
  in the project, `.yard/apps/<name>.app/app.yaml`, deployed to a machine at
  its own address. Use it for a demo or anything that should keep running.
- **A project's repository apps**: the web front end, API, worker or
  database of its repositories, run from an item's worktree on its
  **Preview** tab. See [Repository apps](#repository-apps).

App hosting used to be a mod. It is now part of the Apps app and is always
on.

## The Apps page {#the-apps-page}

Open **Apps** in the rail, at `/[org]/[scope]/apps`. In a project it lists that
project's hosted apps. In the org-wide scope it lists every project's.

- **Runners** at the top shows each machine with where it is (Local or
  Remote), what it hosts and its CPU, or its disk once that is nearly full.
  An offline machine says so and offers **Wake**. Pick a tile to see only
  its apps.
- The list shows each app with its project, address, status (**Live**,
  **Deploying**, **Crashing**, **Waiting**, **Stopped**), the machine it runs
  on, 14 days of uptime and what happens to its saves. **Deploy again** and
  **Stop** are on the row.
- Select an app to open its panel beside the list: why it crashed, where it
  runs, who can open it, then **Restart**, **Start**, **Stop**, **Deploy
  again** and **Move…**, and its log with **Follow**, a filter and
  **Download**. **Open page** opens the app's own page.

On a phone the list is rows, and the panel and Deploy open in a sheet from
the bottom.

### Deploy a demo

**Deploy demo** (in a project) opens the Deploy panel:

| Field | What it sets |
| --- | --- |
| **Name** | The app's title. The subdomain is suggested from it. |
| **Runs on** | The machine. Offline machines are listed but cannot be picked. |
| **Subdomain** | Its address on the org's hosting domain. The panel says when it is taken. |
| **Who can open it** | **Anyone with the link**, **Org only** (members of the project sign in), or **Password** (8 characters or more). |
| **Persistence** | **Keep saves between restarts**, or **Reset to the seed data every day** from the bundle's `seed/`. |
| **Stop after 7 days without visitors** | Stops an idle demo. |

**Deploy** then shows each step: Pull the code, Set up storage, Start the
app, Give it its address, Post the link.

### An app's own page

An app's title opens its page, at `/[org]/[scope]/apps/[app]`, with
**Visit**, **Deploy**, **Move** (**To another runner…** or **To another
project…**) and **Restart**, **Start** or **Stop**. It has five tabs:

- **Overview**: status, address, access, the machine and **Uptime, 14 days**
  with the latest starts.
- **Logs**: the app's own lines, the proxy's, and its starts.
- **Config**: the app's `app.yaml`. Save it with ⌘S, then deploy again for
  it to run. **Revert** drops your change.
- **Ports**: each port with its address and who may open it.
- **Data**: what happens to its saves, the volumes `app.yaml` keeps, and the
  bundle's own files. A file opens in [Files](files.md).

**Move** to another machine stops the app, copies its saves through the
org's storage bucket and starts it on the new machine at the same address.
Moving to another project copies the bundle there and keeps the address,
machine and saves.

## Turn on hosting {#turn-on-hosting}

Hosting is a setting of a machine, kept in its Hosting settings. Those are
not on the new **Settings**, **Machines** page yet (see
[where the Hosting settings are](../install/behind-proxy.md#settings)); what
follows is what they hold. The machine needs Docker; it then starts a proxy
(Traefik) by itself.

- **A domain of your own.** Enter a domain, say `apps.example.com`, and
  create the records Yard shows at your DNS provider:

  | Record | Value |
  | --- | --- |
  | `_yard-verify.apps.example.com` `TXT` | `"yard-verify=<token>"` |
  | `apps.example.com` `A`/`AAAA` (or `CNAME`) | your server |
  | `*.apps.example.com` `A`/`AAAA` (or `CNAME`) | your server |

  Then press **Verify**. Apps get addresses on the domain only once it is
  verified. **Add a domain** adds another one, and **Remove** gives one up.
- **TLS:** `http01` (Let's Encrypt; port 80 must be open), `dns01` (one
  wildcard certificate through Cloudflare), `manual` (your own certificate
  files) or `off` (something in front serves https). The machine's side is
  set with [`yard runner hosting set`](../reference/cli.md#hosting).
- **Free subdomain on yrd.sh.** No domain needed. Choose how the edge
  reaches the machine: a tunnel (no open port), or a proxy to the machine's
  public address. The edge only forwards traffic; your apps always run on
  your machine.
- **Max apps** caps how many apps the machine runs at once. **Doctor** and
  **Test route** check the proxy and a route when something does not answer.
  A machine behind Coolify or another proxy:
  [Connect a computer](../install/runner.md#hosting).
- **Use this computer for workspaces too**, turned off, makes a machine that
  only hosts apps and holds no projects.

The yrd.sh names are limited per organization, and the organization's
**Usage** page shows the traffic. Until `yrd.sh` is on the Public Suffix List,
an app there should not count on its cookies being private from other apps
on yrd.sh: use a domain of your own for apps with sign-ins of their own.

## Repository apps {#repository-apps}

An item's **Preview** tab lists the apps of the project's repositories, run
from the item's worktree as it is now (uncommitted changes included), above
its [ports](ports.md).

- **Start all** starts every app, the ones others depend on first. **Stop
  all** stops them; their data stays.
- Each app has Start or Stop, Restart, its logs and, for a database, its
  tables and rows with a read-only query box.
- **Reset…** removes an app's container, image and logs. Without **Keep data
  (database volumes and credentials)**, a database starts empty next time.
- **Env** opens the values the apps start with. A value can be secret: it is
  sealed in your browser so only your machines can open it, and it is shown
  masked. In a value, `{{secret:NAME}}` is filled in with a secret and
  `{{app.<name>.url}}` with another app's address.
- **Add app** opens a form (kind, folder, commands, port, **Release (runs
  before start)**) over the app's setup as JSON. **Set up apps** asks an
  agent to propose the apps from the repositories instead.
- An app added here is for this project only until you press **Promote to
  workspace**. Org admins can set default apps per repository in the org's
  **Repos** settings.

An app with **device links** (an Expo development build, say) offers them as
QR codes to scan with a phone.

## The agent

In an item, the agent runs the project's apps with the `yard` command in its
box: `yard app list`, `start`, `stop`, `restart`, `reset`, `logs`, `links`,
`db tables`, `db rows` and `db query`. `yard app env <repo>/<app>` prints what
an app runs with and what is missing, with secrets masked. It saves an app with
`yard app config set` only when you ask it to. The agent can only reach its
own project's apps.

A server the agent only starts in its box (`bun run dev`) needs no app: it
shows on the item's **Preview** tab as a port. To hand it to someone else,
[publish the port](ports.md#publish-a-port).
