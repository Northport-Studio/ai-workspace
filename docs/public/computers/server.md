---
title: A server
slug: computers/server
description: Run Yard itself on your own machine with yard server, and point the desktop app and the yard command line at it.
section: How-to
group: Connect and configure
order: 2
updated: 2026-12-07
covers:
  - apps/runner/src/cli/server.ts
  - apps/desktop/src/lib/screens/ServerChoice.svelte
  - apps/desktop/src/lib/screens/Settings.svelte
---

Most teams use Yard at useyard.app and connect their own computers to it. You can also run all of Yard on your own machine: the web app, the API and the database. That is a Yard server. Its accounts and data stay on that machine.

A server is not the same as a computer. A computer runs workspaces for a Yard; a server is the Yard. One machine can be both. See [What a computer is](what-a-computer-is.md).

## Start one

`yard server` comes with the `yard` command line. See [Connect a computer](../install/runner.md#install) to install it.

```sh
yard server
```

This starts Yard at `http://localhost:8080`, with its API on port 8787. Only this machine can reach it. Open the address and create your account.

The database and keys are kept in `~/.yard-server`, or in `/var/lib/yard-server` when you run it as root on Linux. The database lives in that folder unless the `DATABASE_URL` environment variable names a Postgres server.

| Option | What it does |
| --- | --- |
| `--data-dir <dir>` | Where the database, the keys and the computer's files are kept. |
| `--port <port>` | The web app's port. The default is 8080. |
| `--api-port <port>` | The API's port. The default is 8787. |
| `--host <address>` | The address both listen on. The default, `127.0.0.1`, is this machine only. `0.0.0.0` listens on every network. |
| `--public-url <address>` | The web app's address as people's browsers reach it. |
| `--api-url <address>` | The API's address as browsers and computers reach it. |
| `--runner` | Also run a computer on this machine, shared with every organization on this server. It needs Docker. |
| `--runner-mode direct` | With `--runner`: run agents as this user, without containers. |

For a team, give it real addresses:

```sh
yard server --host 0.0.0.0 --public-url https://yard.example.com --api-url https://api.yard.example.com --runner
```

> **Note**
> Putting a server on the internet needs more than this: a proxy with TLS, email, and backups. That is for whoever runs the server, and is not covered here.

## Use it from the desktop app

In the Yard app, open **Settings**, **Server**. You can pick:

- **Yard (official)**: useyard.app, the default.
- **Your own Yard server**: enter the address of its API, then **Use this server**.
- **Yard on this computer**: **Start it and use it** runs `yard server` here, with this computer as its only computer. It is for trying Yard, or a team on one machine.

Each server has its own accounts, so you sign in again after switching. A computer that is already set up stays with the server it was set up with. To run workspaces for the new server, connect it again. See [Yard for desktop](../install/desktop.md#server).

## Use it from the command line

Point `yard` at your server's API when you connect a computer:

```sh
yard connect --server https://api.yard.example.com
```

`yard login` is the same command, and `--api` is an older name for `--server`. See [Connect a computer](../install/runner.md#connect).
