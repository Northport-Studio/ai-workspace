---
title: Connect a runner
slug: install/runner
description: Turn a server, a cloud VM or your own computer into a runner that hosts your organization's workspaces.
section: Install
order: 2
updated: 2026-10-05
covers:
  - apps/runner/src/cli.ts
  - apps/runner/src/service.ts
  - apps/runner/src/update.ts
  - apps/runner/src/device.ts
  - apps/api/src/v1/runners.ts
  - apps/api/src/lib/install-scripts.ts
  - apps/web/src/routes/(app)/[org]/runners/+page.svelte
  - apps/runner/src/direct/policy.ts
  - apps/api/src/lib/private-content.ts
  - docs/runner.md
---

A runner is the machine where workspaces live: their files, containers,
repositories, terminals and agents. It can be a server, a cloud VM or the
computer under your desk. A workspace is placed on one runner when it is
created.

A runner connects **out** to Yard over one connection. It needs no open
port, no public IP address and no certificate.

## Requirements

| | |
| --- | --- |
| System | macOS, Linux (Ubuntu or Debian recommended) or Windows (experimental) |
| Docker | Docker Desktop (macOS, Windows) or Docker Engine 24 or newer (Linux), running |
| Account | Your own user account is enough. As root on Linux, each workspace also gets its own system user. |
| Disk | Room for your repositories and their checkouts, plus about 4 GB for the workspace image |
| GPU (optional) | An NVIDIA GPU with its driver and `nvidia-container-toolkit` (Linux) |

Every workspace runs in its own Docker container, so agents, terminals and
code from repositories never run directly on the machine.

## Register a runner

Organization admins register runners:

1. Open **Runners** in the organization's sidebar and choose **+ Register
   runner**.
2. Give it a name.
3. Pick how to install it: **macOS / Linux**, **Windows**, **Compose**, or
   **Installed** (for a machine that already has the `yard` CLI).
4. Copy the command and run it on the machine.

The command carries the runner's token. It is shown only once, so run it
now or keep it somewhere safe. Once the machine connects, the runner shows
as **online** and new workspaces can use it.

## Install and connect

### macOS and Linux

```sh
curl -fsSL https://api.useyard.app/install.sh | sh -s -- --token <token>
```

The script installs the `yard` CLI (see [Install the yard CLI](cli.md))
and then runs `yard runner up` for you. That:

1. asks once how workspaces should run (press Enter for Docker; see
   [Runner modes](#runner-modes));
2. checks Docker and builds the workspace image (a few minutes the first
   time);
3. connects the runner to Yard;
4. installs it as a background service that starts at login or boot.

Script options, after `sh -s --`:

| Option | What it does |
| --- | --- |
| `--token <token>` | The runner's token (or set `YARD_TOKEN`). |
| `--api <url>` | Connect to another API than the one the script came from. |
| `--dir <path>` | Where to put `yard` (default: `~/.yard/bin`, or `/usr/local/bin` as root). |
| `--mode docker` or `--mode direct` | Choose the mode up front instead of being asked. |
| `--yes` | With `--mode direct`: skip the confirmation. |
| `--no-service` | Run the runner in this terminal instead of installing a service. |
| `--insecure` | Allow a plain `http://` API address. |

Running the script again on a machine where the runner already runs updates
`yard` and moves the service to the token you give. It never starts a
second runner.

### Windows

In PowerShell, with Docker Desktop running:

```sh
$env:YARD_TOKEN = "<token>"; irm https://api.useyard.app/install.ps1 | iex
```

Workspaces run as Linux containers under Docker Desktop. There is no
background service on Windows: the runner runs in that PowerShell window.
Windows support is experimental.

### A machine that already has yard

```sh
yard runner up --token <token> --service
```

## yard runner up

`yard runner up` prepares the machine, connects the runner and runs it. Run
it again at any time: it only does what is still missing.

| Flag | What it does |
| --- | --- |
| `--token <token>` | Connect the runner with this token. Without it, the saved one is used. |
| `--api <url>` | With `--token`: the API to connect to, for a self-hosted Yard. Default: `https://api.useyard.app`. |
| `--service` | Install and start the background service instead of running in this terminal. |
| `--mode docker` or `--mode direct` | How workspaces run. Asked the first time when not given; saved for later. |
| `--yes` | With `--mode direct`: skip the confirmation. |
| `--rebuild` | Build the workspace image again. |
| `--no-gpu` | Do not build the GPU image, even when the machine has a GPU. |
| `--insecure` | Allow a plain `http://` API address. The token would travel unencrypted. |

Without `--service` the runner runs in the terminal until you press Ctrl-C.

Only one runner runs per machine. If one is already running, `up` says so,
with its process id and how to see or stop it, and does nothing. With
`--service` and a new token, it moves the running service to the new token
instead; if the new token does not work, the service starts again on the
old one.

### Runner modes

- **Docker** (default, recommended): every workspace runs in its own
  container, isolated from the machine.
- **Direct** (discouraged): no containers. Agents, terminals and everything
  a repository runs become ordinary processes on the machine, with access to
  its network, devices and, outside root on Linux, your own files. Use it
  only on a machine that cannot run Docker. The runner explains what it
  gives up and asks you to type `direct` to confirm. Direct mode needs
  `git`, `python3`, `bash` and `tar` on the machine, and the agent CLIs you
  want to use (`claude`, `codex`, `cursor-agent`).

`yard runner up --mode docker` switches a direct runner back to Docker.

## Running as a service

On macOS (launchd) and Linux (systemd), the runner can run in the background
and start again after a crash, at login or at boot. `yard runner up
--service` and the install script set this up; to do it yourself:

```sh
yard runner service install
```

| Command | What it does |
| --- | --- |
| `yard runner service install` | Install the service and start it. |
| `yard runner service uninstall` | Remove the service. |
| `yard runner service status` | Whether it is installed and running, since when, whether it is connected to Yard, and its last log lines. |
| `yard runner service start` | Start it. |
| `yard runner service stop` | Stop it. It starts again at the next login or boot. |
| `yard runner service restart` | Restart it. |
| `yard runner service logs` | Show its log. `-f` follows it; `-n <lines>` sets how many lines (default 50). |

`service status` takes `--json` for the same as JSON, and `-n <lines>` for
how many log lines to show (default 10). It exits with 0 when the service
runs and 3 when it does not.

As root on Linux the service is system-wide; otherwise it belongs to your
user. On macOS the runner keeps the Mac from going to sleep while idle,
because a sleeping Mac takes its workspaces offline. Closing the lid still
puts it to sleep; the runner reconnects when it wakes.

To run the runner in a terminal instead, without a service:

```sh
yard runner start
```

## Checking a runner

```sh
yard runner status
```

Shows where the runner's settings are, which API it is connected to, the
mode, whether it is running (and whether by the service or in a terminal),
and whether a newer build exists.

```sh
yard runner doctor
```

Shows what this machine offers: the mode, whether the workspace image is
there, whether the runner is connected to Yard, the GPU, and the
direct-address settings. Use it when a runner does not behave as expected.

Both print JSON.

## Updating

A runner checks for a newer build when it starts and every few hours. When
there is one, `yard runner status` and the Runners page say so. To update:

```sh
yard update
```

This downloads the newest build from the API the runner is connected to,
checks it, replaces `yard` and restarts the service. `yard update --check`
only says whether there is one.

Organization admins can also choose **Update** next to an online runner on
the Runners page. If a terminal command or an agent turn is running on it,
Yard asks you to try again once it is idle. Runners
too old for that button need one `yard update` on the machine first.

To have a runner install new builds by itself, between jobs, set
`RUNNER_AUTO_UPDATE=1` in its environment before installing the service.

## Docker Compose

On a Linux server with Docker Engine, or a platform such as Coolify or
Portainer, the runner can itself be a container. In **Register runner**,
choose **Compose**: copy the compose file and set the two variables shown,
`RUNNER_API_URL` and `RUNNER_TOKEN`. The API also serves the file at
`https://api.useyard.app/runner-compose.yml`.

```sh
docker compose -f runner-compose.yml up -d
```

Things to know:

- Workspaces still get one container each. The runner starts them through
  the host's Docker socket, which is mounted into the runner's container
  only.
- Workspace files live in `/var/lib/yard` on the host. That path must be
  the same inside and outside the container.
- Restarting the container fetches the newest runner build, and the file
  sets `RUNNER_AUTO_UPDATE=1`, so it also updates itself between jobs.
- The file mounts the host's `/etc/machine-id`, so a recreated container
  still counts as the same machine (see below).

## The runner's machine

A runner is pinned to the machine it first connects from. A copy of its
token alone is not enough to receive workspace files or agent work on
another machine.

When the runner's token is used from another machine (a different
computer, or the runner's data folder copied elsewhere), that connection is
held: connected, but given no work. The organization's admins are notified,
and the Runners page shows that the runner connected from another machine:

- **Approve this machine** pins the runner to the new machine. It goes live
  straight away, without reconnecting.
- **Reject** closes the connection and refuses that machine from then on.
  Rotate the token too.

### Moving a runner to another machine

Open the runner's **Settings** on the Runners page and choose **Reset
device**. The runner forgets its machine, and the next machine that
connects with its token is pinned without asking. Then install the runner
on the new machine with the same token, or rotate the token first and use
the new one.

Rotating the token keeps the pin: the pin belongs to the runner, not the
token. Give every machine its own runner; two machines cannot share one.

## Rotating the token

In the runner's **Settings**, **Rotate token** gives it a new token and
revokes the old one. An online runner receives the new token over its
connection and stays connected; nothing has to be done on the machine. An
offline runner is shown the command to reconnect it with the new token.

## A runner's own address {#own-address}

By default, terminals and file downloads travel through Yard's API. A
runner can also serve them to browsers directly, on an https address of its
own, which is faster when the runner is far from the API.

1. On the machine, choose where the runner listens, then restart it:

   ```sh
   # behind your own reverse proxy or tunnel that serves https
   yard runner direct set --listen 127.0.0.1:7443

   # or with your own certificate
   yard runner direct set --listen 0.0.0.0:443 --cert cert.pem --key key.pem

   yard runner service restart
   ```

2. On the Runners page, open the runner's **Settings** and enter the
   address under **Own address**, for example
   `https://runner-1.example.com`. Yard checks that the address answers as
   this runner, and checks again every hour. Only a pinned runner can have
   an address.

`--cert` and `--key` go together. Without them, something in front of the
runner must serve https.

When the address cannot be reached from a browser, that browser goes
through the API instead. A terminal shows "direct" while it is connected
directly. Uploads, screenshots and the live view always go through the API.

To stop:

```sh
yard runner direct off
yard runner service restart
```

Then remove the address in the runner's Settings.

## Private content (preview) {#private}

Private content keeps your files, documents, terminals and prompts on your
own runner. The runner itself refuses to hand them to Yard's API; browsers
get them from the runner's own address. Yard still sees names, paths,
status, timing and usage.

1. Give the runner [its own address](#own-address) and make sure it is
   pinned.
2. On the machine:

   ```sh
   yard runner private on
   yard runner service restart
   ```

   The Runners page then shows **PRIVATE** next to it.
3. An organization admin turns on **Private content** on the Runners page.
   Yard refuses while something is missing and says what: a private runner
   that is pinned and has a verified address, a bucket of your own (or
   none), and the Yard GitHub App installed on your GitHub account. From then
   on new workspaces can only go on private runners.

This is a preview. The runner's refusal is in place, but the web app does
not yet fetch files, documents, chats and terminals from the runner
directly, so a private workspace's content does not open in the browser
yet. Browsers that cannot reach the runner's address will never see its
content: there is no fallback through Yard.

Yard still serves the web app itself, and the agent provider sees what an
agent reads. See the security notes for the full list.

## Settings

The runner reads a few settings from its environment. Set them before
`yard runner up --service` or `yard runner service install`, which copy
them into the service.

| Variable | Default | What it does |
| --- | --- | --- |
| `RUNNER_DATA_DIR` | `~/.yard`, or `/var/lib/yard` as root on Linux | Where the runner keeps its settings and workspaces. |
| `RUNNER_BOX_IDLE_MINUTES` | `30` | Stop a workspace container nobody has used for this long (0 = never). |
| `RUNNER_AGENT_CONCURRENCY` | `4` | How many agent turns may run at once. **Agents at once** in the runner's settings in the app takes precedence. |
| `RUNNER_PRIVATE` | off | `1` turns on [private content](#private) and wins over what `yard runner private` saved. |
| `RUNNER_TRASH_HOURS` | `24` | How long a deleted project's files are kept on the machine (0 = keep). |
| `RUNNER_ARCHIVE_DAYS` | `30` | How long an archived workspace's local copy is kept (0 = keep). |
| `RUNNER_KEEP_AWAKE` | on | macOS: keep the machine from idle sleep. `0` turns it off. |
| `RUNNER_AUTO_UPDATE` | off | Install newer builds by itself, between jobs. |
