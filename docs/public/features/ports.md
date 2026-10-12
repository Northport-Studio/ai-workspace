---
title: Open a server running in a project
slug: features/ports
description: Open what the agent or a terminal runs in a project's box, a dev server or a static site, at a private address behind Yard's sign-in, with hot reload.
section: How-to
group: Run a project
order: 17
updated: 2026-10-12
covers:
  - apps/api/src/lib/previews.ts
  - apps/api/src/v1/previews.ts
  - apps/runner/src/box/port-proxy.ts
  - apps/web/src/lib/container/previews.svelte.ts
  - apps/web/src/lib/container/PortsPanel.svelte
  - packages/shared/src/contract/previews.ts
---

When the agent starts a server in a project's box (`bun run dev`, `vite
dev`, `python3 -m http.server 4173`), you can open it from Yard right away.
Nothing has to be set up: no app, no runner with hosting, no tunnel. The
address is private: only people who can see the project open it, signed in
to Yard. Hot reload works.

## Open it from the chat

While the agent has work running in the background, a process that listens
on a port shows an **Open :5173** button next to **Stop**. A port that no
row holds (the agent started the server from its own shell, or someone did
in a terminal) is listed under the rows with its own **Open**. Open goes to
a new tab, signed in as you.

## The Ports view

**Ports** in a project's header (next to Apps) lists every port something in
the project's box listens on, with the process that holds it. Each row has:

- **Show here**: the page in a frame under the list, with Reload, Open in a
  new tab and Close.
- **Open in tab**: the page in a new tab.

A server that listens on `127.0.0.1` only (Vite's default) opens too; the
row says "this box only" for it. The list follows the box every few seconds.

## Ask the agent for the link

The agent can list the ports and their addresses with `yard preview`, and
print one with `yard preview <port>`, to give you in its reply. Anyone who
opens that link and is not signed in is sent to Yard's sign-in first.

## Who can open it

Anyone who can see the project, viewers included, as for a team app. Each
port has its own address (`<port>-<project>-<id>.<preview domain>`), and the
sign-in for one port opens no other. Someone removed from the workspace
loses access within half a minute.

## Setting it up on your own Yard

Previews need a domain of their own, set as `PREVIEW_URL` on the API (for
example `https://preview.example.com`), with `*.preview.example.com`
pointing at the API and a wildcard certificate. A local Yard uses
`preview.localhost` by itself. Without one, the Ports view lists the ports
and says that previews are not set up.

## Limits

- HTTP and WebSockets only; a WebSocket message is at most 1 MiB.
- A stopped box has nothing listening; opening a preview does not start it.
- A preview is not an app: it runs only while the server in the box runs.
  For a URL that stays up, set the project up as an [app](apps.md).
