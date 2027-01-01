---
title: Yard for desktop
slug: install/desktop
description: Use your own Mac or Windows PC as one of your Yard machines, with an app that sets it up, shows what it does, and lets you decide what Yard may do on it.
section: Install
order: 2
updated: 2027-01-01
covers:
  - apps/runner/src/cli/connect.ts
  - apps/desktop/src/**
  - apps/web/src/lib/runners/DesktopDownloadsLive.svelte
  - apps/desktop/src-tauri/src/main.rs
  - packages/shared/src/commands.ts
  - apps/runner/src/desktop/*.ts
  - apps/runner/src/control/*.ts
  - apps/runner/src/deps/*.ts
  - apps/runner/src/desktop-update.ts
  - packages/shared/src/protocol/control.ts
---

Yard for desktop turns the computer you work on into one of your Yard
machines: your projects, their files and the agents working in them run on
it, not on a server. There is no terminal to open and nothing to install by
hand. The app itself still calls it "this computer". Your machines are listed
in **Settings → Machines** ([Machines](../computers/machines.md)).

## Download {#download}

For Mac, Windows and Linux. No account is needed to download it; you sign in
once it is installed. The installer for your system is listed first, and
under the buttons is the version they download and the day it was released.

```demo desktop-downloads
```

## Download and set up

1. Download the app [at the top of this page](#download) (also under
   **Settings → Machines → Add a machine** and on the **This computer** step
   of **New organization**) and open it. It says **Yard is installed**.
2. Press **Connect**. Your browser opens on the connect page with a code:
   check that it matches the one the app shows. No account yet? Make one on
   the same page; you come back to the code after confirming your email.
3. Choose what the computer may do. It always gets the `yard` command line,
   acting as you (**Use Yard from its terminal**). **Keep projects and run
   agents on it** is on, with **Who can use it** set to **Only me** (your own
   computer, in every organization you are in). If you are an owner or
   admin, **Share with** an organization lets its members put projects on
   it; **Allow it in** lets the projects you pick send it remote runs. Press
   **Connect**. Nothing is copied by hand: the app gets what it needs from
   Yard (the same as `yard connect` in a terminal), sets the computer up in
   its data folder (`~/.yard` on a Mac, `%USERPROFILE%\yard` on Windows)
   and starts it in the background. The page then offers **Set up your
   organization** (or **Open Yard** when you are in one already).
4. **Getting this computer ready** shows only when setup needs something
   the computer lacks, most often Docker. Agents run **With containers** by
   default (see [below](#modes)). The list checks room to work, free disk
   space, Git and a container engine (on Windows also WSL 2 and
   virtualization); anything missing or stopped has an **Install** or
   **Start** button. Nothing is installed until you press it, and your
   computer may ask once for an administrator. Then press **Finish setting
   up**.
5. In the browser, [New organization](../getting-started.md#set-up-your-organization)
   shows this computer as **Connected**: name your organization and its
   first project, optionally sign in to an agent, and the project is made on
   this computer. No GitHub, hosting or backups are needed to start.

## Run it from the app {#run}

**This computer** shows whether it is online as a Yard computer, with:

- **Start computer** and **Stop computer**: the background service that runs it.
- **Test connection**: checks that the Yard service runs here, that it is connected
  to Yard, and that Yard answers this computer.
- **Who this computer runs for**: just you, and each organization it serves.
  **Add an organization** opens the same page in your browser; **Remove**
  stops serving one (its files stay on the computer).
- **Running now**: the projects with something running in them.
- **What this computer has**: its system, Docker, graphics card, screen, Git
  and the agent command lines installed (Claude Code, Codex, …), as it last
  told Yard. **Computers in Yard** opens **Settings → Machines** in your
  browser, and **Mods for** opens a project's Mods page.
- **Agent sessions here**: the folders that other projects' agents worked in
  on this computer (one per session, with the repositories cloned into it),
  newest first, and whether an agent is working in one now.

**Logs** follows the computer's log as it is written, with a filter for
warnings and errors and **Copy for support**. Keys and tokens are taken out.
It is the same log as `yard runner service logs -f`: the app works through the
`yard` command line it installs, which you can also use in a terminal.

Yard keeps running in the background after you close the window, and starts
with your computer. Quitting the app from its tray icon closes the window
only: your projects stay online.

### Mac {#mac}

Docker Desktop is downloaded for your processor (Apple silicon or Intel) and
copied to Applications; it asks for your password once to finish, and to
accept its terms. OrbStack, Colima and Rancher Desktop work too, if you have
one already. While Yard runs the Mac does not idle to sleep; closing the lid
still sleeps it, and Yard reconnects on wake.

### Windows {#windows}

Docker Desktop, Git and WSL are installed with `winget`; Windows asks for an
administrator. After installing WSL, restart when Windows asks. If the app
says virtualization is off, see [YRD-VIRT-001](../troubleshooting/virtualization.md).

### Linux {#linux}

Linux has an AppImage; the [yard CLI](runner.md) is the usual
way there. The app installs Docker Engine with `get.docker.com` through your
desktop's password prompt.

### Already ran `yard runner up` here?

The app finds the Yard service the CLI installed on this computer and offers
**Manage it here**, rather than installing a second one.

## What Yard may do on this computer {#control}

Yard's servers send your computer its work: set up a project, start an
agent, open a terminal. On your own computer you decide how much of that
needs your yes, under **Privacy & control**:

| Level | What waits for you |
| --- | --- |
| **Ask me first** | New workspaces, terminals opened by anyone but you, every agent sign-in, and agent turns and test runs started by anyone but you (or by Yard itself). |
| **Workspaces I approved** (the app's default) | New workspaces, terminals opened by anyone but you, and every agent sign-in. Agents work in approved workspaces without asking. |
| **Anything my organization sends** | Nothing: everything runs, as on a server. |

- Requests that wait show in the app (and as a notification). **Allow** or
  **Don't allow**; after 5 minutes without an answer the request fails, and
  the person who asked sees "Waiting for the owner of this computer to
  approve".
- **Pause** stops anything new from starting (agents, terminals, tests,
  previews). Your files stay readable in Yard. Teammates see "Paused by its
  owner" on the computer.
- **Remove from this computer** takes a project off the allowlist: every
  request for it is refused from then on.
- **Activity** lists everything Yard asked this computer to do: what, for
  which project, who asked and how it ended. Never file contents. It stays
  on this computer.
- Only you, on this computer, can change any of this. Yard has no way to: the
  setting is kept in Yard's own folder on the computer and changed only through the
  app (or `yard runner config set control`).

What this does not cover: who asked is what Yard's servers say. A server that
lied about it could get past "anyone but you". See [the computer's trust
model](runner.md) for the details.

## With or without containers {#modes}

| | With containers (recommended) | Without containers |
| --- | --- | --- |
| Needs | Docker Desktop (on Windows also WSL 2) | Git and Python 3 |
| Agents reach | only the project's folder | everything your account reaches: files, network, devices, screen and keyboard, signed-in accounts |
| Apps agents start | inside the container (a virtual screen) | on this computer's own screen |
| Limits per project | yes | none; projects are not kept apart |

Without containers the app says what it gives up and asks you to tick that
you understand before it goes on. **This computer** shows which mode the
computer uses next to its name, and **How workspaces run here** switches it
(projects running there must be stopped first; Yard restarts in the
background). When Docker is the problem (stopped, missing, WSL or
virtualization), that card sits right under the error with **Run without
containers**. The same switch on the command line is `yard runner config set
mode direct` ([direct mode](runner.md#runner-modes)).

## The menu bar {#menu}

The app has a menu bar with **Yard**, **File**, **Edit**, **View**, **Item**,
**Agent**, **Window** and **Help**. Most of it opens Yard in your browser on the
right page: **Item → Inbox** opens your inbox, **Help → Docs** these docs, **Help
→ What's new** the latest changes and **Help → Send feedback** the feedback form.
A few work in the app itself:

- **Yard → Settings** (⌘,) opens the app's settings.
- **Agent → Run last project locally** (⌘R) runs the last project on this computer
  again; with none yet, it opens **Local runs**.
- **Yard → Quit Yard** (⌘Q) closes the app. Your projects stay online.

To open Yard in its own window instead of your browser, turn on **Settings →
Opening Yard → Open Yard in a window**. It is off by default. **Window → Open Yard
in a window** opens that window whichever you chose.

### Check the menu yourself {#menu-check}

After a change to the menu, check by hand on a Mac or Windows PC:

1. Start the app and sign in. The menu bar shows the eight menus in the order
   above; **Help** holds **Send feedback**, **Keyboard shortcuts**, **Docs** and
   **What's new**.
2. Press ⌘, (Ctrl+, on Windows): the app shows **Settings**.
3. Choose **Item → Inbox**: your browser opens on your organization's inbox.
4. Choose **Help → Docs**: your browser opens these docs.
5. Press ⌘R: the last project runs here, or **Local runs** opens.
6. Turn on **Open Yard in a window** and choose **Item → Inbox** again: a
   window titled **Yard** opens on the inbox instead of the browser. Close it;
   the app keeps running. Turn the setting off again.
7. Press ⌘Q: the app closes, and **This computer** in Yard still shows the
   computer online.

## Updates

With **Yard online** or an HTTPS server, the app updates itself and the Yard service by default. A new
version is checked every 6 hours, downloaded in the background, and installed
while no agent is working (at the latest after 24 hours, once running work
finishes; new work waits for those few minutes). Only versions signed by Yard
are installed. If a new version does not come online within 2 minutes, the
previous one is put back ([YRD-UPDATE-001](../troubleshooting/update-rolled-back.md)).
**Help & logs** lists past updates.

Updates come from the server in use: useyard.app for **Yard online**, and
your own HTTPS server for **Your own server** (it serves its own builds or passes on Yard's).
HTTP custom servers have update checks disabled; they never fall back to useyard.app.
**This computer** makes no online update checks until you enable them in **Settings → About**;
that switch explicitly allows contacting useyard.app for signed updates. Only builds signed by Yard install. **Settings → About** says where they come from, when the app last
checked and what it found; **Check for updates** looks again now without
installing anything.

To decide yourself when to update, turn off **Automatic updates** in **Help &
logs** (or run `yard runner config set auto-update off`). Yard still checks
for new versions, but only says "Yard 0.15.0 is available" with an **Update
now** button; nothing installs until you press it. Updates carry security
fixes, and a version that is too old may stop connecting, so keep this on
unless you have a reason.

## Use your own Yard server {#server}

The app works with the hosted Yard unless you choose otherwise. The line
**Yard server: … · Change** shows which one, on the welcome screen, at the
foot of the overview and in **Settings → Server**. Press **Change** and pick:

- **This computer**: the app starts Yard's API, web app and database here
  (`yard server`) and keeps them running. Accounts and data stay on this
  computer, and only you can reach it, at `http://127.0.0.1:8080`. Create
  your account there when you sign in. Other computers can be added as
  runners later ([A server](../computers/server.md)).
- **Yard online**: the official Yard at useyard.app, the default, open from
  any device.
- **Your own server**: one you or your team run on another machine. Enter
  its address (**Server address**, its API's, for example
  `https://api.yard.example.com`); the app checks that it answers before
  switching.

All three are explained in [Getting started](../getting-started.md#modes).

Each server has its own account: after switching you sign in again. A
computer already set up as a Yard computer stays connected to the server it was set
up with.

## When something goes wrong

Every problem has an error code, a one-press fix when there is one, and a
guide:

| Code | Problem |
| --- | --- |
| [YRD-DOCKER-001](../troubleshooting/docker-not-installed.md) | No container engine is installed |
| [YRD-DOCKER-002](../troubleshooting/docker-not-running.md) | The container engine is not running |
| [YRD-DOCKER-003](../troubleshooting/docker-permission.md) | This account may not use Docker |
| [YRD-WSL-001](../troubleshooting/wsl.md) | WSL needs installing or updating |
| [YRD-VIRT-001](../troubleshooting/virtualization.md) | Virtualization is turned off |
| [YRD-DISK-001](../troubleshooting/disk-space.md) | Not enough free disk space |
| [YRD-ONLINE-001](../troubleshooting/offline.md) | This computer cannot reach Yard |
| [YRD-TOKEN-001](../troubleshooting/token-refused.md) | Yard did not accept this computer |

**Help & logs → Copy details for support** copies the app's version, this
computer's checks and the last log lines, with keys and tokens taken out.
