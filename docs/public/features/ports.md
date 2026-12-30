---
title: Open a server running in a project
slug: features/ports
description: Open what the agent or a terminal runs in a box, a dev server or a static site, at a private address behind Yard's sign-in, with hot reload; or publish it at an address of its own for your team or for anyone.
section: How-to
group: Run a project
order: 17
updated: 2026-12-30
covers:
  - apps/api/src/lib/previews.ts
  - mods/hosting/api/previews.ts
  - apps/runner/src/box/port-proxy.ts
  - apps/web/src/lib/container/previews.svelte.ts
  - apps/web/src/lib/container/PortsPanel.svelte
  - apps/web/src/lib/container/PublishPortDialog.svelte
  - apps/web/src/lib/items/PreviewTab.svelte
  - packages/shared/src/contract/previews.ts
  - apps/api/src/lib/published-ports.ts
  - apps/runner/src/hosting/published.ts
---

When the agent starts a server in a box (`bun run dev`, `vite dev`,
`python3 -m http.server 4173`), you can open it from Yard right away.
Nothing has to be set up: no app, no machine with hosting, no tunnel. The
address is private: only people who can see the project open it, signed in
to Yard. Hot reload works. (On a Windows computer in direct mode, a port
counts as the project's when the program listening on it was started from
that project's agents or terminals.)

## The Preview tab

An [item](items.md) whose work runs in a box of its own has a **Preview**
tab: the item's [apps](apps.md) on top (start, stop, logs), then **Listening
in the box**, every port something in the box listens on, with the process
that holds it. Each row has:

- **Show here**: the page in a frame under the list, with **Reload**, **Open
  in a new tab** and **Close the preview**. **Refresh** reads the list again.
- **Open in tab**: the page in a new tab, signed in as you.

A server that listens on `127.0.0.1` only (Vite's default) opens too; the
row says "this box only" for it. The list follows the box every few seconds.

## Publish a port

A private address is enough to look at a change yourself. To hand a quick
server to someone else, or to open it from a phone without signing in,
**publish** the port: it gets an address of its own on the hosting machine,
such as `https://landing-5173.apps.example.com`, without setting anything
up as an app. On the **Preview** tab, a port that is not published has
**Publish…**.

The dialog asks for:

- **Address**: a name of its own under the machine's domain, or a free name
  on `yrd.sh` when the machine gives those out. The name is kept for the
  project and port: publish it again and it comes back.
- **Who can open it**: **Team** (people of the project, signed in to Yard)
  or **Public** (anyone with the address, no sign-in: the server's own
  checks are all it has). Team is the default.
- **Keep it published until** the process stops, the box stops, or you
  unpublish it. A port kept until you unpublish it answers "not running"
  while the box is stopped, and comes back with it.

A published port shows its address on the **Preview** tab, with a **Team**
or **Public** tag, **Change**, **Unpublish**, the machine that serves it,
who published it and until when.

Any member of the project can publish, as Team or as Public; viewers see
what is published and change nothing. Closing or deleting the project
unpublishes its ports.

Publishing needs hosting on the machine that holds the box. Without it, the
dialog says so and offers **Open computer settings**; the private address
still works. Vite answers only hosts it allows: if it refuses the published
address, the agent adds it to `server.allowedHosts`.

## Ask the agent for the link

The agent can list the ports and their addresses with `yard preview`, and
print one with `yard preview <port>`, to give you in its reply. Anyone who
opens that link and is not signed in is sent to Yard's sign-in first.

## Who can open it

Anyone who can see the project, viewers included, as for a team app. Each
port has its own address (`<port>-<project>-<id>.<preview domain>`), and the
sign-in for one port opens no other. Someone removed from the project loses
access at once: their next request is refused and an open connection (a dev
server's hot reload) closes.

## When ports do not open

If port previews are not available where you use Yard, the Preview tab still
lists the ports and says that previews are not set up. The people who run
Yard turn them on.

## Limits

- HTTP and WebSockets only; a WebSocket message is at most 1 MiB.
- A stopped box has nothing listening; opening a preview does not start it.
- A preview is not an app: it runs only while the server in the box runs.
  For a URL that stays up, set the project up as an [app](apps.md).
- A port is published on the machine that holds the box only, not on
  another hosting machine of the organization.
