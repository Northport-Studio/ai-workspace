---
title: Connect a machine
slug: install/runner
description: Turn a server, a cloud VM or your own computer into a machine that runs your organization's projects.
section: Install
order: 2
updated: 2026-12-30
covers:
  - apps/runner/src/tool-path.ts
  - apps/runner/src/log.ts
  - apps/runner/src/cli.ts
  - apps/runner/src/net-pool.ts
  - apps/runner/src/service.ts
  - apps/runner/src/docker-install.ts
  - apps/runner/src/setup-steps.ts
  - apps/runner/src/config-command.ts
  - apps/runner/src/update.ts
  - apps/runner/src/device.ts
  - apps/runner/src/vault/keys.ts
  - apps/runner/src/data-dir-mount.ts
  - apps/runner/src/capabilities.ts
  - apps/api/src/v1/runners.ts
  - apps/api/src/lib/install-scripts.ts
  - apps/api/src/v1/machines.ts
  - apps/runner/src/cli/machines.ts
  - apps/web/src/lib/settings/sections/machines/AddMachineDialog.svelte
  - apps/web/src/lib/org-settings/VaultSection.svelte
  - docs/runner.md
  - apps/runner/src/box/docker-sidecar.ts
  - apps/runner/src/cli/hosting.ts
  - apps/runner/src/hosting/migrate.ts
  - apps/runner/src/hosting/doctor.ts
  - apps/runner/src/orgs.ts
  - apps/runner/src/org-sessions.ts
  - apps/runner/src/data-dir-owner.ts
  - apps/runner/src/windows/setup.ts
  - apps/runner/src/windows/tools.ts
  - apps/runner/src/windows/task.ts
  - packages/shared/src/redirects.ts
  - compose.yml
  - apps/runner/src/cli/connect.ts
---

A machine is where projects live and work runs: their files, containers,
repositories, terminals and agents. It can be a server, a cloud VM or the
PC under your desk. This page is about setting one up. What each machine
keeps (a full copy, the newest files, on demand), the primary machine and
backups are in [Machines](../computers/machines.md).

> Machines were called computers, and before that runners. The CLI still
> says `runner` (`yard runner …`), and so do some file names, settings and
> parts of the app.

One machine's Yard process serves one organization or several: each
organization it serves gets its own connection, its own data and its own
projects (see [Adding an organization to a machine](#add-org)). A machine
connects **out** to Yard. It needs no open port, no public IP address and no
certificate.

## Where a machine's settings are {#machine}

- **Settings → Machines** lists the organization's machines, adds one with
  a code (**Add a machine**), sets what each keeps and removes one. See
  [Machines](../computers/machines.md).
- **Settings → Secrets** holds the vault: which machines may open the
  organization's secrets ([Vault access](#vault)).
- The web app does not offer a machine's other settings yet: hosting, its
  own address, its token, how many agents run at once, its load limits and
  queue, updates, restarts and approving new hardware. What can be set is
  set on the machine, with `yard runner …` commands and environment
  variables; each section below says which.

## Requirements {#requirements}

| | |
| --- | --- |
| System | macOS, Linux (Ubuntu or Debian recommended) or Windows (experimental) |
| Docker | Docker Desktop (macOS, Windows) or Docker Engine 24 or newer (Linux), running. On Linux the installer offers to install it. Not needed in [direct mode](#windows-direct). |
| Account | Your own user account is enough. As root on Linux, each project also gets its own system user. |
| CPU and memory | Depends on how many agents work at the same time: see [Sizing](#sizing) |
| Disk | Room for your repositories and their checkouts, plus about 4 GB for the workspace image |
| GPU (optional) | An NVIDIA GPU with its driver and `nvidia-container-toolkit` (Linux) |
| Sysbox (optional) | The [Sysbox](https://github.com/nestybox/sysbox) runtime (Linux), for **Docker inside containers** |
| KVM (optional) | `/dev/kvm` (Linux on bare metal, or a VM with nested virtualisation), for an **Android emulator** in the containers |

Every project runs in its own Docker container, so agents, terminals and
code from repositories never run directly on the machine.

## Sizing

[//]: # "sizing:start"

**CPU and memory:** at least 2 CPUs and 4 GB of memory, for one agent at a time; 4 CPUs and 8 GB recommended. Yard itself, an idle workspace and monitors take about 1 CPU and 2 GB; each agent working at the same time needs about 1 CPU and 2 GB more, and the sizes below leave room for its builds and tests.

| Size | Agents at once | CPUs | Memory | Disk | Hetzner | DigitalOcean | Vultr |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Minimum | 1 | 2 | 4 GB | 20 GB | CX22 or CPX21 | Basic 2 vCPU / 4 GB | Regular 2 vCPU / 4 GB |
| Recommended for Solo | 2 | 4 | 8 GB | 40 GB | CX32 or CPX31 | Basic 4 vCPU / 8 GB | Regular 4 vCPU / 8 GB |
| Team of 5 | 4 | 8 | 16 GB | 80 GB | CX42 or CPX41 | Basic 8 vCPU / 16 GB | Regular 8 vCPU / 16 GB |
| Team of 10 | 8 | 16 | 32 GB | 160 GB | CX52 or CPX51 | CPU-Optimized 16 vCPU / 32 GB | Regular 16 vCPU / 32 GB |

Plus what your own builds and browser tests need. Monitors, cron checks and insights add little: one short process per run. Disk: about 4 GB for the workspace image plus your repositories. The example servers are named by size only; take the nearest your provider has.

[//]: # "sizing:end"

## Install, connect, choose {#connect}

On any machine (Yard for desktop does the same when you press **Connect**):

```sh tab="macOS and Linux"
curl -fsSL https://api.useyard.app/install.sh | sh
yard connect
```

```sh tab="Windows"
irm https://api.useyard.app/install.ps1 | iex
yard connect
```

The install script only installs `yard`; it asks for no token and no
account (see [Install the yard CLI](cli.md)). `yard connect` prints the
server, a code and a link, and opens your browser. On the connect page,
where you are signed in (**Connect a machine**), check the code and choose
what the machine may do:

- **Use Yard from its terminal**: always on. `yard` commands act as you.
- **Run workspaces and agents' commands on it**: then, under **Who can use
  it**, **Only me** (your own computer: your own projects, in every
  organization) and/or **Share with** an organization you administer (you
  are an owner or admin of it).
- **Allow it in**: the projects you pick (that you can edit) may send it
  remote runs: commands a project's agent runs on another machine. A
  machine takes remote runs only from projects that allow it (here, or with
  **Connect** on the Needs card in the chat). Official machines are offered too. Any
  editor may allow an organization's or an official machine; only its
  owner a personal one. The same allowed projects may call an agent onto
  it: the agent's turns run there, each session in a folder of its own
  (`sessions/<id>`), and the calling chat follows it live. See
  [Agent sessions on another computer](../projects/another-computer.md#agent-sessions).

Press **Connect**. The machine gets its key and its tokens from Yard
itself, then sets up as `yard runner up` would (`--mode`, `--service` and
`--data-dir` work the same; see [Install and connect](#install)).
`yard status` shows the server, who you are and the machine's state.

For a self-hosted Yard add `--server yard.example.com` (a bare host is
fine; `YARD_SERVER` does the same). On a machine that already runs, the new
organizations are added to the Yard process there. An organization it serves
already (one `yard status` lists as `failed`, say, because its machine was
removed in Yard) gets the new token instead, and its data under
`orgs/<id>/` stays. One whose machine here still works keeps it and only
reconnects: it is the home of the organization's projects and may hold its
vault key. The machine `yard connect` made for it is then unused; remove it
under **Settings → Machines**. One that cannot be added is reported and the
others are still added. `yard connect --add` asks only to run projects.
`yard login` and `yard runner connect` are other names for `yard connect`.

## Add a machine with a code {#add-a-machine}

The other way, with a one-time code, for scripts and servers where nobody
can open a browser:

1. Open **Settings → Machines** and press **Add a machine**.
2. Give it a **Name** (lowercase letters, numbers and dashes; leave it
   empty to name it on the machine) and, if you like, a **Region**.
3. Press **Make a code**. The dialog shows two commands, each with
   **Copy**: **On a computer that has Yard** (`yard machines add <name>
   --code <code> --server <url>`) and **On a server without Yard yet** (the
   install script, then the same command). Or **download Yard for desktop**
   and paste the code when it asks.

The code works once, for 15 minutes, and is not shown again. An admin's
machine joins the organization: it can keep copies of every project and run
work. A member who is not an admin adds a machine of their own, which keeps
and runs only what they open on it.

On the machine, `yard machines add` trades the code for a **setup token**
and runs `yard runner up` with it. On a machine that already runs Yard for
another organization, that adds this one (see
[When the install script finds Yard already there](#when-the-install-script-finds-a-runner)).
`--no-start` only adds the machine; `--host` and `--region` describe it.

### The setup token {#register-a-runner}

A setup token (`yrs_…`) works only until the machine first connects: Yard
then hands the machine a token of its own over that connection, saves it on
the machine and the setup token stops working. Until a machine has
connected, it shows as **Waiting to connect** under **Settings → Machines**,
and `yard machines check` says to run `yard machines add` on it with a new
code.

The web app does not show a setup token on its own: `yard machines add`
redeems the code and hands the token straight to `yard runner up`. With
`--no-start` the token is not kept, so make a new code when you are ready
to connect.

A machine below the minimum (see [Sizing](#sizing)) is not blocked; its
load gate still protects it.

## Install and connect {#install}

### macOS and Linux

```sh
curl -fsSL https://api.useyard.app/install.sh | sh
yard connect
```

Run it as the account that will run Yard on the machine, in a real login (SSH, or
`su - <user>` with the dash). That account must be able to run `docker
version`. See [Running as a dedicated account](#dedicated-account).

The script installs the `yard` CLI (see [Install the yard CLI](cli.md)).
When its folder is not on your `PATH` it asks whether to add it to your
shell's profile (Enter adds it, once; `--yes` adds it without asking). When
another, older `yard` comes first on your `PATH` it names it and how to
remove it. It ends with `Next: yard connect`. Once you choose **Run
workspaces and agents' commands on it** in the browser, `yard connect` runs `yard runner up`,
the guided setup. It goes through numbered steps, asks only for what is
missing, and marks each step done or failed:

```
Downloading yard 0.12.2 for linux-x64…
Installed /usr/local/bin/yard
Next: yard connect   (shows a code: confirm it in the browser where you use Yard)
$ yard connect
Server   useyard.app (official · another: yard connect --server yard.example.com)
Code     K7QM-4P2X
Open     https://useyard.app/connect?code=K7QM-4P2X
✓ Confirmed
✓ Terminal   yard commands act as you, Alex Kim <alex@example.com> (key in a file only you can read)
✓ Computer   runs workspaces for Northport
Setting up Yard on this computer · yard 0.12.2 (/usr/local/bin/yard) · root@server
  1. Data directory ✓ /var/lib/yard
  2. Token          ✓ checked and saved (computer rnr_…)
  3. Mode           ✓ docker: one container per workspace
  4. Docker         ✓ docker 29.0.1 (installed just now)
  5. Box image      ✓ yard-box:latest built
  6. Service        ✓ yard-runner installed, enabled at boot, started
  7. Online         … waiting for this computer to connect
  7. Online         ✓ connected to https://api.useyard.app as rnr_…
Setup complete. This computer shows as online under Yard → Computers.
```

Every question says what Enter does, for example `Run as a background
service, started at boot? (Enter for yes, n for no)`.

1. **Data directory.** Where the machine keeps its settings and projects:
   `/var/lib/yard` as root on Linux, `~/.yard` otherwise. It is not asked
   for unless that cannot be used; give `--data-dir` for another one. A
   directory with other files in it is refused; the `bin` folder the
   install script puts `yard` in (`~/.yard/bin`) does not count. If this machine already
   runs Yard, see [Several Yard processes on one machine](#several-runners).
2. **Token.** The machine's token from the connect page (or `--token`),
   checked with Yard and saved straight away, before anything that can
   fail. A token Yard refuses fails here, in seconds.
3. **Mode.** Asked once (press Enter for Docker; see
   [Machine modes](#runner-modes)).
4. **Docker.** When Docker is missing on Linux and the script runs as root,
   it asks whether to install Docker Engine with Docker's own install script
   (`get.docker.com`). Press Enter to install it; the setup then enables and
   starts it and carries on. A stopped Docker is offered `systemctl enable
   --now docker`. As an ordinary user it prints the commands to run instead,
   for your account by name, "as root" or with `sudo` when sudo works for
   you. It tells apart a Docker that is not installed, one whose daemon is
   not running, a `docker` that could not be started at all, an account not
   in the `docker` group, and one added to the group after this shell
   started (log in again: `su - <user>`, a new SSH session or `newgrp
   docker`). Anything else is shown as Docker said it. On macOS and
   Windows, install Docker Desktop first. When it is installed but not
   running, the setup says so and offers to start it, then waits up to two
   minutes for it to answer.
5. **Box image.** Builds the workspace image (a few minutes the first time).
6. **Service.** Installs the background service, enables it at login or
   boot, and starts it. For an ordinary account on Linux it first turns on
   lingering (so the service runs without a login) and finds the account's
   systemd user session, also from a shell that came from `su`.
7. **Online.** Waits until the machine is connected to Yard. Only then does
   it print `Setup complete.` If the service stops (for example because the
   token was refused) or does not connect within 90 seconds, it prints why,
   the service's last log lines and what to run, and exits with an error.
   `--verbose` shows the log lines as they come. Ctrl-C while it waits stops
   only the waiting: the service keeps running.

**Carrying on.** When a step fails, the last line starts with `Next:` and
says what to do, which usually ends in `yard runner up`. The token, mode and data directory are
saved, so it is not asked for again and the steps already done are quick.

`yard connect` options (the same as `yard runner up`'s):

| Option | What it does |
| --- | --- |
| `--server <url>` | Another Yard than the official one (or set `YARD_SERVER`). |
| `--data-dir <path>` | Where the machine keeps its data. A new or empty directory, or one Yard already uses. |
| `--mode docker` or `--mode direct` | Choose the mode up front instead of being asked. |
| `--home-root <folder>` | Where projects are kept (default: `<data dir>/home`). Change it later with `yard runner config set home-root <folder>`. |
| `--install-docker` | Linux, as root: install Docker Engine without asking when it is missing. For unattended installs. |
| `--no-install-docker` | Never offer to install Docker. |
| `--yes` | Take the defaults without asking: add `yard`'s folder to `PATH` in your shell's profile, and with `--mode direct` skip the confirmation. |
| `--no-service` | Run Yard for this machine in this terminal instead of installing a service. |
| `--wait <seconds>` | How long to wait for the machine to come online (default 90). |
| `--no-browser` | Do not open the browser; open the printed link on any device. |

The install script itself takes `--dir <path>` (default: `~/.yard/bin`, or
`/usr/local/bin` as root), `--server <url>`, `--data-dir <path>` (passed on
to `yard connect`) and `--yes`, after `sh -s --`.

Without a terminal to ask on (a script, CI) and without `--install-docker`,
a missing Docker is not installed: the setup stops and says so.

Running the script again updates `yard`. Running `yard connect` again on a
machine that already runs Yard adds the organizations you choose to it;
see [Adding an organization to a machine](#add-org). It never takes over a
machine without asking.

### Windows

In PowerShell, with Docker Desktop running:

```sh
irm https://api.useyard.app/install.ps1 | iex
yard connect
```

Projects run as Linux containers under Docker Desktop. Windows support
is experimental.

In **Git Bash** (or MSYS2 or Cygwin) the macOS and Linux one-liner works
too: `curl -fsSL https://api.useyard.app/install.sh | sh` sees that it runs
on Windows and hands over to PowerShell's installer, with `--data-dir`. When
`powershell.exe` is not found, it prints the PowerShell line to run instead.

When the install folder is not on your `Path` yet, the setup prints an
**ACTION NEEDED** block with the two PowerShell lines that add it: run them,
or `yard` is only found in that window.

### Windows without Docker: direct mode {#windows-direct}

To work on something that needs Windows itself (a game, a desktop app), the
machine can run projects directly on the PC: agents are ordinary Windows
programs, the windows they open appear on your screen, and `yard-shot
screen` takes pictures of the desktop or of one window.

**It is not containerized.** Agents run as **your Windows account**: they can
read and change your files, use your network and devices, see your screen
and send it keys and clicks, and reuse sign-ins they find. Projects are not
separated from each other and have no memory or CPU limits. The setup says
all of this and asks you to type `direct`. Use it on a PC where you are the
only person with projects.

Install these first, then open a **new** PowerShell window so it finds them:

| What | How |
| --- | --- |
| Git for Windows | `winget install --id Git.Git -e`, or [git-scm.com](https://git-scm.com/download/win). Keep the default folder: Yard uses its `bash`, `sh` and Unix tools. |
| Python 3 | `winget install --id Python.Python.3.12 -e`, or [python.org](https://www.python.org/downloads/windows/). The `python3` that opens the Microsoft Store does not count. |
| An agent CLI | Claude Code: `irm https://claude.ai/install.ps1 \| iex`; Codex: `npm install -g @openai/codex` |

Then run the installer and answer `2` at the mode question (or run
`yard runner up --mode direct` afterwards). The setup finds Git Bash and
Python where they are installed (they need not be on `Path`), installs
`pywinpty` for terminals, asks for a folder for projects (Enter for
`%USERPROFILE%\yard`; keep it short, Windows paths stop at 260 characters),
and registers a Scheduled Task that starts Yard when you sign in. It
runs in your desktop session without a window of its own (on Windows 10
before version 1809 it has a console window, and closing it stops the
machine); `yard runner service logs` shows its output. It is not a Windows
service on purpose: a service
has no desktop, so games could not open windows and screenshots would be
empty. `--no-service` runs it in the PowerShell window instead.

**Git LFS.** Repositories that keep large files in Git LFS need git-lfs
where the machine runs git: tick **Git LFS** when installing Git for
Windows, or run `winget install --id GitHub.GitLFS -e`. Yard also
finds a git-lfs that is not on its own `Path` (installed after it started:
it reads the `Path` from the registry, and looks in Git for Windows'
`mingw64\bin` and in `Program Files\Git LFS`), so no restart or sign-out is
needed. An MSYS2 git-lfs (`C:\msys64\…`) is not used: the machine's Git for
Windows cannot run it. A project's worktree is checked out first and its
LFS files are downloaded after, with the repository's GitHub access; when
that fails the project still sets up, with pointer files and a note in its
chat that says why.

Not available in direct mode on Windows: hosted apps (they need Docker),
and per-project limits and usage numbers. A project's ports and its
agents' background work are found by process: a program counts as the
project's when it was started from there.

### A machine that already has yard

```sh
yard runner up --token <token>
```

## Adding an organization to a machine {#add-org}

A machine's Yard process serves as many organizations as you give it. When
the machine already runs Yard, you do not install it again: you add the
organization to the process that is there.

The usual way is `yard connect` again, or a code: in the new organization's
**Settings → Machines**, **Add a machine** and run the command under **On a
computer that has Yard** (see [Add a machine with a code](#add-a-machine)).
Both find the Yard that is there and offer to add the organization to it.
With a token you already have, add it by hand:

```sh
yard runner add-org <org-id> <token>
```

The running service opens a session for the organization within a few
seconds. There is no new service and no restart. Without a running service,
the session opens when Yard starts. For a machine in a container, run
it through compose, in the folder of its compose file:

```sh
docker compose -f runner-compose.yml run --rm yard-runner add-org <org-id> <token>
```

To stop serving an organization:

```sh
yard runner remove-org <org-id>
```

Its session closes within a few seconds and **its data stays**: nothing is
deleted. Add it again later and its projects are there.

### Running add-org again replaces the token {#add-org-again}

`add-org` for an organization that is already added does not fail: it asks
Yard about the new token and the one saved on the machine, then:

- the same token (or one it already replaced): nothing changes;
- a new token of the same machine (rotated in Yard): the token is updated;
- the saved token's machine was removed in Yard, or its token no longer
  works: the new token replaces it, and the organization's directory
  (`orgs/<org-id>`) is released so the new machine can claim it;
- the saved token still works for another machine: it asks first, and
  `--replace` answers yes. Without a terminal nothing changes and it prints
  the command with `--replace`;
- a token Yard refuses, or Yard cannot be reached: nothing changes.

### When an organization's session fails {#org-failed}

When Yard refuses an organization's session for good (its machine was removed,
or its directory belongs to another machine), the machine keeps serving the
other organizations and saves the reason. It does not try again until the
token or the directory changes. `yard runner status` lists every
organization with its state (`connected`, `connecting`, `failed` and why):

```sh
yard runner status
```

To recover, add a new machine for the organization in Yard and run
`yard runner add-org <org-id> <token>` with its token (see above). To let the
next machine of the organization take its directory over without a new token:

```sh
yard runner adopt-data-dir --org <org-id> --yes
```

**Where an organization's data lives.** Under the machine's data directory,
in `orgs/<org-id>/`: its project state, home directories, archive, trash
and vault key. Its boxes and app containers carry the label
`yard.org=<org-id>`. The machine's own identity, `config.json`, the lock and
hosting (the proxy and its listen address) stay at the top of the data
directory and are shared by every organization of that machine. Each
organization still has its own vault and its own quotas.

**Not a hard security boundary.** The organizations of one machine share one
Docker daemon, one proxy and one listen address; they are kept apart by
labels, name prefixes and separate vaults. That suits organizations you run
yourself. For tenants that must not trust each other, use a machine of its own
for each (see the next section).

### When the install script finds Yard already there {#when-the-install-script-finds-a-runner}

With **another** token on a machine that already runs Yard, the install
script (or `yard runner up`) says so and asks:

```
This machine already has a runner in /var/lib/yard
  runner rnr_…  ·  connected to https://api.useyard.app  ·  service yard-runner (running)
What should this token do?
  1) Add this org (org_…) to the existing runner: no new service, no restart (recommended)
  2) Add a second runner next to it, in /var/lib/yard/runner-2 (advanced)
  3) Replace that runner: move its service to this token (its workspaces stay in /var/lib/yard)
Choose 1, 2 or 3 [1]:
```

- **1** (the default, and what `--yes` picks) is the same as `yard runner
  add-org` with this token and the organization the token belongs to.
- **2** is the [advanced option](#several-runners) below.
- **3** moves the existing service to the new token. The projects in that
  directory belong to the old machine: the setup says whether it is running
  here and offers to stop it and release the directory, then
  carries on with the new token. Only do this when the old machine is gone for
  good. Said no to, it prints the commands to do it yourself (`yard runner
  service stop`, `yard runner adopt-data-dir --yes`, then `yard runner up
  --token <token> --replace`), joined with `;` on Windows so they run in
  PowerShell 5.

Without a terminal to ask on, nothing is changed and the commands for all
three are printed, `add-org` first. The same happens when the token's
organization cannot be resolved (a personal machine's token has none): add it
by hand with `yard runner add-org <org-id> <token>`.

## Several Yard processes on one machine (advanced) {#several-runners}

Most machines need only one Yard process, however many organizations it
serves. Run more only when you want one to be separate from the first: its own
data directory, its own service, its own Docker labels and its own update
and restart schedule, for example for an organization whose projects must
not share a machine with the others. Each one shows in Yard as a machine of
its own.

Each one has its own data directory and its own background service. To
choose it up front, answer **2** in the prompt above, or give the new one
its own directory:

```sh
curl -fsSL https://api.useyard.app/install.sh | sh -s -- --token <token> --data-dir /var/lib/yard/org-b
```

Answering **2** leaves the first one and its service as they are, and
sets up the new one in the first free `runner-N` folder, with a service of
its own.

**Services.** The one in the default data directory keeps the service
name every install had: `yard-runner` (systemd) or `app.useyard.runner`
(launchd). Every other data directory gets its own, named after its folder:
`/var/lib/yard/runner-2` runs as `yard-runner-runner-2` /
`app.useyard.runner.runner-2`.

**Managing each one.** Every `yard runner` command takes `--data-dir` to
pick which one; without it, it means the one in the default directory:

```sh
yard runner list                                         # every runner on this machine, its data directory and state
yard runner service status --data-dir /var/lib/yard/runner-2
yard runner service logs -f --data-dir /var/lib/yard/runner-2
yard runner config show --data-dir /var/lib/yard/runner-2
```

`yard update` updates `yard` once and restarts every one's service on
the machine.

Hosting is per Yard process: each one starts its own proxy, so two
that host apps cannot both listen on port 443 of the machine. Give
one a different address (`yard runner hosting set --listen …`).

## Moving to the per-org layout {#per-org-layout}

A machine that ran Yard before this layout kept one organization's state at the top
of its data directory. The first start of a version with the per-org layout
moves it, once, by itself:

- The state (`state/`, `home/`, `archive/`, `trash/`, `vault.key`) moves to
  `<data-dir>/orgs/default/`, after it was copied to
  `<data-dir>/backup-pre-orgs/`. `default` is the first organization's own
  name.
- The machine's own boxes are removed once. Their home directories moved, so
  they are made again the next time a project is used. Project files are
  not touched.
- Hosting, the proxy, `config.json`, the lock and the machine's id stay at the
  top.

Nothing else is needed: the machine connects as before, and `add-org` is
available from then on.

**Rollback.** If you need the previous version back:

```sh
yard runner service stop
yard runner org-layout rollback
```

Then start the previous version of Yard (with a service: install it
again or pin the previous build, then `yard runner service start`). The
rollback restores the single-organization layout from `backup-pre-orgs/`; it
refuses to run while Yard is using the data directory. Organizations that
were added with `add-org` are not served by the previous version, and any
change made to the first organization's state after the move is lost, since
the backup was taken at the move.

## yard runner up

`yard runner up` is the guided setup above. Run it again at any time: it
uses what was saved and only does what is still missing.

| Flag | What it does |
| --- | --- |
| `--token <token>` | Connect the machine with this token. Without it, the saved one is used, or the setup asks for it. |
| `--data-dir <path>` | The machine's data directory (see above). |
| `--service` / `--no-service` | Install the background service, or run in this terminal. Without either, a terminal is asked (Enter: the service); a run without a terminal stays in the foreground, as in a container. |
| `--mode docker` or `--mode direct` | How projects run. Asked the first time when not given; saved for later. |
| `--install-docker` / `--no-install-docker` | Install Docker Engine without asking (Linux, root), or never offer it. |
| `--wait <seconds>` | How long the Online step waits (default 90). |
| `--replace` | Move the machine in this data directory to the new token. |
| `--yes` | Take the defaults; with `--mode direct`, skip the confirmation. |
| `--rebuild` | Build the workspace image again. |
| `--no-gpu` | Do not build the GPU image, even when the machine has a GPU. |
| `--insecure` | Allow a plain `http://` API address. The token would travel unencrypted. |

Without the service Yard runs in the terminal until you press Ctrl-C;
`Setup complete.` is printed once it connects.

A data directory is used by one Yard process at a time. If one started in a terminal is
already running there, `up` says so, with its process id and how to see or
stop it, and does nothing.

### Machine modes {#runner-modes}

- **Docker** (default, recommended): every project runs in its own
  container, isolated from the machine.
- **Direct** (discouraged): no containers. Agents, terminals and everything
  a repository runs become ordinary processes on the machine, with access to
  its network, devices and, outside root on Linux, your own files. Use it
  only on a machine that cannot run Docker. The setup explains what it
  gives up and asks you to type `direct` to confirm. Direct mode needs
  `git`, `python3`, `bash` and `tar` on the machine, and the agent CLIs you
  want to use (`claude`, `codex`, `cursor-agent`).

`yard runner config set mode docker` switches a direct machine back to Docker.

## Running as a service

On macOS (launchd) and Linux (systemd), Yard can run in the background
and start again after a crash, at login or at boot. `yard runner up
--service` and the install script set this up; to do it yourself:

```sh
yard runner service install
```

| Command | What it does |
| --- | --- |
| `yard runner service install` | Install the service, start it and wait until the machine is online. Refused while the machine is not enrolled. |
| `yard runner service uninstall` | Remove the service. |
| `yard runner service status` | Whether it is installed and running, since when, whether it is connected to Yard, and its last log lines. |
| `yard runner service start` | Start it, and wait until the machine is online. |
| `yard runner service stop` | Stop it. It starts again at the next login or boot. |
| `yard runner service restart` | Restart it, and wait until the machine is online. |
| `yard runner service logs` | Show its log. `-f` follows it; `-n <lines>` sets how many lines (default 50). Without a service it shows the log of Yard started with `yard runner start`. |

`install`, `start` and `restart` wait, and fail with the reason and the
service's last log lines when it does not come online; `--no-wait`
returns at once. Every command takes `--data-dir` to pick which Yard process (see
[Several Yard processes on one machine](#several-runners)).

`service status` takes `--json` for the same as JSON, and `-n <lines>` for
how many log lines to show (default 10). It exits with 0 when the service
runs and 3 when it does not.

As root on Linux the service is system-wide; otherwise it belongs to your
user. On macOS Yard keeps the Mac from going to sleep while idle,
because a sleeping Mac takes its projects offline. Closing the lid still
puts it to sleep; the machine reconnects when it wakes.

### Running as a dedicated account {#dedicated-account}

On a Linux server Yard can run as an account of its own instead of
root. As root, once:

```sh
useradd -m runner-nps                 # the account
usermod -aG docker runner-nps         # it may use Docker
loginctl enable-linger runner-nps     # its services run from boot, with no login
```

Then log in as that account over SSH, with `machinectl shell runner-nps@`,
or with `su - runner-nps` (with the dash), check that `id` lists `docker`
and `docker version` shows a server version, and run the install command
there.

A plain `su runner-nps` (without the dash) keeps root's directory and
`PATH`. The setup works around the directory, and warns when an older
`yard` comes first on `PATH`. A shell from `su` also has no systemd user
session; the setup finds the account's session by itself once lingering is
on. When it is off and the account may not turn it on, the setup says so
before it asks for the token, and its last line is the command root runs:
`loginctl enable-linger runner-nps`.

To run Yard in a terminal instead, without a service:

```sh
yard runner start
```

It logs to the terminal and to `<data-dir>/logs/runner.log` (started again
past 10 MB), so `yard runner service logs` has something to show either way.

### When a project does not set up {#setup-debug}

A failed setup says which step failed and quotes git's own last line. The
project's **Details** under the message show the git command, the folder it
ran in, how it ended and how long it took, git's last 60 lines, and in
direct mode the git, git-lfs, `PATH` and `HOME` it had; **Copy** copies
them. The machine logs the same as a `container_setup_failed` line. Tokens
are never shown.

For more, start Yard with `--debug` (or set `YARD_DEBUG=git`, or
`yard runner config set debug git`): every git command is logged with its
timing and exit code, together with git's and git-lfs's own trace.

```sh
yard runner start --debug
```

## Change settings {#change-settings}

`yard runner config` shows and changes a machine's settings without running
the whole setup again. With `--data-dir` it addresses that Yard process.

```sh
yard runner config show
```

```
data directory  /var/lib/yard                          (default)
api             https://api.useyard.app                (saved)
token           yrn_…9f2c, confirmed 2026-10-05        (saved)
runner          rnr_…
mode            docker                                 (saved)
debug           off                                    (default)
service         yard-runner (running, enabled at boot)
```

Each value says where it comes from: saved, the environment, or the
default. The token is only shown by its first and last characters.
`--json` prints the same for scripts.

| Command | What it does |
| --- | --- |
| `yard runner config set token <token>` | Checks the new token with Yard first and saves it only when Yard accepts it; a refused token leaves the old one. Without a value it asks (hidden). |
| `yard runner config set mode docker` | Checks Docker (and offers to install it, as in the setup), builds the workspace image, then switches. |
| `yard runner config set mode direct` | Asks you to confirm, as the setup does (`--yes` skips it). |
| `yard runner config set data-dir <path>` | Points the service at another data directory that is already set up. Nothing is moved; the old service is removed. For a new directory, set Yard up there with `yard runner up --data-dir <path>`. |
| `yard runner config set debug git` | Logs every git command with its timing and git's own trace ([When a project does not set up](#setup-debug)). `off` turns it off. `YARD_DEBUG` wins. |

After a change the service is restarted and followed until the machine is
online. `--no-restart` only saves; without a service, the change applies at
the next `yard runner start`. A mode change is refused while projects run
on the machine. A setting that the service's environment sets (`RUNNER_TOKEN`,
`RUNNER_MODE`, `YARD_SERVER`, for example in a compose file) wins over
the saved one: `set` says so and tells you to change it there.

## Checking a machine {#checking-a-runner}

```sh
yard runner status
```

Shows where the machine's settings are, which API it is connected to,
whether its token is confirmed (`token saved, not confirmed yet` until it
first connects), the mode, whether it is running (and whether by the
service or in a terminal), and whether a newer build exists.

```sh
yard runner doctor
```

Shows what this machine offers: the mode, whether the workspace image is
there, whether the machine is connected to Yard, the GPU, whether Docker has
the Sysbox runtime (`sandboxedDocker`), the direct-address settings, and
hosting's listen address with any clash between the two. Use
it when a machine does not behave as expected.

```sh
yard runner check
yard runner install docker      # or git, python, wsl
```

`check` lists what the machine has and lacks, one line each, and every
problem names its error code and a guide (for example `YRD-DOCKER-002 ·
https://useyard.app/docs/troubleshooting/docker-not-running`). `install`
installs one missing piece the usual way for the platform. A failed
`yard runner up` ends with the same code and guide on its `Next:` line.

## Docker inside containers {#docker}

With Sysbox installed on a Linux machine, `yard runner setup` also builds the
Docker sidecar image, and a project on the machine can have **Docker inside
containers**. The web app does not offer the switch for it yet. With it on,
agents and terminals in that project's containers can use `docker` and
`docker compose`. They talk to a Docker daemon of the project's own, run in
a sandboxed container next to them, never to the machine's Docker, and no
container is ever privileged. A port a container publishes is reached at
`docker:<port>`. A [Docker Compose](#docker-compose) machine gets it the same
way: install Sysbox on the host, then `docker compose -f runner-compose.yml
up -d` again so the machine sees the runtime and builds the sidecar image.
See the runner
guide in the repository (the "Docker inside containers" section of
`docs/runner.md`) for
what the sandbox can touch.

Both print JSON.

## Android emulator (KVM) {#kvm}

On a Linux machine with hardware virtualisation (`/dev/kvm`), Yard
reports it (`yard runner doctor` shows `"kvm": { "gid": … }` under
`capabilities`), and a project on it can have the **Android emulator
(KVM)**. The web app does not offer the switch for it yet. With it on, the
project's containers get the device, and nothing else: no capability or privilege is added.
Agents can run `yard android setup` and `yard android start` to open an
Android emulator, and look at a React Native or Expo app's screens.

Which machines have it: a Linux server or PC on bare metal (with
virtualisation on in its firmware), and cloud VMs only with nested
virtualisation (for example Google Cloud with
`--enable-nested-virtualization`, or AWS `.metal` instances). Docker Desktop
on macOS and Windows does not pass it to containers. A
[Docker Compose](#docker-compose) machine finds the host's `/dev/kvm` through
Docker, so it needs no change to its compose file.

## Updating

A machine checks for a newer build when it starts and every few hours. When
there is one, `yard runner status` says so. To update, on the machine:

```sh
yard update
```

This downloads the newest build from the API the machine is connected to,
checks it, replaces `yard` and restarts every Yard service on the
machine. `yard update --check`
only says whether there is one.

The web app does not offer an update button for a machine yet.

### Machines that cannot update themselves {#manual-update}

Two kinds of machine need more than `yard update`:

- **Windows builds before 0.50.2** take themselves for a checkout and refuse
  `yard update` ("this runner runs from a checkout"). Run the installer again
  in PowerShell, without a token:

  ```sh
  irm https://api.useyard.app/install.ps1 | iex
  ```

  It moves the running `yard.exe` aside, puts the new one in its place and
  restarts Yard's scheduled task. From then on `yard update` works.
- **A machine run from a checkout** of the repository (`bun apps/runner/src/cli.ts …`)
  has no executable to swap. `yard update` prints the checkout's folder and
  the commands that update it:

  ```sh
  cd "<checkout>" && git pull --ff-only && bun install
  ```

  then restart Yard. `yard update --pull` runs them for you and
  restarts the service; it refuses when the checkout has changes or
  the pull is not a fast-forward.

To have a machine install new builds by itself, between jobs, set
`RUNNER_AUTO_UPDATE=1` in its environment before installing the service.

## Docker Compose

On a Linux server with Docker Engine, or a platform such as Coolify or
Portainer, the machine's Yard can itself be a container. Yard serves the compose
file at `https://api.useyard.app/runner-compose.yml` (a self-hosted Yard at
its own address). It needs no token: connect it once, then start it.

```sh
curl -fsSLO https://api.useyard.app/runner-compose.yml
docker compose -f runner-compose.yml run --rm yard-runner connect   # prints a code and a link; confirm it in the browser
docker compose -f runner-compose.yml up -d
```

`connect` asks only about running projects (nothing in the container would
use a terminal key), keeps its token in `/var/lib/yard` and exits. On Coolify
or Portainer, where there is no terminal, just deploy the file: the first
start prints the code and the link in the log, and the machine starts once
you confirm. A setup token works too: the **Docker Compose** tab of the
machine's **Setup steps** (see [The setup token](#register-a-runner)) shows
the file with `YARD_SERVER` and `RUNNER_TOKEN` to set. Leave
`RUNNER_DATA_DIR` unset.

A server that already runs a compose machine takes another organization the
same way as any machine: `docker compose -f runner-compose.yml run --rm yard-runner
add-org <org-id> <token>` (see [Adding an organization to a
machine](#add-org)).

The compose file also passes `RUNNER_HOSTING_LISTEN` through to the container.
Leave it as it is unless another proxy on the server holds port 443:

```yaml
environment:
  RUNNER_DATA_DIR: ${RUNNER_DATA_DIR:-/var/lib/yard}
  # Where the runner's proxy (yard-proxy-<id>) listens. The default,
  # 127.0.0.1:8443, is reachable from the host only. Change it when a proxy
  # in a container (Coolify's Traefik) has to reach it: use the Docker
  # bridge address, such as 172.17.0.1:8443 (see "Behind Coolify or Traefik").
  RUNNER_HOSTING_LISTEN: '${RUNNER_HOSTING_LISTEN:-127.0.0.1:8443}'
```

Things to know:

- Projects still get one container each. Yard starts them through
  the host's Docker socket, which is mounted into Yard's own container
  only.
- Project files live in `/var/lib/yard` on the host. That path must be
  the same inside and outside the container, and it is the only folder the
  file mounts.
- `RUNNER_DATA_DIR` is optional. Unset, Yard uses `/var/lib/yard`. If
  you set it, it must be `/var/lib/yard` or a folder inside it, such as
  `/var/lib/yard/runner-2`. Anything else, for example `/var/lib/yard-2`,
  exists only inside Yard's container: Docker on the host cannot see
  it, and every project fails to start.
- Restarting the container fetches the newest Yard build, and the file
  sets `RUNNER_AUTO_UPDATE=1`, so it also updates itself between jobs.
- The file mounts the host's `/etc/machine-id`, so a recreated container
  still counts as the same machine (see below).

### When the compose file changes {#compose-file-updates}

Updating the machine replaces the Yard build inside the container, not the
compose file around it. The file carries its own version,
`RUNNER_COMPOSE_VERSION`, and the machine reports it. The web app does not
show yet when Yard serves a newer file; compare the version in your file
with the one at `/runner-compose.yml`. Files from before the variable
existed count as version 1.

To move to the new file, download `/runner-compose.yml` again, keep your
`RUNNER_TOKEN` (and `RUNNER_DATA_DIR` if you set one), and redeploy. A
`RUNNER_API_URL` you set for an older file still works with the new one;
`YARD_SERVER` is its new name. Do not edit `RUNNER_COMPOSE_VERSION` yourself.


### When the data directory is wrong

At start Yard asks Docker how its own container's folders map to the
host. When its data directory is not at the same path on both sides, it
still comes online, but new projects are refused at once with
the same text, and its log has a `data_dir_not_shared` line. For example:

```
RUNNER_DATA_DIR is /var/lib/yard-130p, but this container only shares /var/lib/yard with the host,
so Docker cannot see this computer's files and no workspace can start. Remove RUNNER_DATA_DIR to use
/var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2.
```

To fix a machine deployed this way:

1. Stop it (stop the Coolify / Portainer resource, or `docker compose -p
   <project> down`).
2. If the old folder holds anything (it did only if you mounted it
   yourself), move it on the host into `/var/lib/yard`, for example `mv
   /var/lib/yard-130p /var/lib/yard/runner-2`. A folder that existed only
   inside the container is gone with it; nothing to move.
3. Remove `RUNNER_DATA_DIR`, or set it to the folder inside `/var/lib/yard`
   (`/var/lib/yard/runner-2`).
4. Redeploy. Once the machine is back online, projects start again.

### Several compose machines on one server (advanced) {#several-compose-runners}

One compose machine serves every organization you add to it with `add-org`.
Run a further compose machine only when you want one that is separate: its own
container, data directory and update schedule. Each further one needs:

- **Its own connection.** `docker compose -p yard-runner-2 -f runner-compose.yml run --rm yard-runner connect`
  with its own `RUNNER_DATA_DIR` (or a setup token, see [The setup token](#register-a-runner)).
- **Its own deployment.** A separate Coolify or Portainer resource, or with
  plain compose its own project name. Without `-p`, `docker compose up` in
  the same folder replaces the first one's container.
- **Its own `RUNNER_DATA_DIR` inside `/var/lib/yard`**: `/var/lib/yard/runner-2`,
  `/var/lib/yard/runner-3`, and so on. Never a sibling such as
  `/var/lib/yard-2`.
- **Nothing else changed in the compose file.** The volume stays
  `/var/lib/yard:/var/lib/yard` for every one, as do the Docker socket
  and `/etc/machine-id`. Each one's identity comes from its own key in
  its own data directory, so sharing the machine id is fine.

With plain compose, the second one on the same server:

```sh
RUNNER_TOKEN=<second token> RUNNER_DATA_DIR=/var/lib/yard/runner-2 \
  docker compose -p yard-runner-2 -f runner-compose.yml up -d
```

What they share, and why it is fine:

- **One Docker daemon.** Every project container is named and labelled by
  its project id, and each machine only touches its own.
- **The same uid range.** Each one hands out uids and gids from 62000 up,
  so two machines' project files can show the same number on the host.
  They stay apart, because each box mounts only its own project's home.
- **The first one's folder.** Yard never looks into folders of its
  data directory it did not make, so `/var/lib/yard/runner-2` inside the
  first one's `/var/lib/yard` is left alone.

Two machines pointed at the same folder do not take turns: the second one
logs `data_dir_taken` and waits until that folder is free. Give it its own
folder instead.

For machines installed with the install script, see
[Several Yard processes on one machine](#several-runners). To serve more
organizations from the machine you have, see [Adding an organization to a
machine](#add-org).

## The hardware a machine is pinned to {#the-runners-machine}

A machine in Yard is pinned to the computer it first connects from. A copy
of its token alone is not enough to receive project files or agent work on
another computer.

When the machine's token is used from another computer (different
hardware, or the machine's data folder copied elsewhere), that connection is
held: connected, but given no work, and the organization's admins are
notified. The web app does not offer approving or rejecting the new
hardware yet.

### Moving a machine to other hardware {#moving-a-runner-to-another-machine}

The web app does not offer resetting a machine's pin yet. To move, add the
new computer as a machine of its own ([Add a machine with a
code](#add-a-machine)), then remove the old one in **Settings → Machines**.
Give every computer its own machine in Yard; two computers cannot share one.

## Vault access {#vault}

Secrets you store (agent sign-ins and API keys, app and monitor secrets,
database addresses, bucket keys, webhooks, integration keys) are sealed to
your organization's **vault**. Only machines that hold it can open them;
Yard's servers store them sealed and cannot.

- The organization's first machine makes the vault when it connects. Its
  fingerprint is shown in **Settings → Secrets**, and the machine logs the
  same one when it loads it (`vault_loaded`).
- Every other machine, a member's personal machine included, waits under
  **Waiting for approval** in **Settings → Secrets** with its hostname and
  key fingerprint until an admin chooses
  **Approve vault access**. A machine that already holds the vault then shares
  it, so one of them must be online. Until then the approved machine is
  listed under **Computers that hold it** with "Approved, waiting for a
  computer that holds the vault to come online"; it gets the key within
  seconds of a holder connecting. When something fails, the row says why. A
  machine that has the key but has not opened it says "not loaded yet" after
  its key. `yard runner status` prints the key fingerprint of the
  machine's first organization and, under `orgs`, of each one added with
  `add-org` (each has its own key).
- A machine without access answers "This computer has no vault access" for work
  that needs a secret. When no machine that holds the vault is online, bucket
  links, alert webhooks and transcription wait or fail with a message.
- **Revoke** next to a machine in **Settings → Secrets** (or removing the
  machine, or rejecting its new hardware) takes the access away. The machine may still know the old key, so
  choose **Rotate vault** there: a machine that holds
  it makes a new key and seals every secret again.
- If every machine that holds the vault loses its data folder, or none that is
  online can open the key, the secrets cannot be opened any more.
  **Settings → Secrets** says so, and an admin can choose **Reset
  vault** there: an online machine makes a new vault, the machines approved for
  the old one get its key, and the secrets sealed to the old one are deleted,
  so you enter them again. Reset is refused while a machine that opens the key
  is online. Keep at least two machines with access, or back up the data
  folders, if that matters to you.

## Rotating the token

The web app does not offer rotating a machine's token yet. A machine whose
token leaked can be removed in **Settings → Machines** and added again with
a new code ([Add a machine with a code](#add-a-machine)). On the machine,
`yard runner config set token <token>` swaps in a token you already have
(see [Change settings](#change-settings)).

## A machine's own address {#own-address}

By default, terminals and file downloads travel through Yard's API. A
machine can also serve them to browsers directly, on an https address of its
own, which is faster when the machine is far from the API.

1. On the machine, choose where Yard listens, then restart it:

   ```sh
   # behind your own reverse proxy or tunnel that serves https
   yard runner direct set --listen 127.0.0.1:7443

   # or with your own certificate
   yard runner direct set --listen 0.0.0.0:443 --cert cert.pem --key key.pem

   yard runner service restart
   ```

2. Give Yard the address browsers use, for example
   `https://runner-1.example.com`. The web app does not offer this field
   yet, so a machine set up now cannot be given an address; one set
   earlier keeps it. Yard checks that the address answers as this machine,
   and checks again every hour. Only a pinned machine can have an address.

`--cert` and `--key` go together. Without them, something in front of the
machine must serve https.

When the address cannot be reached from a browser, that browser goes
through the API instead. A terminal shows "direct" while it is connected
directly. Uploads, screenshots and the live view always go through the API.

To stop:

```sh
yard runner direct off
yard runner service restart
```

Browsers then go through the API again.

## Hosting apps on a machine {#hosting}

A machine can also run your projects' apps and give each a URL (see
[Apps](../features/apps.md) and [Hosting](../computers/hosting.md)).
Turning it on, the domain, TLS mode, max apps and the free subdomain on
yrd.sh are settings Yard keeps for the machine; the web app does not offer
them yet, so only a machine whose hosting was turned on earlier hosts apps
now. The machine needs Docker: Yard starts a Traefik
proxy (`yard-proxy-<id>`, one per machine, shared by every
organization the machine serves) by itself.

Only a few settings stay on the machine. Set them, then restart Yard:

```sh
# a certificate of your own (TLS "manual")
yard runner hosting set --cert cert.pem --key key.pem

# a wildcard certificate through Cloudflare (TLS "dns01")
yard runner hosting set --dns-token-file /etc/yard/cloudflare-token --acme-email ops@example.com

yard runner service restart
yard runner hosting doctor
```

`yard runner hosting doctor` checks DNS, the `_yard-verify` TXT record,
Docker (and says why it does not answer), what the running Yard itself
last saw, the proxy image, ports 443 and 80 (naming a container that already
holds one), and the tunnel to yrd.sh.
`yard runner hosting status` shows what the machine last reported.

### What the doctor prints {#hosting-doctor}

`yard runner hosting doctor` prints the proxy diagnosis first (the mode,
and one line per check, `✓` fine, `!` worth a look, `✗` broken, `-`
skipped), then the host checks. A machine behind Coolify, healthy:

```
Mode: coolify — Yard runs in a container; proxy is coolify-proxy (Coolify) on 443

✓ Port 443 holder: coolify-proxy holds 443 (a container).
✓ Listen address: 172.17.0.1:8443 is a loopback or private address.
✓ Proxy reaches the computer: coolify-proxy shares the network coolify with the computer's container …
✓ Request from inside the proxy: 172.17.0.1:8443: answers.

✓ hosting.example.com → 203.0.113.10
✓ *.hosting.example.com (doctor-k3x9ab.hosting.example.com) → 203.0.113.10
✓ _yard-verify.hosting.example.com TXT "yard-verify=…"
✓ docker answers
✓ Yard last saw (2026-10-15T09:12:44Z): docker answers, proxy running
✓ traefik:v3.4 is present
✓ yard-proxy-rnr_… is running
  the proxy listens on 172.17.0.1:8443 (from RUNNER_HOSTING_LISTEN)
✓ port 8443 is the proxy's
! tls off: put an https proxy (or tunnel) in front of this port
```

| Line | What it checks |
| --- | --- |
| `<domain> →`, `*.<domain> →` | The domain and a random name under it resolve, to the same address. |
| `_yard-verify.<domain> TXT` | The ownership record Yard keeps for the machine's domain is published. |
| `docker` | Docker answers, and why not when it does not (not on PATH, no permission on the socket, daemon not running). |
| `Yard last saw` | What the **running** Yard itself saw (Docker, proxy), which can differ from this shell's. |
| `traefik:v3.4 is present` | The proxy image is pulled (turning hosting on pulls it). |
| `yard-proxy-<id>` and the port lines | The proxy runs, where it listens and why, and that nothing else holds the port; another container holding it is named. |
| `tls` | `off` is a reminder that an https proxy has to be in front. |
| `tunnel to the edge` | With a free subdomain on yrd.sh in Tunnel mode: connected or not. |
| `Addresses for app networks` | How many subnets of `RUNNER_NETWORK_POOL` are in use; `!` above 80%, or when the pool is `docker`. |

The exit code is non-zero when a line is `✗`. When the proxy cannot reach
the machine, the doctor proposes a change (a new listen address and the
proxy's route file) as a diff and applies it only with `--apply`; add
`--json` for the report as data.

**Ports.** With a domain of your own the proxy listens on `0.0.0.0:443`
(`--listen` changes it), and on port 80 too with TLS `http01`. With only a
free subdomain on yrd.sh in **Tunnel** mode, the machine connects out and
needs no open port. A machine's own address and hosting cannot both use port
443: move one (`yard runner direct set --listen …` or
`yard runner hosting set --listen …`).

**A machine in a container, or behind Coolify.** A machine started from
`runner-compose.yml` hosts apps too: it joins the proxy's network and
each project's network by itself. On a server where another proxy already
holds ports 80 and 443 (Coolify's `coolify-proxy`, Caddy, nginx), the machine
notices it and goes **behind** that proxy by itself: it listens on
`127.0.0.1:8443`, with TLS off and no port 80, and `yard runner hosting
doctor` prints a config to paste into the other proxy. [Hosting behind another
proxy](behind-proxy.md) explains it, with pages for [nginx](behind-nginx.md), [Caddy](behind-caddy.md), [Traefik](behind-traefik.md) and [a setup by hand](behind-manual.md); `yard hosting doctor` diagnoses it, including why wildcard certificates need
DNS-01 there and why a domain such as `useyard.app` never appears in an app's
address; [Run a machine on Coolify](coolify.md) walks through the install.
`RUNNER_HOSTING_LISTEN` in the machine's environment does the same
from the machine, and wins over the field:

```yaml
# runner-compose.yml, or the service's environment in Coolify
environment:
  RUNNER_HOSTING_LISTEN: 127.0.0.1:8443
```

Then either turn on **Free subdomain on yrd.sh** in **Tunnel** mode (no open
port and no certificate on the server), or keep a domain of your own with TLS
mode **off** and let the other proxy serve https for `<domain>` and
`*.<domain>` and pass requests on to that address.

### Network addresses {#network-pool}

Each project's apps get a Docker network of their own (`yard-net-<project>`),
and each project's boxes one too (`yard-box-<project>`). The machine gives
each a small subnet, a `/24`, from `10.213.0.0/16`: room for 256 networks.
It skips any subnet another Docker network or one of the machine's routes
already uses. A project's network is removed when its last app stops, and the
machine removes its own networks that no app is on when it starts and
regularly after that.

Change the range when `10.213.0.0/16` is used on your network (a LAN or a
VPN the machine does not route itself), or when you need more networks:

```yaml
environment:
  RUNNER_NETWORK_POOL: 10.88.0.0/16   # the range networks are taken from
  RUNNER_NETWORK_PREFIX: "25"         # the size of each, /20 to /28 (default 24)
```

`RUNNER_NETWORK_POOL=docker` leaves the choice to Docker, as machines did
before: each network then takes one of Docker's default pools, about 31 per
machine. When no address is left, an app's start fails with "The computer has
no network addresses left for this project": stop the apps of finished
projects, or widen the range. Networks that already exist keep their
addresses.

### Behind Coolify or Traefik {#behind-coolify}

The usual shape on a server that already runs Coolify:

1. The machine's Yard runs in a container (the compose file above). Coolify's proxy
   (Traefik) holds ports 80 and 443 on the host.
2. The machine's own proxy, `yard-proxy-<id>`, listens on the **Docker bridge
   address** and not on loopback, because Coolify's proxy is a container and
   its `127.0.0.1` is its own:

   ```yaml
   environment:
     RUNNER_HOSTING_LISTEN: 172.17.0.1:8443
   ```

3. TLS is **off** for the machine's hosting: the other proxy terminates
   https. The web app does not offer the TLS setting yet.
4. Coolify's Traefik serves https for `<domain>` and `*.<domain>` (a
   wildcard certificate, so DNS-01) and forwards to `172.17.0.1:8443`. Run
   `yard runner hosting doctor` to get the route file for your proxy.

The step-by-step is in [Run a machine on Coolify](coolify.md), and the Traefik
route file in [Traefik](behind-traefik.md); this page does not repeat them.
Firewall `8443` to the proxy: a bridge address is not reachable from outside,
but a `0.0.0.0` listen address would be.

**When hosting does not start.** `yard runner hosting status` and a refused
start name the cause: Docker is not available, with the reason (not on
PATH, no permission on the socket, the daemon not running, a timeout), or
hosting could not start its proxy, with the proxy's error. Yard tries again
by itself, after 30 seconds and then up to every 5 minutes, and checks Docker
again whenever an app is started, so you do not have to restart it once the
cause is gone.

**A separate machine for apps.** Hosting puts a proxy that faces the internet
on the machine. To keep it away from your projects' files, use another
machine for hosting that runs no projects. The web app does not offer the
switches for this yet.

**From a hoster.** A machine that ran `yard hoster` becomes a hosting-only
machine after `yard update`, with the same token: its settings move into the
machine's on the first start, and `yard hoster` still works for one release,
printing the new command.

## Settings

Yard on the machine reads a few settings from its environment. Set them before
`yard runner up --service` or `yard runner service install`, which copy
them into the service.

| Variable | Default | What it does |
| --- | --- | --- |
| `RUNNER_DATA_DIR` | `~/.yard`, or `/var/lib/yard` as root on Linux | Where the machine keeps its settings and projects; the same as `--data-dir`. The first machine to connect from it owns it; any other refuses to start there (`yard runner adopt-data-dir --yes` hands it over). Never share one between two machines. |
| `RUNNER_BOX_IDLE_MINUTES` | `30` | Stop a project container nobody has used for this long (0 = never). |
| `RUNNER_AGENT_CONCURRENCY` | `4` | How many agent turns may run at once. A value Yard keeps for the machine takes precedence. |
| `RUNNER_TRASH_HOURS` | `24` | How long a deleted project's files are kept on the machine (0 = keep). |
| `RUNNER_ARCHIVE_DAYS` | `30` | How long an archived project's local copy is kept (0 = keep). |
| `RUNNER_HOUSEKEEPING_PING_URL` | unset | The ping URL of a cron monitor. The machine calls it after each hourly clean-up of deleted and archived files, and `<url>/fail` when the clean-up failed. |
| `RUNNER_KEEP_AWAKE` | on | macOS: keep the machine from idle sleep. `0` turns it off. |
| `RUNNER_AUTO_UPDATE` | off | Install newer builds by itself, between jobs. |
| `RUNNER_HOSTING_LISTEN`, `RUNNER_HOSTING_CERT`, `RUNNER_HOSTING_KEY`, `RUNNER_HOSTING_ACME_EMAIL`, `RUNNER_HOSTING_DNS_TOKEN_FILE`, `RUNNER_HOSTING_WEB_URL`, `RUNNER_HOSTING_TUNNEL_PORT` | see [Hosting](#hosting) | The machine's hosting settings, as `yard runner hosting set` saves them. |

### When the machine is busy

New agent turns wait for the machine when it is above the CPU threshold or
the memory threshold (90% each by default): they wait in the machine's
queue and start one at a time once both are 10 points below. Turns already
running finish. A spike of a few seconds does nothing. When the load is
critical, the machine also pauses projects nobody is using and starts them
again once it is back to normal; a project someone stopped stays stopped.
The web app does not offer the thresholds or the queue yet. Machines
running a build before 0.12.0 have no load gate: update them first.
