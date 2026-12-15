---
title: Yard for desktop
slug: install/desktop
description: Use your own Mac or Windows PC as your Yard computer, with an app that sets it up, shows what it does, and lets you decide what Yard may do on it.
section: Install
order: 2
updated: 2026-12-15
covers:
  - apps/runner/src/cli/connect.ts
  - apps/desktop/src/**
  - apps/web/src/lib/runners/DesktopDownloadsLive.svelte
  - apps/desktop/src-tauri/src/main.rs
  - apps/desktop/src-tauri/src/web.rs
  - apps/web/src/lib/desktop.ts
  - apps/runner/src/desktop/*.ts
  - apps/runner/src/control/*.ts
  - apps/runner/src/deps/*.ts
  - apps/runner/src/desktop-update.ts
  - packages/shared/src/protocol/control.ts
---

Yard for desktop turns the computer you work on into your own Yard computer: your
workspaces, their files and the agents working in them run on it, not on a
server. There is no terminal to open and nothing to install by hand.

## Download {#download}

For Mac, Windows and Linux. No account is needed to download it; you sign in
once it is installed. The installer for your system is listed first.

```demo desktop-downloads
```

## Download and set up

### In the window {#first-run}

On a fresh install the app opens on its welcome screen. Press **Get started**
and Yard itself opens in the window: sign in, or make an account (with a code
or GitHub; passkeys [as below](#window)). Then:

1. **Get started** goes through your workspace and tools. At **Computer** it
   offers **Connect this computer** instead of a download.
2. Press it. The connect page opens in the same window with the code already
   filled in. Choose what the computer may do (as in step 4 below) and press
   **Connect**.
3. The window switches to **This computer** and asks **Connect this computer
   to run workspaces for …?** Nothing is set up until you press **Connect**
   there; **Don't connect** leaves the computer as it was. This answer is
   given on the computer itself, so a web page alone cannot connect it.
4. The app gets the computer ready (as in step 3 below) and starts it. Press
   **Yard** on the rail: Get started sees **This computer — connected** and
   goes on to **AI** and your first workspace.

Rather use your browser? **Connect with your browser instead** on the welcome
screen does the steps below. A Yard server whose web app the app cannot find
uses the browser too.

### With your browser {#browser}

1. In **Get started**, the **Computer** step (after your workspace and
   tools, before signing in to an AI) offers the download for your system
   (it is listed first). Or
   find it later under **Computers → Register computer**, or
   [at the top of this page](#download).
2. Open the app and press **Sign in to Yard**. Your browser opens; confirm
   the code there. No account yet? Make one on the same page.
3. **Get this computer ready.** First choose how workspaces run: **With
   containers** (recommended) or **Without containers** (see
   [below](#modes)). The app then checks what the computer has: room to
   work, free disk space, Git, and with containers a container engine (on
   Windows also WSL 2 and virtualization), without them Python 3. Anything
   missing has an **Install** button. Nothing is installed until you press
   it, and your computer may ask once for an administrator.
4. **Choose a folder** for your workspaces (`~/.yard` on a Mac,
   `%USERPROFILE%\yard` on Windows unless you pick another) and press
   **Connect this computer**. Your browser opens on the connect page: check
   that it shows the code the app shows, and choose what the computer may
   do. It always gets the `yard` command line, acting as you. Under **Run
   workspaces on it** pick **only me** (your **personal computer**: your
   workspaces in every organization you are in) and, if you are an owner or
   admin, organizations whose members may put workspaces on it; **allow it
   in workspaces** lets the ones you pick send it remote runs. Press
   **Connect**. Nothing is copied: the app gets what it needs from Yard
   (the same as `yard connect` in a terminal), sets the computer up and
   starts it in the background.
5. Back in the browser, **Get started** sees the computer online and goes
   on to **AI**: sign in to Claude, ChatGPT or Cursor on this computer. The
   app's setup screen shows the same order. Outside Get started, **create
   a workspace** on it, from the app or in Yard, and work as usual.

## Yard in the window {#window}

Once the computer is set up, the window has a slim rail on the left:

- **Yard** is the Yard web app itself (useyard.app, or your own server's web
  app): your workspaces, chat, files and everything else, as in a browser.
  Sign in there once; you stay signed in after the app restarts.
- **This computer** is the app's own screens: the overview, **Privacy &
  control**, **Logs** and **Settings**. A dot next to it shows whether the
  computer is online.

Switching keeps each side where you left it. The tray icon has **Open Yard**
and **This computer** too.

The Yard side stays on Yard: a link to another site, or one that opens a new
window, opens in your usual browser. So do app previews.

Passkeys can be used in the window on Windows (Windows Hello). On a Mac and on
Linux the window does not offer them yet; sign in with your email and
password, a code or GitHub, or press **Sign in with your browser**: your
browser opens, you sign in there as usual (passkeys too), check that the
code it shows is the one in the window, and press **Confirm**. The window
is signed in a moment later. Confirm only a code your own window shows.

When a workspace runs on this computer, the window reaches it here
directly: terminals, files and images, an app's live log, and a project's
servers (**Show here** and **Open in tab** on the Ports view). They do not
travel through Yard's servers. If the direct way does not answer, each
takes the usual way.

If your own Yard server does not say where its web app is, the window shows
only **This computer**, and Yard opens in your browser as before.

## Run it from the app {#run}

**This computer** shows whether it is online as a Yard computer, with:

- **Start computer** and **Stop computer**: the background service that runs it.
- **Test connection**: checks that the Yard service runs here, that it is connected
  to Yard, and that Yard answers this computer.
- **Who this computer runs for**: just you, and each organization it serves.
  **Add an organization** opens the same page in your browser; **Remove**
  stops serving one (its files stay on the computer).
- **Running now**: the workspaces with something running in them.
- **What this computer has**: its system, Docker, graphics card, screen, Git
  and the agent command lines installed (Claude Code, Codex, …), as it last
  told Yard. **Computers in Yard** opens the organization's Computers page in
  your browser, and **Mods for** opens a workspace's Mods page.
- **Agent sessions here**: the folders that other projects' agents worked in
  on this computer (one per session, with the repositories cloned into it),
  newest first, and whether an agent is working in one now.

**Logs** follows the computer's log as it is written, with a filter for
warnings and errors and **Copy for support**. Keys and tokens are taken out.
It is the same log as `yard runner service logs -f`: the app works through the
`yard` command line it installs, which you can also use in a terminal.

Yard keeps running in the background after you close the window, and starts
with your computer. Quitting the app from its tray icon closes the window
only: your workspaces stay online.

### Mac {#mac}

Docker Desktop is downloaded for your processor (Apple silicon or Intel) and
copied to Applications; it asks for your password once to finish, and to
accept its terms. OrbStack, Colima and Rancher Desktop work too, if you have
one already. While Yard runs the Mac does not idle to sleep; closing the lid
still sleeps it, and Yard reconnects on wake.

### Windows {#windows}

Docker Desktop, Git and WSL are installed with `winget`; Windows asks for an
administrator. After installing WSL, restart when Windows asks. If the app
says virtualization is off, see [YRD-VIRT-001](/docs/troubleshooting/virtualization).

### Linux {#linux}

Linux has an AppImage; the [yard CLI](/docs/install/runner) is the usual
way there. The app installs Docker Engine with `get.docker.com` through your
desktop's password prompt.

### Already ran `yard runner up` here?

The app finds the Yard service the CLI installed on this computer and offers
**Manage it here**, rather than installing a second one.

## What Yard may do on this computer {#control}

Yard's servers send your computer its work: create a workspace, start an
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
- **Remove from this computer** takes a workspace off the allowlist: every
  request for it is refused from then on.
- **Activity** lists everything Yard asked this computer to do: what, for
  which workspace, who asked and how it ended. Never file contents. It stays
  on this computer.
- Only you, on this computer, can change any of this. Yard has no way to: the
  setting is kept in Yard's own folder on the computer and changed only through the
  app (or `yard runner config set control`).

What this does not cover: who asked is what Yard's servers say. A server that
lied about it could get past "anyone but you". See [the computer's trust
model](/docs/install/runner) for the details.

## With or without containers {#modes}

| | With containers (recommended) | Without containers |
| --- | --- | --- |
| Needs | Docker Desktop (on Windows also WSL 2) | Git and Python 3 |
| Agents reach | only the workspace's folder | everything your account reaches: files, network, devices, screen and keyboard, signed-in accounts |
| Apps agents start | inside the container (a virtual screen) | on this computer's own screen |
| Limits per workspace | yes | none; workspaces are not kept apart |

Without containers the app says what it gives up and asks you to tick that
you understand before it goes on. **This computer** shows which mode the
computer uses next to its name, and **How workspaces run here** switches it
(workspaces running there must be stopped first; Yard restarts in the
background). When Docker is the problem (stopped, missing, WSL or
virtualization), that card sits right under the error with **Run without
containers**. The same switch on the command line is `yard runner config set
mode direct` ([the computer's direct mode](/docs/install/runner)).

## Updates

By default the app updates itself and the Yard service without asking. A new
version is checked every 6 hours, downloaded in the background, and installed
while no agent is working (at the latest after 24 hours, once running work
finishes; new work waits for those few minutes). Only versions signed by Yard
are installed. If a new version does not come online within 2 minutes, the
previous one is put back ([YRD-UPDATE-001](/docs/troubleshooting/update-rolled-back)).
**Help & logs** lists past updates.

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

- **Yard (official)**: useyard.app, the default.
- **Your own Yard server**: one you or your team run. Enter its API's address,
  for example `https://api.yard.example.com`; the app checks that it answers
  before switching.
- **Yard on this computer**: the app starts Yard's API, web app and
  database here (`yard server`) and keeps them running. Accounts and data stay
  on this computer, and only you can reach it, at `http://127.0.0.1:8080`.
  Create your account there when you sign in.

Each server has its own account: after switching you sign in again. A
computer already set up as a Yard computer stays connected to the server it was set
up with.

## When something goes wrong

Every problem has an error code, a one-press fix when there is one, and a
guide:

| Code | Problem |
| --- | --- |
| [YRD-DOCKER-001](/docs/troubleshooting/docker-not-installed) | No container engine is installed |
| [YRD-DOCKER-002](/docs/troubleshooting/docker-not-running) | The container engine is not running |
| [YRD-DOCKER-003](/docs/troubleshooting/docker-permission) | This account may not use Docker |
| [YRD-WSL-001](/docs/troubleshooting/wsl) | WSL needs installing or updating |
| [YRD-VIRT-001](/docs/troubleshooting/virtualization) | Virtualization is turned off |
| [YRD-DISK-001](/docs/troubleshooting/disk-space) | Not enough free disk space |
| [YRD-ONLINE-001](/docs/troubleshooting/offline) | This computer cannot reach Yard |
| [YRD-TOKEN-001](/docs/troubleshooting/token-refused) | Yard did not accept this computer |

**Help & logs → Copy details for support** copies the app's version, this
computer's checks and the last log lines, with keys and tokens taken out.
