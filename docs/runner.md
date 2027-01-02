# Computers

A computer is the machine that hosts workspaces: their files, containers, git
worktrees, terminals and agents. The API never runs any of that. You can use
an official computer or register your own on a server, a cloud VM or the PC
under your desk.

A computer **dials out** to the API over one WebSocket. It needs no inbound
port, no public IP and no TLS certificate.

## The `yard` CLI

Yard reaches a machine in three steps: **install** `yard` (it asks for
nothing), **connect** the machine with one code confirmed in the browser,
and **choose** there what it may do. The same tool is the terminal client
(`yard workspace …`), the computer's service (`yard runner …`) and a whole instance
(`yard server`); `yard update` updates it. Computers installed as
`yard-runner` keep working: the installer leaves a `yard-runner` link to
`yard`, and the old commands (`yard-runner start`, …) mean the same as
`yard runner start`.

```sh
curl -fsSL https://api.useyard.app/install.sh | sh     # or on Windows: irm https://api.useyard.app/install.ps1 | iex
yard connect                                           # shows a code and a link; confirm it in the browser
yard status                                            # which Yard, who you are, the runner's state
```

`yard connect` prints the server, the code and the link, opens the browser
(not with `--no-browser`) and waits:

```
Server   useyard.app (official · another: yard connect --server yard.example.com)
Code     K7QM-4P2X
Open     https://useyard.app/connect?code=K7QM-4P2X  (opened in your browser)
✓ Confirmed
✓ Terminal   yard commands act as you, Alex Kim <alex@northport.dev> (key in the keychain)
✓ Computer   runs workspaces for you
  1. Data directory ✓ ~/.yard
  …
```

The connect page, where you are signed in, shows the machine (its name,
system, CPUs and memory, and the server it connects to) and asks what it may
do:

- **Use Yard from the terminal**, always: `yard` commands act as you, with a
  personal API key (scopes read, write, runners) named after the machine.
  Account → API keys lists and revokes it.
- **Run workspaces on it**, if you want: **only me** (a personal computer, for
  your own workspaces in any organization) and/or **an organization you
  administer** (that organization's computer), and **allow it in workspaces**
  you can edit, so they send it remote runs.

The CLI key is kept in the macOS Keychain or libsecret where there is one,
else in `~/.config/yard/credentials.json` (0600); `YARD_CREDENTIAL_STORE=file`
forces the file, `YARD_CONFIG_DIR` moves it. One profile per server. When
you chose to run workspaces, `yard connect` goes on with the computer's
guided setup (`yard runner up`, [Install](#install)); on a machine that
runs already it adds the new organizations to the computer there.
`--json` prints one event per line for Yard for desktop
([JSON events](#json-events)). `yard login` and `yard runner connect` are
the same command; `yard login --with-key` reads an existing key from stdin
or `YARD_API_KEY` instead (CI). The code expires after 15 minutes.

**Which server.** `--server <url>` picks a self-hosted Yard; a bare host
is fine (`--server yard.example.com` means `https://yard.example.com`,
`useyard.app` the official one). Without it: `YARD_SERVER`, then the
server this machine last connected to, then the official
`https://api.useyard.app`. Every command reads it the same way: the flag,
`YARD_SERVER`, what was saved, then the official one. A runner also reads
`RUNNER_API_URL` after `YARD_SERVER`, for one more release: runner-compose.yml
before version 5 set it, and those containers install the newest runner each
start.

A token is only needed by scripts that enrol a computer without a browser
(`yard runner up --token …`, from Yard → Computers, in the workspace sidebar); one-time
connect keys for headless machines are on the [roadmap](roadmap.md).

### JSON events

`yard connect --json` writes one JSON object per line on stdout (people's
text goes to stderr):

| Event | Fields |
| --- | --- |
| `connect` | `code`, `verifyUrl`, `expiresAt`: show them, open the link |
| `connected` | `runners` (`name`, `scope`, `orgName` each; empty when the machine only got the terminal), `cliKey` (`"keychain"`, `"file"`, or null when no key was kept), `server` |
| `next` | `text`, `error`: why it stopped |
| `step`, `detail`, `progress` | the computer's setup steps, as `yard runner up --json` |
| `done` | `ok`, `exitCode`, always last |

### Working with workspaces from a terminal

```sh
yard connect                                # once (--server <url> for a self-hosted Yard)
yard whoami
yard org list && yard org use northport
yard workspace list
yard workspace shell asset-library          # a shell in the workspace's box, here
yard workspace pull asset-library notes --to ./notes
yard workspace push asset-library ./brief.md
yard logout                                 # also revokes the key
```

Pushing sends text files and merges with changes made in the workspace
meanwhile; binary files are uploaded on the canvas for now.

## What a runner does

- Creates one **POSIX user per workspace** (in one POSIX group per
  organization). That user's home directory is the workspace, so `~` is the
  workspace and `~/<container>` is a task.
- Starts one **box** (a Docker container) per workspace and one per task
  container. Boxes run as the workspace's uid. Inside a box the workspace is
  `/home/yws-…`; nothing in it shows the machine's own paths.
- Runs git, shells, agent CLIs and anything from a repository **inside a
  box**, never on the host. (The exception is [direct mode](#direct-mode-no-containers),
  which you have to choose and confirm.)
- Mirrors workspace files to the organization's bucket using signed URLs it
  gets from the API. It never holds bucket credentials.

## Requirements

| | Minimum |
| --- | --- |
| OS | macOS, Linux (Ubuntu/Debian recommended) or Windows (experimental) |
| Docker | Docker Desktop (macOS, Windows) or Docker Engine 24+ (Linux), running |
| Access | your own account is enough; root on Linux gives one POSIX user per workspace (`host` mode) |
| CPU and memory | depends on how many agents run at once: see [Sizing](#sizing) |
| Disk | room for your repositories and their worktrees, plus ~4 GB for the box image |
| GPU (optional) | NVIDIA driver + `nvidia-container-toolkit` (Linux) |
| KVM (optional) | `/dev/kvm` (Linux on bare metal, or a VM with nested virtualisation), for an Android emulator in the boxes |

### Sizing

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

The figures live in `packages/shared/src/sizing.ts` (also read by `/pricing`,
the "Register runner" dialog and the runner warnings); this table is written
from it by `bun run scripts/sizing-docs.ts`, and `bun run check:docs` fails
while it differs.

## Install

`yard` is one executable per platform with everything it needs inside,
including the box image's build context. Nothing from this repository has
to be on the machine.

1. **Install.** The script asks for nothing: no token, no account.

   ```sh
   # macOS and Linux
   curl -fsSL https://api.useyard.app/install.sh | sh

   # Windows (PowerShell; Docker Desktop for Docker mode)
   irm https://api.useyard.app/install.ps1 | iex
   ```

   A self-hosted Yard serves the same scripts with its own address baked in
   (`https://yard.example.com/install.sh`). The script downloads the newest
   build from the server, checks its SHA-256, puts `yard` in `~/.yard/bin`
   (`/usr/local/bin` as root; `--dir` picks another) and ends with the next
   command:

   ```
   Downloading yard 0.12.2 for linux-x64…
   Installed ~/.yard/bin/yard
   Add ~/.yard/bin to PATH in ~/.bashrc? (Enter for yes, n for no):
   ! Another yard (0.12.1) at /usr/local/bin/yard comes first on PATH. Remove it: rm /usr/local/bin/yard
   Next: yard connect   (shows a code: confirm it in the browser where you use Yard)
   ```

   The PATH question appears only when the folder is not on `PATH` and
   there is a terminal; Enter adds the line once (never twice), `--yes`
   adds it without asking, and without either the script prints the line
   to add instead. The warning names another `yard` that the shell would
   find first (`yard version --json`), say an older root install. From a
   self-hosted server, or with `--server` / `YARD_SERVER`, the last line
   says `yard connect --server <url>`; `--data-dir` (or `YARD_DATA_DIR`) is
   passed on to it too. Running the script again updates `yard` (on
   Windows it also restarts the runner's scheduled task).

2. **Connect.** `yard connect` (see [The `yard` CLI](#the-yard-cli)) shows a
   code; confirm it in the browser and choose what the machine may do. With
   **run workspaces on it**, it carries on with the guided setup,
   `yard runner up`.

3. **The runner sets itself up.** `yard runner up` prints one header line,
   then numbered steps (data directory, token, mode, Docker, box image,
   service, online), each marked done or failed:

   ```
   Setting up Yard on this computer · yard 0.12.2 (~/.yard/bin/yard) · runner-nps@debian-server-hel-1
     1. Data directory ✓ ~/.yard
   Run as a background service, started at boot? (Enter for yes, n for no):
   Mode  1) Docker, recommended: a container per workspace   2) Direct, no containers  (Enter for 1):
     2. Token          ✓ checked and saved (computer rnr_…)
     3. Mode           ✓ docker: one container per workspace
     4. Docker         ✓ docker 29.8.2
     5. Box image      ✓ yard-box:latest present
     6. Service        ✓ yard-runner installed, enabled at boot, started
     7. Online         … waiting for this computer to connect
     7. Online         ✓ connected to https://api.useyard.app as rnr_…
   Setup complete. This computer shows as online under Yard → Computers.
   ```

   Every question says what Enter does (`--service`, `--mode`, `--yes`
   answer them ahead). The data directory is taken without asking
   (`--data-dir` picks another) unless the default cannot be used. The
   runner's setup token from the connect page is checked with a handshake
   and saved first, before anything that can fail, so a failed install is
   carried on with a plain `yard runner up`.

   Before that, a short pre-flight warns about what would
   fail later: a working directory the account cannot enter (a plain `su
   <user>` from `/root`: the setup moves to the home directory), an account
   that is in the `docker` group in `/etc/group` while this shell started
   before that, and a Linux user service with no systemd user session (see
   [Running as a dedicated account](#running-as-a-dedicated-account)).

   **Docker.** The step says what actually failed, with one headline, the
   commands for whoever runs them, and one `Next:` line:

   | What `docker version` said | What the setup says |
   | --- | --- |
   | no `docker` on PATH | Not installed. As root on Linux it offers to install Docker Engine with `get.docker.com` (`--install-docker` without asking, `--no-install-docker` never); otherwise the commands, "as root" or with `sudo` when sudo works for the account |
   | the program could not be started (spawn `EACCES`) | `could not start docker at <path>`, with its permissions to check and, when the shell sits in a directory the account cannot enter, `cd ~` or `su - <user>` |
   | "Cannot connect to the Docker daemon" | The daemon is not running: as root it offers `systemctl enable --now docker` |
   | socket permission denied | `usermod -aG docker <user>` (the real name), as root or with sudo, then a new login |
   | socket refused, but the account is in the docker group | This shell started before the group was given: `su - <user>`, a new SSH session, or `newgrp docker` |
   | anything else | docker's own words, with no guessed fix |

   Host commands run the program by its absolute path from a directory the
   account can enter, so a shell's working directory never breaks them.

   It then builds the box image, installs the service, starts it and waits
   until the runner reports a connection in `runner.status.json` (or fails,
   or 90 s pass: `--wait`). Only then does it print `Setup complete.`. The
   runner's log lines are shown only when it does not come online (or with
   `--verbose`), without systemd's own unit messages. A failed run names the
   cause (exit 78: token refused or not enrolled) and ends with exactly one
   `Next: <what to do>` line, and exits non-zero.

4. The runner turns **online** in Yard, and `yard status` says so.

By hand: download the archive for the platform from the Computers page (or
from `https://api.useyard.app/v1/runner/releases`), unpack it and run
`./yard connect`.

Everything the setup does is a subcommand, so each step can be repeated
on its own:

```sh
yard connect [--server <url>] [--mode docker|direct] [--service] [--no-browser] [--json]
yard connect --add                 # runners only: more organizations for the runner here
yard connect --no-start            # save what was confirmed; the service or container starts the runner
yard runner up [--mode docker|direct] [--service|--no-service]
               [--install-docker|--no-install-docker] [--wait <s>] [--replace] [--yes]   # the guided setup, carried on
yard runner setup [--rebuild]      # check Docker (offers to install it on Linux), build or pull the box image
yard runner start                  # run in the foreground
yard runner service install        # launchd (macOS) or systemd (Linux), then wait until online; `service uninstall` removes it
yard runner service status [--json]  # installed? running (pid, since)? link up? last log lines
yard runner service start | stop | restart [--no-wait]
yard runner service logs [-f] [-n <lines>]
yard runner list [--json]          # every runner service on this machine: data directory, service, state
yard runner config show [--json]   # token (masked), API, mode, data directory, service, and where each comes from
yard runner config set token|mode|api|data-dir|home-root|debug|gpu|display <value> [--no-restart]
yard runner doctor                 # what this machine offers: docker, GPU, posix mode, box image
yard runner status                 # where it is enrolled, what runs, and whether a newer build exists (JSON)
yard status [--json]               # the server, who you are, and the runner's state, in three lines
yard update [--check]       # install the newest build and restart every runner service (no enrolment needed)
```

Scripts that enrol with a token from Yard → Runners → Register runner still
can: `yard runner up --token <token> [--server <url>]`,
`yard runner enroll --token <token>`, and the install scripts' `--token`
(`YARD_TOKEN` in PowerShell), which hand over to `yard runner up`.
Every runner command takes `--data-dir <path>` (the same as
`RUNNER_DATA_DIR`) to pick the runner. It must be absolute after resolving,
and either new, empty, or a Yard data directory already (`config.json` or
`state/owner.json`); a folder with other files in it is refused. The older
`yard-runner <command>` (without `runner`) still works.

`yard runner config set token` and `set api` check the token with a
handshake before saving it, so a refused one leaves the old token and the
running service alone; `set mode` runs the Docker and box image steps (or
the direct-mode confirmation) first and is refused while workspaces run;
`set data-dir` points the service at another Yard data directory without
moving anything. Each then installs the service again (its unit carries
the mode) and follows it until online. A value the environment sets
(`RUNNER_TOKEN`, `RUNNER_MODE`, `YARD_SERVER`) wins; `set` refuses and
says to change it there.

### The background service

`yard runner up --service` (what the installer runs) and `yard runner
service install` install the runner as a service: a launchd job on macOS
(a user LaunchAgent in `~/Library/LaunchAgents`, or a LaunchDaemon in
`/Library/LaunchDaemons` as root) or a systemd unit on Linux (a user unit in
`~/.config/systemd/user`, or a system unit as root). It starts now and at
every login (LaunchAgent, user unit with lingering on) or boot.

`yard runner service status` puts together what the service manager says
(`launchctl print`, `systemctl show`: loaded, running, pid, since when,
restarts, last exit code), what the running runner says about itself (it
writes `<dataDir>/runner.status.json`: whether its link to the API is up,
as which runner, since when) and the last log lines. It exits 0 when the
service runs and 3 when it does not, like `systemctl status`; `--json`
prints the same as JSON.

`start`, `stop` and `restart` do what they say and wait until it happened.
On macOS `stop` unloads the job (`launchctl bootout`), because launchd
would otherwise start a kept-alive job again; the plist stays, so the next
login or boot (or `service start`) brings it back. On Linux `stop` is
`systemctl stop`: the unit stays enabled and starts at the next boot.
`uninstall` removes the service for good.

Logs: `yard runner service logs -f`. That is `tail -f
<dataDir>/logs/runner.log` on macOS and `journalctl [--user] -u yard-runner
-f` on Linux.

**One service per data directory.** The service of the default data
directory keeps the names every install had (`yard-runner`,
`app.useyard.runner`), so existing installs need no migration. Any other
data directory gets `yard-runner-<slug>` / `app.useyard.runner.<slug>`, the
slug made from its folder name (`/var/lib/yard/runner-2` →
`yard-runner-runner-2`), with a short hash of the path added when two
directories share a folder name. The unit carries `RUNNER_DATA_DIR` and
`YARD_SERVICE_NAME`; `yard runner list` finds the machine's runners from the
unit and plist files, and every `service` command addresses the one of its
`--data-dir`. `service install` and `start` refuse on a runner that is not
enrolled (its service would only exit with 78), and `install`, `start` and
`restart` follow the service until it is online (`--no-wait` returns at
once).

The service is restarted after a crash and after an update (exit 75), but
not when restarting cannot help: when the API refused the token or the
runner is not enrolled it exits 78 (systemd has `RestartPreventExitStatus=78`)
or, under launchd, 0 (the job's `KeepAlive` is `SuccessfulExit = false`).
Its log says why; fix it with `yard runner config set token <token>` (or `yard runner up --server … --token …`).
A service installed by an earlier build restarts on every exit until it is
installed again (`yard runner service install`).

**macOS notes.** Docker Desktop shares `/Users` with containers by default,
which is where the runner keeps workspaces (`~/.yard/home`). While it runs,
the runner holds a "no idle sleep" assertion (`caffeinate -i`), because a
Mac that dozes off takes its workspaces offline; closing the lid still
sleeps it, and the runner reconnects on wake. `RUNNER_KEEP_AWAKE=0` turns
the assertion off. If you download
the archive with a browser instead of the script, macOS quarantines it:
`xattr -d com.apple.quarantine yard-runner` before running it.

**Windows notes.** In Docker mode boxes are Linux containers under Docker
Desktop (WSL 2). To run Windows programs (a game, a desktop app) and take
screenshots of them, use [direct mode on Windows](#direct-mode-on-windows)
instead: no Docker, agents run on the PC itself.

**Linux servers.** As root, `yard runner up` creates one POSIX user per
workspace (`host` mode) and installs a system-wide systemd unit. As an
ordinary user it behaves like the desktop install. The container install
below works too.

### Running as a dedicated account

A runner can run as an account of its own instead of root (one per
organization, say). Its workspaces then run under that account's user
unit, in Docker containers. As root, once:

```sh
useradd -m runner-nps                 # the account
usermod -aG docker runner-nps         # it may use Docker
loginctl enable-linger runner-nps     # its user manager runs from boot, with no login
```

Then log in as that account properly, over SSH, with `machinectl shell
runner-nps@` (package `systemd-container`), or with `su - runner-nps` (with
the dash), and run the installer there:

```sh
id                                    # must list docker
docker version                        # must show a Server version
curl -fsSL https://api.example.com/install.sh | sh -s -- --token <token>
```

A plain `su runner-nps` (no dash) keeps root's working directory, which the
account cannot enter, and the old `PATH`. A shell from `su` (with or without
the dash) starts no systemd user session: no `XDG_RUNTIME_DIR` and no user
bus. The Service step handles that by itself where it can. It turns linger
on first (skipped when it is on already, and without a polkit prompt), and
when `XDG_RUNTIME_DIR` is unset but `/run/user/<uid>/bus` exists it points
`systemctl --user` there. When there is still no user manager (linger is
off and the account may not turn it on), the setup says so before asking
for the token, and the step fails with what root runs:

```
  6. Service        ✗ no systemd user session for runner-nps (this shell came from su)
       As root:  loginctl enable-linger runner-nps
       Then:     yard runner up   (or log in over SSH / machinectl shell runner-nps@)
Next: run "loginctl enable-linger runner-nps" as root, then "yard runner up"
```

`--verbose` adds what systemd said.

### Install with Docker Compose (Coolify, Portainer, a server)

The runner itself can be a container. Every Yard serves the compose file
with its own address filled in, at `<server>/runner-compose.yml`
(`https://api.useyard.app/runner-compose.yml`; generated by `runnerCompose()`
in `apps/api/src/lib/install-scripts.ts`, its only source). Connect it once,
then start it:

```sh
curl -fsSLO https://api.useyard.app/runner-compose.yml
docker compose -f runner-compose.yml run --rm yard-runner connect   # prints the code and the link; confirm it in the browser
docker compose -f runner-compose.yml up -d
```

`connect` asks for the runner only (no terminal key: nothing in the
container would use one), saves its token in `/var/lib/yard` and exits; `up`
starts the runner with it. On a host without a terminal (Coolify,
Portainer) just deploy the file: a first start with nothing saved runs
`connect` itself and prints the code in the deployment's log. Other runner
commands run the same way (`docker compose -f runner-compose.yml run --rm
runner status`, `… run --rm yard-runner add-org <org-id> <token>`). The settings
are optional: `YARD_SERVER` (default: the server the file came from;
`RUNNER_API_URL`, its older name, still works),
`RUNNER_DATA_DIR` (unset for the first runner on a server), and
`RUNNER_TOKEN`, for deployments made with a token from **Runners → Register
runner**. The service keeps its name, `yard-runner`, so a deployment from an
older file is simply redeployed with the new one; Coolify and Portainer can
keep pointing at [deploy/runner-compose.yml](../deploy/runner-compose.yml) in
this repository, the same file.

```yaml
services:
  yard-runner:
    image: buildpack-deps:bookworm-curl
    restart: unless-stopped
    environment:
      YARD_SERVER: ${YARD_SERVER:-${RUNNER_API_URL:-https://api.useyard.app}}
      RUNNER_TOKEN: ${RUNNER_TOKEN:-}
      RUNNER_DATA_DIR: ${RUNNER_DATA_DIR:-/var/lib/yard}
      RUNNER_MODE: docker
      RUNNER_POSIX_MODE: numeric
      RUNNER_AUTO_UPDATE: "1"
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - /var/lib/yard:/var/lib/yard
    entrypoint:
      - /bin/sh
      - -c
      - |
        # …fetches the Docker CLI and the newest yard from your server, then
        # connect, up (connects first when nothing is saved), or yard runner <words>
      - runner
    command: ["up"]
```

What to know about it:

- **Workspaces still get a container each.** The runner starts them as
  siblings through the host's Docker socket, so the socket is mounted into
  the runner (never into a workspace container). It is for a Linux host with
  Docker Engine.
- **`/var/lib/yard` must be the same path inside and outside.** When the
  runner asks Docker to mount a workspace home into a box, the host's daemon
  resolves that path.
- **No image to publish.** The container is plain Debian; at start it
  downloads the Docker CLI and the newest `yard-runner` from your API. That
  also makes restarting the container the way to update it, and
  `RUNNER_AUTO_UPDATE=1` lets it do so by itself between jobs.
- **`RUNNER_POSIX_MODE=numeric`.** Each workspace gets its own uid and gid,
  applied with `chown`, without adding accounts to the host. Isolation
  between workspaces is the same as `host` mode; `ls -l` on the host shows
  numbers instead of names.
- **`RUNNER_DATA_DIR` is optional, and stays inside `/var/lib/yard`.** Unset,
  it is `/var/lib/yard`. Set, it must be `/var/lib/yard` or a folder inside
  it (`/var/lib/yard/runner-2`): the volume is fixed, because Coolify refuses
  a variable in a volume's target, so a folder outside it (`/var/lib/yard-2`)
  exists only inside the runner's container and every box fails to start.
  See [When the data directory is wrong](#when-the-data-directory-is-wrong)
  and [Several runners on one server](#several-runners-on-one-server).
- No token is ever written to the compose file. A connected runner keeps its
  token in `/var/lib/yard/config.json`. With `RUNNER_TOKEN` set, after a
  token rotation the runner keeps the new token there and uses it even
  though `RUNNER_TOKEN` still holds the old one.

Building the runner image from a checkout instead (the `runner` profile of
`compose.yml` and `apps/runner/Dockerfile` in this repository) still works the
same way.

#### When the data directory is wrong

`checkDataDirShared()` in `apps/runner/src/data-dir-mount.ts` runs at start
in a container. It finds its own container (the id in the `hostname` file
Docker mounts, else `HOSTNAME`), runs `docker inspect -f '{{json .Mounts}}'`
on it, and takes the mount holding the data directory: fine only when its
host `Source` equals its `Destination`. When inspect is not possible it falls
back to `/proc/self/mountinfo`, which can only tell "on a mount or not". The
message names the value, the folder the container does share at the same
path and the fix:

```
RUNNER_DATA_DIR is /var/lib/yard-130p, but this container only shares /var/lib/yard with the host,
so Docker cannot see this runner's files and no workspace can start. Remove RUNNER_DATA_DIR to use
/var/lib/yard, or set it to a folder inside it such as /var/lib/yard/runner-2.
```

The runner still comes online. It logs `data_dir_not_shared`, reports the
message as `capabilities.dataDirProblem` (the Computers page shows it in red on
the runner's row, in its settings and in the Register dialog's wait step),
and `DockerDriver.ensure` refuses every box with it (`box_mounts_unseen`)
before running `docker run`. A `docker run` that still fails this way
(`hostPathMismatch`) gets `dataDirNotOnHost()`, which names the data
directory too.

To move a runner whose data directory is wrong: stop it, move the folder on
the host into `/var/lib/yard/<name>` if it holds anything (a folder that was
only inside the container is gone with it), set `RUNNER_DATA_DIR` to that
folder or remove it, and redeploy.

#### Several runners on one server

Each further compose runner on the same server needs:

- **its own connection**: `docker compose -p yard-runner-2 -f
  runner-compose.yml run --rm yard-runner connect` with its `RUNNER_DATA_DIR`
  (one runner per organization, or another runner for the same one);
- **its own deployment**: a separate Coolify / Portainer resource, or with
  plain compose its own project name (`docker compose -p yard-runner-2 -f
  runner-compose.yml up -d`); otherwise `docker compose up` in the same
  folder replaces the first runner's container;
- **its own `RUNNER_DATA_DIR` inside `/var/lib/yard`**: `/var/lib/yard/runner-2`,
  `/var/lib/yard/runner-3`; never a sibling such as `/var/lib/yard-2`;
- **the compose file unchanged otherwise**: the volume stays
  `/var/lib/yard:/var/lib/yard` for every runner, as do the Docker socket and
  `/etc/machine-id` mounts. The runner's identity comes from its own key in
  its data directory, so sharing the machine id is fine.

The first runner never looks into folders of its data directory it did not
make. Both runners share the host's Docker daemon, which is fine: every
workspace container is named and labelled by its workspace id, and each
runner only touches its own. A runner that finds its data directory held by
a different runner (another token) does not take turns with it: it logs
`data_dir_taken` with the fix and waits. Each runner hands out uids and gids
from the same range (62000 and up), so files of two organizations'
workspaces can show the same number on the host. They stay separate, because
each box mounts only its own workspace's home.

Installed natively (the install script), the same works without compose:
run the script with the second token and choose "Add a second runner"
(advanced; the first choice adds the token's org to the existing runner), or
pass `--data-dir`. Each runner gets its own service (see above).

### Direct mode (no containers)

`yard runner up --mode direct` (or answering `2` at the question) runs
workspaces as ordinary processes on the machine. It is there for machines
that cannot run Docker, and it is discouraged: the runner prints what it
gives up and asks you to type `direct` before it continues (`--yes` skips
the question in scripts).

- **Not containerized.** Agents, terminals and everything a repository runs
  can reach the machine's network and devices and use whatever is installed
  on it. In Yard the runner is listed as `direct · not containerized`.
- **As root on Linux** (with `setpriv` from util-linux) each workspace still
  gets its own POSIX user and every command runs as that user, so one
  workspace cannot read another's files or the runner's data. **Anywhere
  else (macOS, an ordinary account) everything runs as you**, with your
  files in reach.
- Agent CLIs (`claude`, `codex`, `cursor-agent`), `git`, `python3` and
  `bash` must be installed on the machine. A CLI may find accounts already
  signed in there (the macOS keychain, for example) — one more reason to
  prefer Docker, where every sign-in starts from an empty directory.

The choice is saved in `config.json`; `yard runner up --mode docker`
switches back.

In direct mode the setup writes launchers for `yard`, `yard-canvas`,
`yard-shot`, `yard-acp` and `yard-display` into `<dataDir>/tools/bin`, which
the process driver puts first on every command's `PATH` (as `/opt/yard/bin`
is in a box). A compiled runner is Bun itself: the launchers, and the
runner's own `bun <tool>.ts` calls when Bun is not installed, run the
runner's executable with `BUN_BE_BUN=1`.

### Direct mode on Windows

`yard runner up --mode direct` on Windows 10 or 11 (no Docker, no WSL) runs
workspaces as Windows programs as the person's own account. The code is in
`apps/runner/src/windows/`.

- **Prerequisites.** Git for Windows (its `bash`, `sh` and `usr\bin` Unix
  tools run the runner's scripts), a real Python 3 and an agent CLI.
  `findWindowsTools` looks for Git under `%ProgramFiles%\Git`,
  `%LOCALAPPDATA%\Programs\Git` and above `where git`, and for Python with
  `py -3`, `python`, `python3`, skipping the Microsoft Store stub under
  `WindowsApps`. What it finds is saved in `config.json` as `windowsTools`.
  What is missing is printed as an **ACTION NEEDED** block with a download
  page and a `winget` command. It installs `pywinpty` into `<dataDir>\pylib`
  for terminals.
- **Warning.** The Windows text says agents run as the person's account
  with their files, network, devices, screen and keyboard in reach, reuse
  sign-ins, and have no per-workspace limits; the person types `direct`.
- **Workspace folder.** `--home-root <folder>` (or the question on the first
  direct `up`, default `%USERPROFILE%\yard`) is saved as `homeRoot` in
  `config.json`; `RUNNER_HOME_ROOT` wins over it and is carried into the
  service. `yard runner config set home-root <folder>` changes it for new
  workspaces (existing ones are not moved).
- **Logon task, not a service.** `yard runner up` registers `\Yard\<unit>`
  in Task Scheduler: at logon of this user, `InteractiveToken`, no admin
  rights, no time limit. It runs `%LOCALAPPDATA%\Yard\tasks\<unit>.cmd`,
  which sets the runner's environment, appends its output to
  `<dataDir>\logs\runner.log` and starts it again after a crash (not after
  exit 0 or 78). On Windows 10 1809 and later the task starts it under
  `conhost --headless`, so there is no console window. A Windows service
  would run in session 0, which has no desktop. `yard runner service
  status|start|stop|logs` use `schtasks` and PowerShell's `Get-Content`;
  `stop` also ends the launcher's process tree by its command line, since
  `schtasks /End` ends only the task's own process.
- **Commands** (`windows/exec.ts`). Every box command gets a Windows
  environment: `SystemRoot`, `PATHEXT` and the other variables programs need,
  `USERPROFILE`/`HOME`/`APPDATA`/`LOCALAPPDATA`/`TEMP` inside the workspace
  home (each workspace keeps its own agent sign-in), and `PATH` with the
  launchers, Git Bash, its Unix tools and Python first. `sh`, `bash` and
  `python3` are the programs setup found; an npm `.cmd` shim runs as
  `node <script>`, any other batch file through `cmd.exe /d /s /c` with every
  argument escaped. Arguments to Git Bash and its tools that are drive paths
  become `/c/…`. There is no umask wrapper and no `setpriv`. Stopping a
  command runs `taskkill /T /F`, so what it started (a game) ends with it.
- **Files and links.** `safe.ts` reaches directories by path on Windows (no
  directory file descriptors, no `O_NOFOLLOW`); the jail still resolves every
  component. The member `~/workspace` link and an agent's session links are
  directory junctions, which need neither admin rights nor Developer Mode.
- **Git.** `GIT_ASKPASS` is `tools\bin\askpass.cmd`, which runs
  `askpass.sh` with Git's `sh`; `yard-git-auth.py` waits for git instead of
  `exec`ing it; the runner's git calls set `core.longpaths=true`; worktree
  paths git prints as `C:/…` are matched case-insensitively. Reference
  clones are not made read-only.
- **Screens.** `yard-shot screen` captures the desktop (`--monitor <n>` one
  monitor, `--window "<title>"` one window, with `PrintWindow` and the screen
  under it as a fallback for GPU windows) through PowerShell
  (`yard-shot-windows.ps1`). Without a desktop session it says to start the
  runner at logon. `yard-shot url|file|dir` start Chrome or Edge with a
  debugging port and connect over CDP (`YARD_SHOT_CDP=1` takes that path on
  any machine). `yard-display` only prints a note. The runner reports
  `display` when its process is in a signed-in session (not session 0, read
  with `tasklist`; `SESSIONNAME`, which the logon task does not pass on, only
  when that fails), and the agent prompt has a Windows
  block (Git Bash, windows on the real screen, `yard-shot --window`, Godot).
- **Terminals.** `yard-pty.py` hands over to `yard-conpty.py`, which runs
  the shell (Git's `bash -l`) on a ConPTY through `pywinpty`; sizes arrive
  in a plain file instead of a FIFO. Without `pywinpty` the terminal says how
  to install it.
- **Processes and ports** (`windows/procs.ts`). Windows cannot read another
  process's environment, so `YARD_TURN`/`YARD_BOX` tags are kept by the
  runner: every process the driver starts is registered with its box and
  turn, and one PowerShell listing (`Win32_Process`, `Get-NetTCPConnection
  -State Listen`, cached 1.5 s) attributes every descendant by parent pid.
  A process keeps its tags while it lives (by pid and start time), so work
  that outlives its shell stays the turn's; a reused pid does not inherit
  them. Background work, its Stop (`taskkill /PID`, then `/T /F`) and a
  workspace's ports use it. Limit: a process orphaned before any listing saw
  it cannot be tied to a workspace.
- **Not available:** hosted apps (Docker), per-workspace limits and usage,
  and isolation between workspaces.

### Updating

A runner checks the API it is enrolled with for a newer build when it starts
and every few hours. When there is one it logs `update_available`,
`yard runner status` says so, and the Computers page shows it next to the
runner. Then:

```sh
yard update          # download, verify the SHA-256, swap the executable, restart the service
yard update --check  # only say whether there is one
```

Builds come from the API the machine is enrolled with, or from the hosted
Yard when it is not enrolled at all, so the tool can be updated before (or
without) registering a runner.

Nothing has to be downloaded or unpacked by hand. With
`RUNNER_AUTO_UPDATE=1` the runner installs a newer build by itself, only
while no terminal or agent turn is running, and exits so its service manager
(launchd, systemd, Docker's restart policy) starts the new one. A runner
started from a checkout is updated with `git pull` instead.

An online runner can also be updated from the app: **Update** next to it on
the Computers page (org admins) or under Admin → Computers. It installs the build
the same way and restarts; a runner started from a terminal starts the new
executable in that terminal. Runners from before this button need one
`yard update` on the machine first.

A runner that goes quiet while its terminal shows nothing is worth a look at
its version: 0.2.0 and earlier could freeze on macOS when a terminal in the
app was resized (the runner waited on a named pipe that Docker Desktop never
connects), which took the link down with it until the process was
interrupted. 0.3.0 does not open that pipe itself.

Runners installed before `update` existed (0.1.0) are updated once by
running the install script again; it replaces the executable and keeps the
enrolment.

### Building the executables

`bun run release build runner [--sign]` (or `bun run build:runner`) compiles
`apps/runner` with `bun build --compile` for Linux (x64, arm64), macOS (Intel,
Apple silicon) and Windows (x64) and writes
`dist/runner/<version>/yard-<os>-<arch>.{tar.gz,zip}`, a `.sha256` for each
and a `manifest.json` (signed with `YARD_RELEASE_SIGNING_KEY` when `--sign`).
The API serves that directory (`RUNNER_DIST_DIR`), or the release store
`RELEASE_STORE` names (`dir:<path>`, `s3://<bucket>/<prefix>` or
`github:<owner>/<repo>`, filled by `bun run release publish`), at
`/v1/runner/releases` and generates `/install.sh` and `/install.ps1` for its
own URL. `apps/api/Dockerfile` copies `dist/runner` into the image, so a
deployed API offers runners of its own version; `.github/workflows/release.yml`
publishes the same files to a GitHub release on a `v*` tag.

### Versions

The version in the root `VERSION` file (one for the runner and the desktop app;
`bun run release version set <v>` writes it into `apps/runner/src/version.ts`
and `tauri.conf.json`) is how a runner learns there is
something new: builds are filed by version, and a runner is offered an
update only when the API has a higher one. A build that keeps the old number
looks like the build runners already have, so nobody gets it. **Every change
that touches what runs on a runner bumps the version in the same change.**
That means `apps/runner`, `docker/box`, and the link protocol and contract in
`packages/shared/src/protocol`. API-only and web-only changes do not bump
it. How much to bump depends on how deep the change goes:

| Change | Bump | Example | Older runners |
| --- | --- | --- | --- |
| **Patch**: a small fix inside the runner or box, nothing the API depends on | `0.8.0 → 0.8.1` | a parser fix, a log line, a safer default | Keep working. They pick it up with their next update, at the latest when the next minor version comes. |
| **Minor**: something the API now needs from the runner | `0.8.1 → 0.9.0` | a new link method or stream, a changed parameter or result, a new box tool the prompts tell agents to use | Must update for the feature to work. The API refuses or skips what an older runner cannot do and says so (e.g. `runner_update_required`, `worktree_scan_unsupported`), never pretending it happened. |
| **Major**: a stable release, decided and published by hand | `0.x → 1.0.0` | a release people are told to move to: changelog, `v*` tag, GitHub release | Supported until the release notes say otherwise. Never bumped by an agent or a routine change. |

When unsure between patch and minor, ask: would an API deployed with this
change still do everything right with the previous runner? Yes is a patch;
no is a minor. A minor change still keeps an older runner from breaking
outright: it degrades with a clear message until the runner is updated.
Pushing a `vX.Y.Z` tag for a minor or patch is optional; a major version
always gets one.

**The oldest supported runner is 0.60.0** (`MIN_RUNNER_VERSION` in
`apps/api/src/ws/runner-link.ts`). An older runner, or one whose version does
not parse, is refused at its hello: the API closes the link with
`versionMismatch` (4010) and a `runner_outdated: …` reason that says to run
`yard update`. Every runner treats 4010 as fatal, so it prints the reason and
exits 78 instead of reconnecting. Code in the API, the web app and
`packages/shared` may assume 0.60.0 without checking; when a later change
raises the floor, move `MIN_RUNNER_VERSION` and delete the checks below it.
Above it, the API checks a runner's version before it asks for something
newer (e.g. `REMOTE_SESSION_RUNNER_VERSION`, `MODS_STEP3_RUNNER_VERSION`).
A waiting update lives in the runner's
memory only: it reports `runner.updatePending` when that changes and again
on every connection, and the API clears the flag when the runner drops.

The compose file a container runner is deployed from (`GET
/runner-compose.yml`, `deploy/runner-compose.yml`) has a version of its own,
`RUNNER_COMPOSE_VERSION` in `apps/api/src/lib/install-scripts.ts`. A runner
update does not change that file, so a change to it reaches a runner only
when a person redeploys it. **Bump the version by hand in a change to the
file that a running deployment should pick up** (a new mount, variable or
setting), in both copies. The runner reports the version it was deployed from
(`capabilities.composeFile`; files from before it existed count as 1),
`/v1/runner/releases` serves the current one as `composeVersion`, and the
Computers page asks the person to redeploy a runner whose file is older.

## Personal runners

A **personal runner** is a runner that belongs to one person, for the PC under
their desk. Anyone signed in makes one: `yard connect` on the machine and
**run workspaces on it → only me** on the connect page (or Runners →
Register runner → Personal, or `POST /v1/me/runners`). It belongs to the
account, not to an organization: it shows
up on the Computers page of every organization the person is in, and nowhere
for anyone else.

- **Only the owner uses it.** Only they can put a workspace on it (creating,
  moving or restoring one) or sign an agent in on it. Anyone else gets "not
  found".
- **Others read by default.** People who open a workspace hosted on it can
  view it, and that includes organization owners and admins. The owner can
  turn on **Let others edit** in the runner's settings; then they can edit
  (never manage or share) it. This is the one rule in
  `effectiveWorkspaceRole`, so terminals, chats, the canvas and the API all
  follow it, and a change reaches open workspaces at once.
- **While it is online.** Like any runner, workspaces on it are read-only
  from the bucket when it is offline.
- **When the owner leaves an organization,** that organization's workspaces
  on their runner are archived (a final copy goes to the bucket). An admin
  can then restore them onto another runner.

## POSIX modes

| Mode | What happens | Use it for |
| --- | --- | --- |
| `host` | `groupadd` / `useradd` create real accounts; `sudo -iu yws-…` works on the host | Linux as root (the default there) |
| `numeric` | uids/gids are allocated and applied with `chown`; no account entries | the container install |
| `off` | everything belongs to the account running the runner; boxes run as that uid | your own machine: macOS, Windows, Linux without root (the default there), and tests |

Workspaces in `off` mode are not separated from each other by uid, which is
fine on a machine with one person on it and the reason the default picks it
only there.

Ids start at gid 61000 and uid 62000, are recorded in
`<dataDir>/state/posix.json`, and are never reused.

Inside a box the workspace account always exists (the runner mounts a small
read-only `passwd` and `group`), so `whoami` prints `yws-…` and `~` is
`/home/yws-…`, with the workspace itself at `~/workspace`: tools that
write to `$HOME` (`.bun`, `.npm`, `.config`, shell history) do so next to it,
not into the workspace. On the host that home is `.yard/userhome` inside the
workspace directory; it is not part of the canvas history or the storage
backup. (The home
is also mounted at its host path, which the runner uses for its own
commands and which keeps git's absolute worktree pointers valid.) The
container's hostname is the workspace's slug, and a terminal opened from the
app shows `alex@asset-library:~$` — who opened it and where — rather than
the POSIX account and the container id.

## Where things live

```
<dataDir>/config.json           enrolment (API URL and token) and the chosen mode, mode 0600
<dataDir>/device.key            the runner's Ed25519 device key (signing), mode 0600
<dataDir>/vault.key             the runner's X25519 encryption key, which org vault keys are wrapped for, mode 0600
<dataDir>/box/                  the box image's build context, written by `setup`
<dataDir>/box-tools/            the runner's own box tools, written when a box from an older image needs them
<dataDir>/tools/                direct mode only: the helper scripts boxes get from their image
<dataDir>/logs/runner.log       output when installed as a service on macOS
<dataDir>/runner.pid            the running runner's pid, start time and host or container: one runner per data directory
<dataDir>/runner.status.json    what the running runner says about itself (pid, service or terminal, link up), no secrets
<dataDir>/home/yws-<id>/        a workspace (see docs/architecture.md)
<dataDir>/run/<boxId>/          per-box runtime directory, mounted at /run/yard
<dataDir>/state/                uid/gid allocations, sync manifests
<dataDir>/state/owner.json      which runner this data directory belongs to (see below)
<dataDir>/archive/, trash/      archived workspaces, deleted containers
```

`RUNNER_DATA_DIR` defaults to `/var/lib/yard` as root on Linux and to
`~/.yard` everywhere else.

### A project home's layout (v1 and v2)

A project home (`<dataDir>/home/yws-<id>/`) is laid out one of two ways. v1 is the one above: the canvas as block
files, one `<slug>/` directory per item's box with its worktrees. v2 keeps the runtime state under
`.yard/runtime/`, docs as `.ydoc` bundles, the canvas as a `.ycanvas` bundle, each item's box as an item bundle
with its worktrees under `.yard/worktrees/`, and writes `.yard/layout.json` (`{"v":2}`) last. The apps of the new
shell that keep objects as bundles (Photos albums, hosted Apps) live in folders of their own under `.yard/` on either layout (before 0.78 a v1 home answered `409 layout_v1`).

`RUNNER_LAYOUT_V2_NEW_HOMES=1` makes new homes on v2; a home that has files already keeps its layout until
`layout.migrate` moves it (backed up, journalled and resumable; `rollbackProjectLayout` puts it back). The flag stays
off until the migration has run on every home of the org. The test stack (`apps/web/scripts/stack.ts`) sets it, so
the browser journeys run on v2.

### One data directory, one runner

The first runner that connects from a data directory claims it in
`state/owner.json`. Another runner (a different runner id) that starts
from it logs `data_dir_owned_by_other_runner` and exits with code 78
before it serves a single request, so it can never list, archive or
overwrite workspaces that are not its own. Boxes carry the data
directory's instance id as the `yard.runner` label; a runner never stops,
removes or reuses a box labelled with another one.

Two runners must never share `RUNNER_DATA_DIR` or `RUNNER_HOME_ROOT`.
Give a second runner on one machine its own directory
(`--data-dir /var/lib/yard/runner-2`, or `RUNNER_DATA_DIR`). `yard runner
up` does that for you: with a token that is not the one saved in the data
directory (a saved token or a claimed `owner.json` there), it first checks
the token without the device key (so another runner's token is never pinned
to this directory's key) and, when it is another runner's, asks whether to
add the token's org to the runner there (`add-org`, the default), to add a
second runner in the first free `runner-N` under the default directory, or to
replace the one there. Without a terminal, or when the token has no org, it
changes nothing and prints the commands; `--replace` chooses replacing up
front.
When a runner really takes over a directory for good (the old one was
deleted), stop it and run `yard runner adopt-data-dir --yes`; the next
runner to connect claims it. The setup refuses a token whose runner is not
the directory's owner rather than ending in a refused handshake.

### Recovering a workspace

A workspace whose runner no longer has it shows "This workspace's files
are not on runner …" and the API logs `workspace_missing_on_runner`. The
runner itself logs `data_dir_looks_reset` at start when `state/posix.json`
lists no workspaces but workspace homes are on the machine. Nothing is
provisioned again by itself. Look before anything else:

```sh
ls -la <dataDir>/home <dataDir>/archive          # yws-<id>/ and yws-<id>-<ms>/
cat <dataDir>/state/posix.json                    # which workspace ids this runner maps
```

- **The data directory changed** (a new `RUNNER_DATA_DIR`): point the
  runner back at the old one, or stop it and move the old directory's
  `state/`, `home/` and `archive/` into the new one. The workspaces turn
  ready again on the next connection.
- **A copy was archived** (`<dataDir>/archive/yws-<id>-<ms>`): Unarchive
  (or the recovery a missing home triggers) takes the newest archived copy
  of that workspace back.

- **The account is mapped but its home is gone** (`workspace_home_missing`
  at start; when the home root changed it names the old and new folder as
  `oldHomeRoot` / `homeRoot`): a ready workspace, or one still being set
  up, is brought back from the archive, else from storage, else started
  empty. A workspace that stays in setup for 10 minutes on an online runner
  is failed with the reason (`workspace_setup_timed_out`).
- **Its files are broken or gone for good**: after two minutes in setup, or
  once setup failed, the workspace's owner gets **Reset workspace files**
  on its page (`POST /v1/workspaces/{ws}/reset-files`). The runner moves
  what is left of the home to `<dataDir>/trash/yws-<id>-reset-<ms>` and
  provisions an empty one (`workspace.resetFiles`, logged as
  `workspace_files_reset`); repositories are cloned again and projects set
  up again. The database keeps repositories, projects, canvas and settings.

Nothing in the archive or trash is deleted by hand-off or by a failed move:
`workspace.remove` moves the home into the archive too. The hourly sweep
deletes archive entries after `archiveDays` (30) and trash after
`trashHours` (24), logging `archive_swept` for each, so recover a copy
before then. The API only lets go of a runner's stale copy of a workspace
placed elsewhere once the runner it is placed on reports a healthy copy;
otherwise it logs `workspace_release_deferred` and keeps it.

## Limits, usage and processes

A workspace can be given ceilings in its settings (Resources): CPU cores
and memory. They apply to **each** of its containers — the workspace's own
and every project's — as `docker run --cpus` and `--memory` (swap is capped
at the same value, so a container over its memory limit is slowed down or
loses its largest process; the machine does not start swapping for it).
A container keeps what it was started with: new limits take effect the next
time it starts, which the runner arranges by stopping the workspace's idle
containers when the setting changes.

A project can override each limit for its own container (`PATCH
/v1/containers/:id` with `limits`, owners only); `workspace.provision` carries
every project's overrides as `projects`, and only the boxes whose effective
limits changed are stopped. `/dev/shm` is `--shm-size`: the workspace's or
project's value, else 1 GB capped at half the memory limit.

A box is told its limits: `YARD_CPUS`, `YARD_MEMORY_MB`, `YARD_SHM_MB`, and
`OMP_NUM_THREADS` (which GNU `nproc` honours) and `UV_THREADPOOL_SIZE` from
the CPU limit. The image's `free` (`docker/box/free`, ahead of `/usr/bin` on
PATH) reports the cgroup's `memory.max` and `memory.current`. When the host
runs LXCFS (`/var/lib/lxcfs/proc` exists), its `cpuinfo`, `meminfo`, `stat`
and `loadavg` are bind-mounted read-only over `/proc` in each box; the runner
does not install LXCFS.

- **Storage is reported, not capped.** A workspace home is a directory on
  the host, mounted into its containers; Docker has no per-directory quota.
  Put the data directory on a filesystem with project quotas (XFS, ext4) if
  a hard cap is needed.
- **GPU is all or nothing** per workspace (Use GPU).
- **Direct mode has no limits and no usage numbers**: without a container
  there is no boundary to measure or enforce at. Disk usage is still shown.

The same settings page shows what the containers use (`docker stats`), the
size of each part of the home, and the processes inside a container, with a
button to end one. The runner sends `TERM`, then `KILL` two seconds later.

When the machine itself runs out of memory, the kernel picks a process to
end. Boxes are created with `--oom-score-adj 500` and the runner runs with
`-500` (`oom_score_adj` in both compose files, `OOMScoreAdjust` in the
system unit), so a build or a test in a box goes first, never the runner,
whose end cuts off every turn on it. A box made before 0.37.2 gets the
score the next time it is made.

## Reference clones are read-only

A repository mounted in a workspace is cloned to `~/repos/<name>` for
reading: the explorer, highlights and agents' research. Its files are made
read-only on disk (everything except `.git`, which project worktrees write
to), so an edit from a terminal fails with "Permission denied". The files
belong to the workspace user, who could change the mode back on purpose;
this prevents accidents, it is not a security boundary. Changes are made in
a project, whose worktree is a normal writable checkout on its own branch.

The repo block's branch menu puts the clone on another branch of the remote
(`repo.checkout`); projects created afterwards start from that branch and
their pull requests go back to it.

## Screenshots and the virtual display

Every box can take pictures of what runs in it, with or without a monitor:

```sh
yard-shot url http://localhost:3000 -o uploads/home.png      # a page, in headless Chromium
yard-shot url http://localhost:3000 --viewport 390x844 --full-page -o uploads/home-phone.png
yard-shot file .yard/sources/mockup/index.html -o uploads/mockup.png   # a local file, served from its folder
yard-shot dir build --path /about.html -o uploads/about.png  # a folder (a static build)
DISPLAY=$(yard-display) ./my-app &                           # anything that opens a window
yard-shot screen -o uploads/app.png                          # the whole virtual display
```

`file` and `dir` serve the folder with a short-lived server on 127.0.0.1
inside the box (only files under that folder), take the picture and stop it,
so relative styles, scripts and images load. `url` takes http and https only:
`file://` is refused.

`yard-shot` prints one line of JSON with the size and any warnings (a blank
page, content wider than the viewport, console errors). Pictures saved under
`uploads/` appear on the canvas. Agents are told about both commands, and
**Take a screenshot…** in a project's ⋯ menu does the same through the API.

`yard-display` starts Xvfb (`:99`, 1920×1080) on first use and prints the
display name.

### Desktop apps (Tauri)

The box image has Rust (stable, minimal profile, with clippy and rustfmt,
through rustup in `/opt/rust`) and the libraries Tauri 2 builds against on
Linux: `libwebkit2gtk-4.1-dev` (with `libgtk-3-dev` and `libsoup-3.0-dev`),
`librsvg2-dev`, `libayatana-appindicator3-dev`, `libxdo-dev` and
`libssl-dev`. A Tauri app builds and opens its window on the virtual display:

```sh
pnpm install
DISPLAY=$(yard-display) pnpm tauri dev &    # first build compiles the crates: minutes
yard-shot screen -o .yard/screenshots/app.png
```

The toolchain is read-only to the box's user; `CARGO_HOME` is `$HOME/.cargo`
(set by the runner, like the other package caches), so the crate registry
and `cargo install` persist with the workspace. A repository whose
`rust-toolchain.toml` pins another toolchain needs it installed under the
user's own `RUSTUP_HOME` (`RUSTUP_HOME=$HOME/.rustup rustup toolchain install
<version>`). If WebKitGTK draws a blank window under Xvfb, start the app
with `WEBKIT_DISABLE_DMABUF_RENDERER=1`.

## A database in the box

The box image has PostgreSQL (Debian's `postgresql` and `postgresql-client`).
Hosted `database` apps are not reachable from a box, so tests and migrations
use a server of the box's own:

```sh
yard pg start     # initdb on first use, then pg_ctl start; prints DATABASE_URL=postgres://yard@127.0.0.1:<port>/yard
yard pg url       # the URL again
yard pg reset     # drop and create the yard database
yard pg stop
```

It runs as the box's user (no root), with its data in
`~/.cache/yard/pg/<box>` (one per project box), listening on 127.0.0.1 only on
a free port, with no Unix socket. It ends when the box stops; `yard pg start`
brings it back with its data.

The server is started without the turn's `YARD_TURN` / `YARD_BOX` tags
(`yard redis` likewise): it belongs to the box, so `yard-procs.sh` does not list
it as the turn's background work, the chat does not stay "working" while it
runs, and the next turn's leftover sweep does not stop it.

## Putting repository files on the canvas

Agents put a repository file (or some of its lines) on the canvas with a
command, rather than reading the file and copying it into a note:

```sh
yard-canvas extract <repo> <path> [--lines 10-40]
# <repo>: the directory under repos/ in the workspace, or the repository's
# checkout in a project directory (~/workspace/<project>/<repo>)
```

In the workspace it adds the same read-only code block, linked to the
repository's block, as **Extract to canvas** in the app. A project's canvas
has no repository blocks: there the block names its repository and shows the
file from the project's own checkout. The box holds no credentials, so the
command only checks its arguments and leaves a request in
`.yard/run/canvas/` (not committed, not listed) of the directory whose canvas
it changes. The runner's canvas store picks it up on its next look at the
files, checks it again through the path jail
(`apps/runner/src/doc/canvas-requests.ts`, `DocStore.applyCanvasRequests`),
adds the block and answers in `<request>.result.json`. The command waits for
that answer and prints one line of JSON with the block id or the reason it
was refused.

`yard-canvas size` and `yard-canvas group` lay out what an agent added, and
`yard-canvas list` prints every block with its position and size (an
estimated height, marked `estimated`, for a block that sizes itself). The
runner keeps what agents place from covering anything: a new note or code
block goes into free space, a block resized over its neighbour and a new
group that would cover one move to the nearest free place
(`nearestFreeSpot` in `packages/shared/src/canvas/ops.ts`, 28 px clear), and
an agent's note that grows over the block below it scrolls or moves. Only the
block the request names moves, never its neighbours, and the answer says
where it ended up (`x`, `y`, `w`, `h`, `relocated`). People can still put
blocks over each other by hand in the app.

`yard-canvas move <target> <x> <y>` puts a block at a place (out of its
group), on the nearest free place when that is taken. `yard-canvas connect
<a> <b> [--label …]` stores a connector between two blocks: the canvas
document's `edges` map, written to `.yard/canvas/edges.json` (read back on
load, like the block metadata), drawn by the app with its label, and gone
with either block. `yard-canvas layout <free|grid|column|radial|tree>
[--root <target>]` lays out the blocks on the canvas itself once
(`arrange` / `arrangeTree` in `packages/shared/src/canvas/layout.ts`) and
stores the layout as the canvas's setting (`settings` map,
`.yard/canvas/settings.json`). From then on new blocks, an agent's and a
person's alike, are placed by it (`placeNew`): the web app's placement and
the runner's are the same search. `tree` follows the connectors (out of
`--root`, or from the blocks nothing points at); without connectors it takes
each group's members out beside the group and connects them to it.

`yard-canvas tree <outline.md|file.json> [--title …]` makes a tree block from
a file of the canvas's directory (read through the path jail): headings and
nested list items become branches, `[[block:<id>]](label)`,
`[[sheet:<id>]](label)` and paths in items become links
(`parseOutline` in `packages/shared/src/canvas/outline.ts`). The block keeps
its `source`; running the command on the same file again updates that block,
and node ids follow their place in the outline, so folded branches stay
folded.

`yard-canvas monitor <flw_…|cmon_…|ibrd_…|menv_…> [--title …]` puts one of
the workspace's monitors on the canvas: a `flow`, `cron`, `insight` or
`environment` block (the kind follows the id's prefix,
`monitorBlockTypeOf`), titled with `--title` or left untitled. Asked again for
an id a block of this canvas already shows, it answers that block
(`existing: true`). Only the id's shape is checked (in the request schema and
by the tool); the runner cannot ask the API whether the monitor exists, so a
block whose monitor is gone shows as missing in the app. `yard-canvas connect
<environment block> <flow block>` sets that flow's environment.

## The `yard` command inside a box

Every box has a `yard` of its own (`docker/box/yard.ts`): `yard whoami`,
`yard repo list`, `yard project list`, `yard project create`, `yard project message`, `yard project note`, `yard worktree list` and
`yard worktree add <repo>`. That is how an agent asked to "make a worktree
for this repository" gets one Yard knows about, instead of running
`git worktree add` by hand.

It has no API key and makes no network call. The API hands every agent turn
and every terminal a **box session**. This is a signed, expiring token
naming the person, the workspace and the project (`apps/api/src/lib/box-session.ts`).
The runner puts it in the process's environment (`YARD_BOX_SESSION`,
`YARD_RUN_DIR`). The command leaves a request in the box's run directory
(`/run/yard/cli/`). While that turn or terminal lives, the runner reads the
request through the path jail (`apps/runner/src/box/cli-relay.ts`) and
relays it over its link as `box.call`, with the workspace and project of
the box it found it in.

The API (`apps/api/src/lib/box-cli.ts`) answers only when all of these hold:

- that runner hosts the workspace;
- the session is genuine and was handed out for that workspace and project;
- the person still has the access the operation needs.

Only the commands above exist. A slow `worktree add` (a clone) answers
"pending", and the command waits until the checkout is listed.

### Keeping the box image current

A box image built on this machine carries the `yard.box-context` label: a
hash of the build context the runner executable embeds. When the runner
starts and finds an image built from another context (it was built before an
update brought a new tool such as `yard-canvas`), it builds it again in the
background; `yard runner setup` does the same in the foreground, and
`--rebuild` builds even when the label matches. A running box keeps its
image; a stopped box made from an older image is replaced the next time it
starts (its files live in the mounted home, so nothing is lost). Registry
images are used as published, and a GPU image is rebuilt only by
`yard runner setup --rebuild`.

The tools do not wait for that. A running box is never restarted for an
update, and an image may stay behind (a registry or GPU image, a build that
failed), while agents are told to use the commands the current runner knows.
So whenever the runner makes sure a box runs, it compares the box's
`yard.box-context` label with its own: when they differ, it copies its own
tools (`yard`, `yard-canvas`, `yard-shot`, `yard-check` and the helper
scripts) into the box's `/opt/yard` with `docker cp` and leaves the hash in
`/opt/yard/.context`, so this happens once per box and context. The log says
`box_tools_updated`, or `box_tools_update_failed` when Docker refused; the
box then works with the tools it has. Only those files are replaced: a tool
that is new as a command (a new name in `/opt/yard/bin`), or a new system
package, still needs the image.

## GPU and desktop machines

If the machine has an NVIDIA GPU and Docker's `nvidia` runtime
(`nvidia-container-toolkit`), the runner reports it: `yard runner doctor`
lists it under `gpu`. A workspace can then switch **Use GPU** on, and its
boxes start with `--gpus all`. Changing the setting restarts the workspace's
boxes.

Boxes need the GPU image so programs can render with it while drawing to
the virtual display. Build and select it by hand:

```sh
docker build -t yard-box:latest docker/box
docker build -t yard-box:gpu -f docker/box/Dockerfile.gpu docker/box
RUNNER_BOX_IMAGE=yard-box:gpu        # in the runner's environment
```

Worked example, in a container's terminal on a GPU runner:

```sh
nvidia-smi                                   # the GPU is visible
export DISPLAY=$(yard-display)
vglrun -d egl glxinfo -B | grep renderer     # OpenGL is rendered by the GPU
# install an engine under ~ (it stays: the home directory is the workspace)
curl -fsSL -o /tmp/godot.zip https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_linux.x86_64.zip
unzip -q /tmp/godot.zip -d ~/.local/bin
vglrun -d egl ~/.local/bin/Godot_v4.3-stable_linux.x86_64 --path atlas-game &
yard-shot screen -o uploads/game.png
```

Anything installed under the workspace home (`~/.local`, `~/.cache`)
survives box restarts. Software installed with `apt` does not: boxes run
without root. Put system packages in your own image built `FROM yard-box`.

**Using the machine's own screen.** On a desktop runner you can set
`RUNNER_SHARE_HOST_DISPLAY=1`: boxes then mount the host's X socket and open
windows on the real monitor instead of the virtual display. This lets code
in a box read and control everything on that screen, so only use it on a
machine where you are the only person with workspaces.

**Direct mode.** Commands run on the machine itself, so its own GPU counts
without Docker: the runner reports what `nvidia-smi` lists, else (Windows)
the video controllers `Win32_VideoController` lists, leaving out the basic,
remote and virtual display adapters, else (macOS) the chipsets
`system_profiler SPDisplaysDataType` lists. It reports `display` when it
runs in a signed-in desktop session: on Windows, when its process is in a
session other than 0 (`tasklist`), which the logon task always is.

**Setting them by hand.** When detection misses hardware that is there (or
should not offer it), the machine's owner says so on the machine:

```sh
yard runner config set gpu "NVIDIA GeForce RTX 3080"   # direct mode only
yard runner config set gpu off                         # report no GPU (any mode)
yard runner config set display on|off
yard runner config set gpu auto                        # detect again (also: display auto)
```

`RUNNER_GPU` and `RUNNER_DISPLAY` in the runner's environment win over what is
saved. The runner then reports the value with `declared: ["gpu", "display"]`,
and remote runs that need it are offered this runner (`runnerMeets`). A GPU
named by hand is refused in Docker mode: boxes reach a GPU only through
Docker's `nvidia` runtime. When a remote run is refused with "no display" or
"no GPU" on a direct-mode runner, the refusal and `yard remote runners` say
these commands (`runnerMissingFix`).

A project that needs a machine like this only to check its work (a Windows
or macOS window, a GPU) does not have to move its whole workspace: see
[Remote runs](#remote-runs).

## Mod script steps

From 0.64.0 a mod's `script` step runs on the workspace's computer
(`mods.script`, `apps/runner/src/mods-script.ts`); the API refuses it with
"Update the workspace's computer" on an older one. Each step is a fresh job
of the workspace's box (started if it was not): none of the workspace's
files, its own `/tmp`, no network unless the mod lists hosts. From 0.66.0 a
step with hosts gets `allow` (the mod's `network:` hosts) and
`allowPrivate`, and its calls go through a proxy the runner starts for that
step (`apps/runner/src/egress-proxy.ts`), named in `HTTP_PROXY`,
`HTTPS_PROXY` and `ALL_PROXY`; the API refuses such a step on an older
runner. With Docker the job runs on `yard-egress-<ws>`, an `--internal`
bridge, and the proxy listens on its gateway, so the proxy is the only way
out; the network is removed with the box's. If the proxy or the network
cannot be set up the step fails with `egress_unavailable` and the script
does not run. The process driver only sets the variables. A small
bootstrap writes the mod's files to a new folder in that `/tmp`, runs
`bun <run>` with the step's input as JSON on stdin and passes on what it
prints, within the step's time limit and 1 MB each way. Secrets in the input
arrive sealed, are opened on the computer, filled in just before the script
starts and masked in its output.

## Remote runs

Every run a runner does for a project, a chat turn, a test run, a remote run or a merge, is reported to the API's run
index (`reportRun`, `apps/api/src/lib/runs/ingest.ts`) with the machine it ran on, and shows in **Runs**
(`/<org>/<KEY>/runs`): Running lists what each machine runs now, a run's page its log and artifacts. A chat's live
run can be moved to another machine of the project (`lib/runs/move.ts`): the old machine commits each checkout's
work in progress to a WIP ref and packs it with the CLI's session, the new one unpacks it, and the chat's next turns
run there. Both machines must report `capabilities.runMove`.

A project can run commands on another runner of its organization, for checks
its own box cannot do: a Windows or macOS app, a window on a real signed-in
screen, a GPU or KVM the workspace's runner lacks. The workspace, its files,
the agent and its chat stay where they are; only the command runs elsewhere.

**Needs.** The agent says what the project needs from a machine:

```sh
yard needs set desktop --os windows --why "the WinForms settings window"
yard needs set desktop --os macos --real-screen --why "screenshots of the menu bar app"
yard needs set machine --gpu --why "the CUDA tests"
```

`desktop` wants a screen (a Docker box's virtual display counts unless
`--real-screen`); `machine` does not. The need is saved on the project
(`container.needs`) and said once in its chat as a **Needs card**. A Linux
desktop is not a need: every Docker box has one (`yard-display`).

**Which runners take runs.** A runner takes remote runs from the workspaces
that allow it: in **Workspace settings → Computers**, or with **Connect** on
the Needs card in the chat (which connects a new machine and allows it in
one go; so does **allow it in workspaces** on the connect page). Any editor
of the workspace may allow an organization's runner or an official runner;
only its owner may allow a personal one. Official runners are offered too.
Never offered: edge runners, another organization's runners, someone
else's personal runners or the workspace's own runner; naming one of those
answers 404. Each runner is listed with where it stands, from what it
reports now (`runnerMeets` in `packages/shared/src/needs.ts`):

| State | Means |
| --- | --- |
| Confirmed | A probe or a run with this need passed there, and it still matches. |
| Reported | Its capabilities match the need (OS, a display or signed-in session, GPU, KVM). |
| Not accepting runs | It matches, but this workspace does not allow it yet. |
| Doesn't match | It lacks something, named on its row. |

A Docker-mode runner runs commands in Linux boxes, whatever its machine is; a
direct-mode runner runs them on its own OS, and has a real screen when it runs
in a signed-in session (`display`).

**Picking and running.** A workspace editor picks a runner on the card (or
on the project's Overview), or first presses **Run probe**: it reports the OS
and takes a screenshot of the runner's screen into the card. Then:

```sh
yard remote runners                 # the runners and where each stands
yard remote run -- dotnet test      # streams the log; its exit code is yard's
yard remote run --timeout 60 -- 'npm ci && npx playwright test --project=webkit'
yard remote status [<run>]          # state, exit code, the log Yard keeps
yard remote cancel <run>
```

The API packs every worktree of the project on the workspace's runner
(`container.sourceArchive`: its current state, uncommitted changes included)
into the organization's bucket and hands the target runner signed URLs
(`remote.run`). There each repository is unpacked under its slug in a fresh
directory, and the command runs there with `bash -lc` and `$YARD_OUT`. What it
writes to `$YARD_OUT` is packed and uploaded, and the workspace's runner
unpacks it into the project (`container.remoteArtifacts`): under
`.yard/remote/<run>/`, PNGs also under `.yard/screenshots/`, so they show on
the project's page. A run that passed confirms its runner for the need.

**Trust.** A runner takes runs only from workspaces that allow it, and
allowing a personal runner is its owner's alone. On a Docker-mode runner each run goes in a box
of an account that belongs to no workspace (`ws_remoteruns`): every
capability dropped, `no-new-privileges`, no Docker socket, no workspace's
home, and a GPU or `/dev/kvm` only when the need asks. A direct-mode runner
runs the command as its machine's account, with that machine's files, screen
and network in reach; the setting says so. The source is unpacked, the
command run, the output packed and the run's directory removed inside the
box, as its own user: the runner host never follows a path the command could
have planted. On the way back only regular files are written into the
project, through the path jail; links and `..` are dropped. No secrets or app
variables go with a run.

**Asking first.** Before anything reaches the other computer, the API packs the sources (keeping their commit
ids) and builds a preview (`lib/remote-approval.ts`, `RemoteRunPreview` in `packages/shared/src/needs.ts`): the
computer, the command(s), the files sent (count, size, the first 200 as `<repo>/<path>`), what comes back and the
time limit. The run waits (`approval.state = "waiting"`) and asks its approvers: the computer's owner and whoever
allowed it in the workspace. They see it in the Inbox (an answer offer, ref `remote_run:<run>`), on Settings >
Machines (`GET /v1/orgs/{org}/remote-runs/pending`, `POST …/remote-runs/{run}/decision`) and, when the computer runs
the desktop app, in its Privacy & control screen (`remote.ask` → a `remote-run` pending approval; the answer comes
back as the `remote.decision` event, taken only from that runner). The choices: **Run once**, **Always for this
project**, **Always on this computer** (the old implicit "allowed once per computer", now explicit) and **Deny**.
Each answer is a `remote_run_decision` row; the two "Always" rows are standing grants, listed and taken back on
Machines (`GET`/`DELETE /v1/orgs/{org}/remote-runs/grants`), and stopping allowing a runner in a workspace takes its
grants back too. A run a grant covers starts at once (`approval.state = "standing"`). Unanswered after 30 minutes,
the run is cancelled (`expired`); the timers are re-armed when the API starts. The run's log opens with who allowed
it, and `yard remote run` prints `waiting for permission` while it waits.
A live agent session (`yard agent call --computer`, plan 20) asks the same way (`RemoteRuns.askSession`): its
prompt is a `remote_run` row with `needKey` `session`, kept out of the project's runs, whose preview adds `session`
(agent, model, task, child chat) and the worktrees packed under the child chat's id; its first turn sends those
(`chat.remoteSession.packed`). Nothing is sent to the child until it is allowed (`remoteSession.permission`; a turn
is refused meanwhile); a grant starts it at once; Deny or silence closes the child unstarted and tells the caller
(`Delegation.sessionAnswered`). A session's turn is stopped after the prompt's time limit (120 minutes, or the
project's `[runs] max_minutes`).

**Limits.** At most 2 runs at once per project and 4 per runner; 30 minutes
by default, 120 at most (`--timeout`); 512 MB per packed repository and
200 MB of packed output. Past its time limit or on Cancel the command is
killed; output written until then still comes back. A run whose runner stops
answering is ended by the API after its time limit and five minutes more.
Remote runs need the organization's storage bucket (`409 storage_required`
without one) and runner 0.53.0 or later on both sides
(`409 runner_update_required`).

### Remote agent sessions

From 0.62.0 an agent called onto another computer (`yard agent call` with a
computer) runs its whole turn there: `agent.turn` with `session: { id,
sources, gpu?, kvm? }`, opened by the API to that runner over the same stream
as any turn, so its events reach the chat like any other. The session id is
the child chat's id.

**Folder.** Each session works in `sessions/<id>` in the home of the
`ws_remotesessions` account, in that account's box (no workspace's home, no
Docker socket; a GPU or `/dev/kvm` only when the agent's need asks). The id
must match `^[A-Za-z0-9_-]{1,64}$`; a `sessions/` that is a symlink is
refused, and the folder is made, filled and cleaned only by commands run inside
the box as its user. On the first turn each source (a packed worktree, as for
a remote run) is downloaded and unpacked into `sessions/<id>/<repo>`, which
becomes a git repository of its own on the branch `yard-session` with the
project's state as its first commit. A source that cannot be fetched leaves no
folder behind. Later turns reuse the folder (the API sends no sources once it
knows the folder). The first event of every turn is `folder { path, repos }`;
the agent is told the folder in a note added to its prompt.

**Card.** The API follows the child chat's events and rewrites one system
message in the parent chat (`meta.remoteSession`), at most once a second, then
once more with the end state and a summary. The folder is stored on the child
chat (`chat.remote_session`).

**Cleanup.** The housekeeping sweep removes session folders unused for longer
than `archiveDays` (0 keeps them); a folder with a turn running is never
removed.

## KVM and the Android emulator

An agent working on a React Native or Expo app needs an Android emulator to
look at the app's screens, and the emulator needs hardware virtualisation:
on an x86_64 machine it does not start an x86_64 system image without
`/dev/kvm` ("x86_64 emulation currently requires hardware acceleration!").

**Which machines have it.** Linux on bare metal, with virtualisation (VT-x or
AMD-V) on in the firmware and the `kvm_intel` or `kvm_amd` module loaded.
Cloud VMs only with nested virtualisation: Google Cloud with
`--enable-nested-virtualization`, Azure Dv3/Ev3 and newer, AWS `.metal`
instances. Docker Desktop on macOS and Windows does not hand it to
containers.

**What the runner does.** At start it asks Docker for the device with the box
image (`docker run --rm --network none --cap-drop ALL --device /dev/kvm
--entrypoint stat <box image> -c %g /dev/kvm`), so a runner deployed with
Docker Compose sees the host's device, not its own container's `/dev`. When
that works it reports `kvm: { gid }` (`yard runner doctor` lists it under
`capabilities`). A workspace can then switch **Android emulator (KVM)** on in
its Runner settings: its boxes start with `--device /dev/kvm --group-add
<gid>` and nothing else changes (every capability is still dropped,
`no-new-privileges`, no Docker socket). Changing the setting restarts the
workspace's boxes. Without the switch no box gets the device.

**What is in the box.** No SDK is baked into the image (it is several GB and
only Android projects need it); the image already has every library the
emulator loads. `yard android setup` downloads a Temurin JDK 17, Google's
command-line tools, `platform-tools`, `emulator` and
`system-images;android-34;google_apis;x86_64` into `~/.cache/yard/android`,
once per workspace: every box of the workspace shares the home, and running
it again downloads nothing. Each box runs its own emulator, with an AVD of
its own (`yard-<box>`), on the virtual display.

Worked example, in a project's terminal on a runner with KVM, for an Expo
app in `my-app/`:

```sh
yard android setup                     # once per workspace, a few minutes
yard android start                     # boots, prints emulator-5554
cd my-app && npm install
yard android install-expo-go           # the Expo Go that matches package.json's expo
npx expo start --android &             # the emulator reaches Metro at 10.0.2.2
yard android shot -o ../.yard/screenshots/home.png
yard android stop
```

`npx expo run:android` builds a development build instead; it needs the
SDK's build tools too (`sdkmanager "platforms;android-34" "build-tools;34.0.0"`
with `ANDROID_HOME` as `setup` prints it). Without `/dev/kvm`, `yard android
start` refuses at once and says which setting or runner would give it; the
agent's instructions say the same, so it does not try a slower emulator.

## Load gate

The runner watches its machine's CPU and memory (`apps/runner/src/load.ts`)
and holds new agent turns while either is too high, so a busy runner slows
down instead of falling over. A runner in a container also reads its own
cgroup (`cpu.stat`, `memory.current`) and counts whichever is fuller.

- Readings are taken every 3 s and smoothed; a value must stay over its
  threshold for about 10 s more before anything happens, so a spike of under
  15 s does nothing.
- **ok**: turns start as slots free up. **pressured**: CPU or memory is over
  its threshold: new turns wait in the queue (with reason `load`); turns
  already running finish. **critical**: 5 points over, or memory at 97%:
  idle boxes are also paused, longest idle first, one per reading (never one
  used in the last minute).
- Back to **ok** only once both are below threshold − hysteresis. Waiting
  turns then start one at a time, 5 s apart, and paused boxes start again
  (one per reading, once no turn waits). Each pause and restart is said in
  the chats of that workspace or project.
- A box a **person** stopped (a project's Stop, Stop runtime) is recorded as
  `stoppedBy: "user"` in `state/boxes.json` and is never started by the
  runner; the next turn or terminal that needs it starts it, as always.
- While more turns wait than may run, a box whose turn ended is stopped
  after **busy idle minutes** (5) instead of `RUNNER_BOX_IDLE_MINUTES`, so
  finished projects free their memory for the next ones.
- `runner.load` is emitted on every change of state, and each pong carries
  `load`, `queueLength` and `runningTurns`: the workspace's health card
  shows how many agents run and wait.

The settings are per runner, next to **Agents at once**, for the same people
(an organization admin, an instance admin, the owner of a personal runner):

| Setting | Default | Meaning |
| --- | --- | --- |
| CPU threshold | 90 % | over this (smoothed), new turns wait |
| Memory threshold | 90 % | the same for memory in use |
| Hysteresis | 10 points | turns start again only below threshold − this |
| Longest wait | none | a turn that waited this many minutes ends with an error; empty waits as long as it takes |
| Pause idle workspaces | on | at critical, stop idle boxes early and start them again afterwards |
| Stop finished boxes after | 5 min | while more turns wait than may run |

They are saved in the `runner` row, sent with `runner.setLoadPolicy` when
changed (no restart) and with every turn, so a restarted runner has them
again. Runners older than 0.12.0 have no load gate.

A machine's settings page (Settings → Machines) also lists the runner's **queue**: what runs, what waits
(for a slot or for load, with its position), what waits for an account's AI
usage, and what failed, with **Retry all failed**. Project members see
their own project's part of it under the project's Settings → Resources.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `RUNNER_DATA_DIR` | `/var/lib/yard` (root on Linux) or `~/.yard` | everything the runner owns; `--data-dir` on every runner command sets it |
| `RUNNER_MODE` | the choice saved at install, else `docker` | `docker`: one container per workspace. `direct`: no containers (see above) |
| `RUNNER_DRIVER` | follows the mode | low-level switch used by tests: `process` needs `RUNNER_UNSAFE_NO_ISOLATION=1` |
| `RUNNER_POSIX_MODE` | `host` as root on Linux, else `off` | see above |
| `RUNNER_BOX_IMAGE` | `yard-box:latest` | image for boxes; `setup` pulls it when it names a registry, otherwise builds it |
| `RUNNER_BOX_IDLE_MINUTES` | `30` | stop a box with no terminal, turn or request for this long (0 = never) |
| `RUNNER_AGENT_CONCURRENCY` | `4` | agent turns that may run at once, unless **Agents at once** is set in the runner's settings in the app |
| `RUNNER_AGENT_SETTLE_MS` | `1000` | pause between two queued turns starting |
| `RUNNER_AGENT_LOAD_SETTLE_MS` | `5000` | the same once load came back down (see [Load gate](#load-gate)) |
| `RUNNER_LOAD_GATE` | on | `0`: the load monitor does not read the machine (tests and the demo, so the host's own load never holds their turns) |
| `RUNNER_SHARE_HOST_DISPLAY` | off | boxes use the machine's X display (see above) |
| `RUNNER_TRASH_HOURS` | `24` | how long a deleted container's directory stays in `trash/` (0 = keep) |
| `RUNNER_ARCHIVE_DAYS` | `30` | how long an archived workspace's local copy stays in `archive/` (0 = keep) |
| `RUNNER_HOUSEKEEPING_PING_URL` | unset | the ping URL of a cron monitor: `POST`ed after each hourly housekeeping run (and the one at connect), `<url>/fail` when the run threw. A ping that fails is one `heartbeat_failed` warning and nothing else |
| `RUNNER_KEEP_AWAKE` | on | macOS: keep the machine from idle-sleeping while the runner runs |
| `RUNNER_AUTO_UPDATE` | off | install newer builds without being asked, between jobs |
| `YARD_SERVER` (or `RUNNER_API_URL`, its older name), `RUNNER_TOKEN` | — | the enrolment, for a runner configured only by its environment (the compose install); they override a saved one |
| `RUNNER_HOSTING_*` | see [Hosting](#hosting) | the machine-local hosting settings |

`yard runner up` flags and the settings they save: `--data-dir` (which
runner), `--token`/`--server` (`config.json`: `token`, `apiUrl`, and
`enrolledAt` once Yard confirmed it), `--mode` (`mode`), `--service` /
`--no-service`, `--install-docker` / `--no-install-docker`, `--wait`,
`--replace`, `--yes`. To change a saved one later: `yard runner config set
token|mode|api|data-dir`, which shows the same in `yard runner config
show`.

## Docker inside containers

A workspace can let its boxes use Docker (`docker run`, `docker compose`,
`docker buildx`) without any box getting the host's Docker. Each workspace
that turns it on gets a **Docker sidecar**: one container with its own
`dockerd`, run under the [Sysbox](https://github.com/nestybox/sysbox)
runtime. Sysbox gives that container a user namespace (its root is an
unprivileged range of host uids), so dockerd runs in it without
`--privileged`, without added capabilities and without the host's
`docker.sock`. Whatever a box starts runs inside the sidecar: it never shows
up in the host's `docker ps`.

**Install Sysbox** on the runner's machine (Linux; a kernel with ID-mapped
mounts, 5.12 or newer, or shiftfs): follow Sysbox's own install guide for the
distribution, then check that Docker lists the runtime:

```sh
docker info --format '{{json .Runtimes}}'   # lists "sysbox-runc"
yard runner doctor                          # capabilities.sandboxedDocker: true
yard runner setup                           # builds yard-docker:latest (Dockerfile.docker)
```

The runner reports `sandboxedDocker` to Yard. Only then does the Runner tab
of a workspace show **Docker inside containers** (owners); without Sysbox
the switch is not there, and the tab says why instead: no Sysbox on this
runner, how to add it, and which runners the workspace could move to that
have it. The agent's prompt says the same, so its "configure" card does not
point at a switch that is missing. There is no
fallback: no rootless Docker in a box, no privileged box, no host socket.
Changing the setting restarts the workspace's boxes.

What runs where:

- The sidecar `yard-docker-<workspace>` (image `yard-docker:latest`, label
  `yard.kind=docker`) starts with the first box of the workspace that needs
  it and stops with the last one. It has the workspace's CPU and memory
  limits, which then hold for everything started in it.
- `dockerd` listens only on `unix:///run/yard/docker/docker.sock`, in
  `<dataDir>/run/<workspace>/docker`, a directory shared with the
  workspace's boxes. The socket belongs to the workspace's group, mode 0660.
  Nothing listens on TCP.
- Images, containers and volumes live in `<dataDir>/docker/<workspace>`
  (the sidecar's `/var/lib/docker`), so they survive restarts. There is no
  quota on it yet; watch the disk.
- The sidecar and the workspace's boxes share a network `yard-ws-<workspace>`
  on which the sidecar is `docker`: a port a container publishes is reached
  from a box at `docker:<port>`.
- A box with the setting on gains the socket mount, that network and
  `DOCKER_HOST=unix:///run/yard/docker/docker.sock`, and nothing else: it
  keeps `--cap-drop ALL`, `no-new-privileges` and its process limit. The box
  image has the Docker CLI with the compose and buildx plugins.
- Removing the workspace from the runner removes its sidecar, network and
  Docker data.

## Trust model

- **Who can make a runner do things:** only the API, authenticated by the
  runner's token (the API stores a hash of it). A runner serves only the
  workspaces the API has placed on it. Register org runners only with an API
  you trust: whoever controls the API can run code in boxes on your machine.
- **What a box can touch:** the one workspace home, mounted read-write at
  `/home/yws-…`, and its run directory. It runs as a non-root uid with every Linux capability
  dropped, `no-new-privileges`, a process limit, and no Docker socket. It has
  ordinary outbound network access.
- **What a box cannot touch:** other workspaces (different uid, home mode
  0700), the runner's own files, the host's Docker.
- **The Docker sidecar** (only with "Docker inside containers", on a runner
  with Sysbox): one per workspace, under `sysbox-runc`, never privileged and
  without the host's socket. Its root is an unprivileged host uid. It can
  touch its own `/var/lib/docker` directory and the socket directory it
  shares with that workspace's boxes, nothing else of the host; what the
  workspace's boxes start runs inside it. Only that workspace's group can
  reach its socket.
- **Inside one workspace** all containers share the workspace uid. People
  with edit access to a workspace can open a terminal in any of its
  containers.
- **Secrets:** GitHub tokens are passed to a single git command through its
  environment and are not written to disk. Agent credentials are placed in a
  box's run directory for the duration of a turn and removed afterwards.
- **The org vault** (decision 22): the API hands a runner its grants on
  connect, keys wrapped for `<dataDir>/vault.key`. The runner unwraps them
  into process memory only, never to disk, a box or a log, and opens a sealed
  secret only for the call that carries it (a turn, a monitor run, an app
  start, an insight query, a presign, a webhook, a transcription). It logs
  each vault's fingerprint when it loads it (`vault_loaded`), to compare with
  the one org settings show. Anyone with root on the machine can read the
  memory of the runner, so a holder runner is as trusted as the secrets it
  opens; revoke it and rotate the vault when a machine is retired.
- **Paths:** every path the API sends is resolved component by component
  with symlinks checked, so a symlink committed to a repository cannot be
  used to read or write outside the workspace.
- **Inbound:** none, unless the runner is given its own address (see "A
  runner's own address"): then it answers browsers that bring an API-signed
  ticket, and nothing else. With [hosting](#hosting) on, its proxy faces the
  internet on 443 (and 80 for http-01) and serves app containers; in tunnel
  mode for a free subdomain it needs no inbound port at all.
- **Which machine:** a runner is pinned to the machine it first connects
  from (see "The runner's machine" below), so a leaked token alone does not
  let another machine receive workspace files or agent turns.

### Local control

Whoever controls the API can ask a runner to do anything its methods allow.
**Local control** lets the owner of the machine limit that from the machine
itself (`apps/runner/src/control/`, `packages/shared/src/protocol/control.ts`):

| Level | Waits for the owner on this machine | Refused |
| --- | --- | --- |
| `org` (the CLI's default) | nothing | nothing: everything runs, as before local control |
| `approved` (the desktop app's default) | putting a workspace here that is not on the allowlist (`workspace.provision`, `restore`, `unarchive`, `recover`); a terminal (`pty.open`) of anyone but the owner; every agent sign-in (`agent.login`) | anything for a workspace the owner removed |
| `ask` | the above, plus agent turns and test runs of anyone but the owner (or of Yard itself, such as a baseline run) | the same |

- **Set on the machine only.** `yard runner config set control <ask|approved|org>`
  or the desktop app. It is saved in `config.json` under `control`; no RPC
  method or API route changes it (a runner test checks the method list). The
  runner tells the API its level and whether it is paused (`runner.control`),
  only so the web app can explain a refused call.
- **Approvals** wait up to 5 minutes, then the call fails with
  `needs_owner_approval`. A yes to a workspace puts it on the allowlist; a
  yes to a terminal or an `ask` turn holds for that person in that workspace
  until the runner restarts; a sign-in is asked every time. Leaving `org`
  approves the workspaces already on the machine.
- **Pause** refuses everything that starts work (`agent.turn`,
  `agent.terminal`, `pty.open`, `tests.run`, `monitor.run`, `box.ensure`,
  `container.create`, `preview.open`, `insight.query`) with `runner_paused`,
  at every level. Files, git and documents stay readable.
- **Activity log**: `<dataDir>/logs/activity.jsonl` (0600), one line per call:
  time, method, workspace, who asked (`requestedBy`) and outcome (`ok`,
  `approved`, `denied`, `refused`, `error`). Never params or file contents,
  and never sent to the API. Moved to `activity.1.jsonl` at 10 MB.
- **The control socket** is how the app talks to the runner:
  `<dataDir>/control.sock` (0600; a named pipe on Windows). Every request
  carries the key in `<dataDir>/control.key` (0600, new at every start), so
  only the account that can read the data directory is answered. Requests
  are one JSON line each: `status`, `control`, `activity`, `approvals`,
  `answer`, `level`, `pause`, `resume`, `allow`, `block`, `owner`.
- **Who asked** comes from the API (`requestedBy` on `agent.turn`,
  `pty.open`, `agent.login`, `tests.run`, `workspace.provision`). It is the
  API's word, not proof: an API that lies about it gets past "anyone but the
  owner". Who the owner is is saved on the machine (`control.owner`) by the
  desktop app when it signs in, not taken from the API.

Direct mode (the `process` driver) has no containers, so the points about
boxes do not apply to it: a workspace is separated from the machine only by
its POSIX user where there is one (root on Linux), and by nothing at all
elsewhere. The same driver is what the test suite uses to run without
Docker.

## Rotating a runner's token

Runners → a runner's **Settings** → **Rotate token** gives the runner a new
token and revokes the old one (org admins; `POST
/v1/orgs/{org}/runners/{id}/rotate-token`, and `POST
/v1/admin/runners/{id}/rotate-token` for official runners).

- **Online:** the API sends the new token over the live link
  (`runner.rotateToken`). The runner saves it to `<dataDir>/config.json`,
  answers, and from then on connects with it; only then is the old token's
  hash replaced. The link stays up and nothing is needed on the machine. A
  runner configured with `RUNNER_TOKEN` (compose) also remembers the sha256
  of the token it replaced, so the old value still in its environment
  resolves to the new token after a restart.
- **Offline, or older than this feature:** the old token is revoked all the
  same (and a connection that did not take the new one is closed). The dialog
  shows the commands to reconnect the machine: `yard runner up --server …
  --token … --service` on a machine that has the CLI, the installer one-liner,
  or the compose variables. The new token is shown only once.

## Promoting a runner

An instance admin can turn a runner that already works, an organization's
(one they are an admin of) or their own personal runner, into an official
runner without setting a machine up again. A runner's **Settings** → **Make
official** (shown to instance admins only) submits it with a tier, what its
hosting becomes, the domains to give back and a note (`POST
/v1/orgs/{org}/runners/{id}/promotion`, `POST
/v1/me/runners/{id}/promotion`; `DELETE` on the same path withdraws it).
The request waits in **Admin → Computers** → *Requests to become official*,
where any instance admin, the submitter included, reviews what changes and
confirms or declines it (`GET /v1/admin/runner-promotions`, `POST
…/{id}/confirm`, `POST …/{id}/decline`). Every step is in the audit log; a
confirm records `selfConfirmed` when the submitter confirmed their own.

Refused: an official runner (`already_official`), a runner with an open
request (`promotion_open`) or a pending device change
(`device_change_pending`), on confirm a name an official runner has
(`name_taken`, rename it in the dialog), and the public edge while another
runner is the edge (`edge_taken`) or while apps run on it (`edge_has_apps`).

Confirming (`RunnerPromotions.confirm` in
`apps/api/src/lib/runner-promotion.ts`) changes the same row: scope
`official`, no org and no owner, the tier and name chosen. The token, device
pin, encryption key, direct address and load settings stay, and so do the
workspaces on it; other organizations can then place workspaces on it as
its tier allows. Its hosting becomes one of:

| Choice | What happens |
| --- | --- |
| **Keep** (default) | Official hosting ([hosting.md](hosting.md#official-hosting)): apps keep running with their addresses, published ports and edge names stay. Kept domains become the instance's; domains given back are removed, so the former org (or owner) can add them to another runner. |
| **Off** | Its apps stop with their data kept and start on another runner next time; "Hosted on" choices pointing at it are cleared; its domains and published ports are removed. |
| **Public edge** | It forwards free subdomains and runs no apps; it takes no workspaces. |

Then the API drops the runner's link with a close code it reconnects on
(`links.drop`, not `disconnect`, whose 4003 tells the runner its token is
rejected): the runner reconnects with the same token and its `welcome` says
`scope: official`. The submitter and the former org's admins (or the owner)
get a notification of what happened to its apps and domains.

## The runner's machine

A runner is pinned to one machine. On its first connection (or enrolment) it
makes an Ed25519 **device key** in its data directory (`device.key`, 0600)
and sends the public half with `sha256(key:machine id)`. The machine id is
the OS's own (`/etc/machine-id`, macOS `IOPlatformUUID`, Windows
`MachineGuid`); only the hash leaves the machine. Every connection then signs
a fresh challenge from the API with the key before the API says `welcome`.

- **Another machine:** a different key, or the same key with a different
  machine id (a data directory copied elsewhere), is held: connected, but
  given no work and no workspaces. The org's admins (instance admins for an
  official runner) are notified, and the Computers page shows "connected from
  another machine" with **Approve this machine** (the runner is pinned to it
  and goes live without reconnecting) and **Reject** (the connection is
  closed with code 4013, the runner stops instead of retrying, and that
  machine is refused from then on; rotate the token too). The runner logs
  `link_pending_approval` while it waits.
- **Reset device** (a runner's Settings): the runner forgets its machine and
  the next one that connects is pinned without asking, as when it was new.
- **Token rotation** keeps the pin: the pin belongs to the runner, not the
  token.
- **Older runners** (before 0.7.0) cannot prove a machine. They still connect
  to a runner that has never been pinned, which then shows "Not pinned", but
  never to a pinned one. Update them to pin them.
- **Compose installs** mount the host's `/etc/machine-id` read-only, so a
  recreated container is still the same machine. Without it the device key
  in the data volume alone identifies the machine.

## A runner's own address (direct)

By default every byte of a terminal or a download crosses the API twice. A
runner can also answer browsers on an https address of its own; terminals
and file downloads then go straight to it, and everything else (documents,
presence, chat) stays on the API, which remains their authority.

1. On the machine: `yard runner direct set --listen 127.0.0.1:7443` behind
   your own reverse proxy or tunnel that terminates https, or
   `--listen 0.0.0.0:443 --cert cert.pem --key key.pem`; then restart the
   runner (`yard runner service restart`). `yard runner doctor` shows the
   listener; `yard runner direct off` stops it.
2. On the Computers page → the runner's **Settings** → **Own address**:
   `https://runner-1.example.com`. The API fetches
   `/.well-known/yard-runner?nonce=…` there and checks the answer is signed
   with the device key the runner is pinned to; only a pinned runner can
   have an address. It checks again every hour.

The browser asks the API for a ticket (`POST /v1/workspaces/{ws}/direct`):
signed by the API for that runner, naming one person, one workspace and one
purpose, good for opening one connection within a minute. It goes in the
WebSocket subprotocol or the `Authorization: Yard-Ticket` header, never in
a URL. The runner checks the signature with the API's key (sent in
`welcome`) and then asks the API once (`direct.authorize`), which marks the
ticket used and checks the person still has access, so a removed member or a
replayed ticket is refused. Only the web app's origins are answered. When
the address does not answer from a browser, that browser uses the relay for
five minutes; the terminal shows "direct" while it is attached directly.

The runner has an inbound port while this is on. It serves nothing without
a ticket except the well-known check, and limits each address to 120
requests a minute. Uploads, screenshots and the live view still go through
the API.

## Hosting

A runner can also run a project's apps behind a proxy of its own and give
each a URL. It is turned on and configured in the runner's settings in Yard
(**Hosting**: on/off, domain, TLS mode, max apps, free subdomain on yrd.sh,
**Use for workspaces**); the design, domains, the edge and limits are in
[hosting.md](hosting.md). Runners from link protocol 3 can host; an older
one shows no hosting until it is updated.

**Needs Docker.** Apps run in containers, behind Traefik (`traefik:v3.4`,
container `yard-proxy-<id>`), which the runner pulls and starts itself. Without
Docker, hosting reports "Docker is not available" with the reason (not on
PATH, no permission on the socket, the daemon not running, a timeout) and
runs nothing. With Docker and a proxy that did not start, it reports that
instead, with the proxy's error (a taken port names the container that holds
it). Either way the runner tries again by itself (after 30 s, then up to
every 5 min) and probes Docker again when an app is started, so a daemon
that comes up late or a port that frees needs no restart.

**Runner in a container, and behind Coolify.** A runner in a container
(runner-compose.yml, or `compose.yml --profile runner`) joins the `yard-proxy-<id>` network and each
project's network itself, because the host's bridge addresses are not its
own. On a machine where another proxy holds 80 and 443 (Coolify's
`coolify-proxy`), set **Listen address** in the runner's Hosting settings (or
`RUNNER_HOSTING_LISTEN`) to a free address and use the edge or that proxy in
front:
[hosting.md](hosting.md#runner-behind-coolify-or-another-proxy).

**Network addresses.** Every Docker network the runner makes (a project's
`yard-net-<project>`, the proxy's, a workspace's `yard-box-<workspace>` and
`yard-ws-<workspace>`) gets a subnet of its own range, not one of Docker's
default pools (about 31 per daemon, after which `docker network create`
fails with "all predefined address pools have been fully subnetted").
`RUNNER_NETWORK_POOL` is the range (default `10.213.0.0/16`) and
`RUNNER_NETWORK_PREFIX` the size of each subnet (default `24`, 20 to 28);
`RUNNER_NETWORK_POOL=docker` passes no `--subnet`, as before. A subnet used by
another Docker network or on one of the host's routes (`/proc/net/route`) is
skipped. Change the range when the machine's LAN or a VPN it does not route
uses it; a wrong value stops the runner at start-up. A project's network is
removed when its last app stops, and the runner sweeps its own project
networks that no app is on (labels `yard.hosting=1`, `yard.runner=<id>` and,
with several orgs, `yard.org`) at start and on the health check, and once more
before giving up when no address is left. The error then says so plainly
("The computer has no network addresses left for this project…"), and the
hosting doctor's `network-pool` check shows how full the range is. Code:
`apps/runner/src/net-pool.ts`.

**Several runners on one server.** Paste the token, start the runner, nothing
else. Each runner has its own proxy, `yard-proxy-<id>`, and network of the
same name; starting one never touches another's.

- **Runner id.** Made once into `<data>/runner-id` and read on every start,
  so moving or renaming the data directory keeps the proxy and its routes.
  `RUNNER_HOSTING_PROXY_NAME` overrides it. A `yard-proxy` of an earlier
  version started from this data directory is adopted (renamed, moved to the
  new network); one from another data directory is left alone.
- **Port and address.** With no `listen` set and 443 taken by something other
  than this runner's proxy, the runner picks the first free port, keeps it in
  `<data>/hosting/listen.json` and binds the Docker bridge gateway
  (`docker network inspect bridge`, typically `172.17.0.1`), which a front
  proxy in a container can reach. Never 0.0.0.0 unless you set `listen`.
- **Healing.** A removed or replaced proxy is set up again on the health
  check and the project networks are re-joined, without restarting apps. A
  container of the proxy's name that another runner owns is never removed.
- **Doctor.** `yard runner hosting doctor` prints the proxy's name, network,
  listen address (with its source), published port from `docker inspect` and
  data directory, what to put in your front proxy (domain and upstream), and
  tests the upstream with a request from a container: any HTTP answer counts,
  a refusal, a timeout or a 5xx fails.

**Behind Coolify/Traefik.** Coolify's Traefik runs in a container, so
`127.0.0.1:8443` gives a 502. Use the bridge address `172.17.0.1:8443`:
allow the port, set the same address as the upstream in the front proxy's
dynamic config, and expect the `tls off` warning. In compose pass the
setting through under `environment:`, or a value set only in Coolify never
reaches the container:

```yaml
environment:
  RUNNER_HOSTING_LISTEN: '${RUNNER_HOSTING_LISTEN:-127.0.0.1:8443}'
```

**What turning it on does:** the runner starts `yard-proxy-<id>` on `listen`
(and `:80` for http-01), writes its routes, serves its own pages on the
`yard-proxy-<id>` network's gateway only (on all addresses of its own container
when it is one), and reports `hosting.state` (proxy, ports, certificate,
Docker and why it does not answer, tunnel, last error). Its domain serves apps only
after **Verify** found `_yard-verify.<domain> TXT "yard-verify=<token>"`.
From runner 0.24.0 a runner can have several domains ("More domains" in its
Hosting settings), each verified the same way; the first is its default, and
a workspace chooses the one its apps are under on its Apps page. The same
version runs apps of a workspace itself, from the workspace's own copy of a
repository, beside the previews of projects.
Turning it off stops the app containers and removes the proxy; volumes stay
until the apps are reset. **Use for workspaces** off makes it a hosting-only
runner that never gets workspaces.

**Settings that stay on the machine** (`config.json` → `hosting`, or the
environment; `yard runner hosting set` changes them, then restart the
runner):

| Variable | `set` flag | Default | Meaning |
| --- | --- | --- | --- |
| `RUNNER_HOSTING_LISTEN` | `--listen <host:port>` | Yard's **Listen address**, else `0.0.0.0:443` | where the proxy listens; wins over the address set in Yard (`--listen yard` drops the saved one) |
| `RUNNER_HOSTING_PROXY_NAME` | — | the id in `<data>/runner-id` | the runner's id in `yard-proxy-<id>` |
| `RUNNER_HOSTING_CERT`, `RUNNER_HOSTING_KEY` | `--cert <file> --key <file>` | — | the certificate for TLS `manual` |
| `RUNNER_HOSTING_ACME_EMAIL` | `--acme-email <email>` | — | the Let's Encrypt account for `http01` / `dns01` |
| `RUNNER_HOSTING_DNS_TOKEN_FILE` | `--dns-token-file <file>` | — | a 0600 file with a Cloudflare API token that may edit the zone's DNS, for `dns01`; mounted read-only into the proxy |
| `RUNNER_HOSTING_WEB_URL` | `--web <url>` | the web app's, from the API | where visitors of `team` apps sign in |
| `RUNNER_HOSTING_TUNNEL_PORT` | `--tunnel-port <port>` | `7481` | the proxy's `tunnel` entrypoint on 127.0.0.1, for the edge tunnel |

The runner writes `<data>/hosting/hosting.json` (the last settings minus the
edge key, and the state) for the CLI:

```sh
yard runner hosting status    # what the runner last reported, and the local settings (JSON)
yard runner hosting doctor    # DNS, the TXT record, Docker, the runner's own view, the proxy image, ports, the clash, the tunnel
yard runner hosting set --listen 0.0.0.0:443 --acme-email ops@example.com
```

The doctor checks that `<domain>` and a random `*.<domain>` resolve to the
same place, that the `_yard-verify` TXT record is there, Docker (with the
reason when it does not answer), what the running runner itself last saw
(its Docker and proxy state, with a warning when that differs from the
doctor's own probe), the proxy image, that 443 (and 80 for http-01) are free
or the proxy's (a container that publishes one is named), the clash with
a direct address, that `dns01` has its token file, the edge tunnel's state
(or, in proxy mode, the certificate the edge pins), and the last error.
`yard runner doctor` includes `hosting: { listen, clash, doctor }`.

**Ports.** The proxy needs `listen` (443 by default) open to the internet
for a domain of its own, and 80 for http-01. A **direct address** and hosting
cannot share a port: with both on 443, `yard runner doctor` and
`yard runner hosting doctor` report the clash; move one
(`yard runner direct set --listen …` or `yard runner hosting set --listen …`).
Putting the direct address behind the same Traefik is not built.

**Tunnel.** With a free subdomain on yrd.sh in tunnel mode (the default) the
runner opens an outbound WebSocket to the edge and serves its apps' edge
names through it: no inbound port and no domain are needed. In proxy mode the
edge connects to the runner's public address instead, and the proxy refuses
edge names without the edge's signature. See [hosting.md](hosting.md#the-public-edge).

**From a hoster.** A machine that ran `yard hoster` moves `hoster.json` into
the runner config on its first start (see
[hosting.md](hosting.md#migration-from-hosters)); `yard hoster …` is an alias
for one release.

## Staying connected

The link is one WebSocket the runner opens. Both ends send a ping every
15–20 seconds, so an idle link always carries traffic and proxies do not
time it out; a runner can sit unused for days and stay online. If nothing
arrives for 60 seconds the runner drops the socket and dials again within a
second (`link_silent`, then `link_closed` and `link_connected` in its log).
After the machine was asleep the runner first asks the API whether the link
survived (`link_woke`) instead of assuming it did not. Workspaces on a
runner that is offline are read-only until it is back; edits made to the
canvas meanwhile are merged when it reconnects. What can still be seen (and
whether the workspace can be moved elsewhere) while it is away depends on
the organization having a storage bucket: see "Storage" in
[deploy.md](deploy.md).

Why a link went away is logged on both ends. The API logs
`runner_link_closed` with the close code, the reason, how long the runner
had been silent and the worst event-loop lag it last reported: `4005` when
it heard nothing for 35 seconds, `4006` when a document write timed out
while the runner was silent as well (a runner that still answers its pings
gets the write again, up to four times, instead of losing its link), `1006`
when the connection just broke. The runner answers pings at once with the
numbers it read last (they are read on a timer of their own), measures how
late its own event loop runs (`event_loop_stalled` for a stall over two
seconds, `loopLagMs` in every pong), and reads a finished check's log two
megabytes per second rather than all at once. A runner whose previous
process died without stopping (its `runner.status.json` is still there)
logs `runner_previous_exit` at startup and says so in its hello, with
whether Docker killed its container for memory and how often it restarted
it. The chat of a turn that was cut off names the cause the API knows (see
[Agents](public/features/agents.md)). Kills for memory seen while the link
is down are kept (the last 50) and reported when it is back.

**One runner per token.** Two processes with the same runner token (the
background service and a `yard runner start` typed in a terminal, or a copy
of `~/.yard` on a second machine) would each replace the other's link and
neither would stay reachable: the old symptom was `link_closed` with
`4009 superseded by a newer connection` about every 30 seconds. Since 0.5.0
a second runner on the same data directory does not start: `yard runner
start` and `yard runner up` say a runner is already running (its pid, whether
it is the background service or one in a terminal, and how to see its status
and logs or stop it) and exit 0. The lock records the process's start time
as well as its pid, so a restarted runner container, whose runner is pid 1
again, takes over the lock its previous run left on the volume instead of
refusing itself (up to 0.7.0 it refused and exited, and
`restart: unless-stopped` started it again every minute). `yard runner up
--service` while the service runs moves the service to the new settings instead (it stops it when
the API URL or token changed, enrols, and installs it again, which restarts
it; if the new token does not work the service is started again on the old
one). When launchd or systemd start the service while a runner in a terminal
holds the machine, the service does not exit (which would have it started
again every few seconds): it logs `runner_waiting` once and takes over when
that runner stops. The same goes for a runner container (its own pid 1) while
another container still runs on the same data directory, as when a redeploy
starts the new container before the old one has stopped: the lock records the
host or container name, the running runner refreshes the file every 10 seconds,
and a lock written elsewhere counts as held until it has gone 30 seconds
without a refresh. The new container logs `runner_waiting` and takes over then,
whether it was started with `yard runner start` or, as in the compose file,
`yard runner up` (up to 0.9.0 `up` refused and exited instead, and
`restart: unless-stopped` started it again in a loop, downloading the runner
every time),
rather than two runners rewriting each other's state files. Since 0.9.2 the
lock also names its runner (the first 16 hex digits of its token's sha256,
rewritten after a token rotation), so a runner whose data directory is held
by a *different* runner, such as a second organization's runner deployed
with the same compose file on the same server, logs `data_dir_taken`
(`yard runner up` prints it) with the fix: its own `RUNNER_DATA_DIR`. A second machine on the same token is refused by the API while the
first one answers (`link_duplicate` in its log, close code 4011); it asks
again every minute and takes over once the first is gone. Give each machine
its own runner from Runners → Register runner.

### Several orgs in one runner process

`yard runner add-org <org-id> <token>` stores another org's token in the
runner's persisted config; `yard runner remove-org <org-id>` removes it and
keeps its data under `<dataDir>/orgs/<org-id>/`. With the service running
both take effect within a few seconds, with no restart: the process opens (or
closes) a session for that org, each with its own link, vault, directory,
POSIX accounts, boxes and hosted apps. `default` is the first org's own name.

- **add-org again** (`planAddOrg` in `orgs.ts`). For an org already listed,
  the CLI checks the new and the saved token with a handshake. Same runner →
  the token is updated (the old hash joins `replacedTokens`). Saved token
  refused (runner removed, token rotated away) → replaced, and
  `orgs/<id>/state/owner.json` is released when another runner claimed it.
  Saved token still working for another runner → only with `--replace` (or a
  yes on the terminal). A refused new token, or no answer, changes nothing.
  `yard connect` on a machine that runs already does the same for every org
  that comes back (`addConnectedOrgs` in `cli/orgs.ts`): one listed already is
  updated through `addOrgCommand`, and one it cannot add is reported while the
  others are still added. It never replaces a saved token that still works
  (`keepWorking`): that org keeps its runner, its `failed` is cleared so it
  reopens, and the new registration is reported as unused. Replacing it would
  leave the org's workspaces (homed on the old runner) and the vault key it
  holds on a runner that never connects again.
- **Failed sessions.** A session refused for good (`onFatal`: token rejected,
  device refused, directory owned by another runner) is saved on its entry as
  `failed: { reason, at, token, owner }` (token hash, owner runner id then).
  `sync()` does not open it again while both are unchanged, so it never
  loops; a new token or `yard runner adopt-data-dir --org <id> --yes` lets it
  open again, and a connection clears `failed`. A `4001` (the handshake broke:
  an API before this fix closed for a ping sent before the device proof) is
  not fatal any more; one saved by an older runner is opened again
  (`stillFailed`). The API answers a ping at any point before the welcome,
  and the runner sends none before it. The open sessions' links are
  in `runner.status.json` (`orgs`), and `yard runner status` lists every org.
- **Owner refusal.** For an added org the refusal names `yard runner add-org
  <id> <token>` and `adopt-data-dir --org <id>`, not `RUNNER_DATA_DIR`.

- **One proxy, one address.** The first org's hosting owns the proxy container
  and the listen address. Other orgs' hosting attach to it: their routes are
  files named `o-<org>--<instance>` in the shared dynamic directory, each org
  has its own forward-auth middleware and its own pages, and the verified
  domains of every org are allowed on the one proxy.
- **Labels.** Boxes and app containers carry `yard.org=<org-id>`; a session
  only ever looks up instances it started itself.
- **Quotas.** Per org: `boxes`, `apps` (counts), `cpu` (cores), `memoryMb`;
  unset means unlimited. From `RUNNER_QUOTA_BOXES`, `_APPS`, `_CPU`,
  `_MEMORY_MB` for the first org, or the org's entry in the persisted config.
  The runner enforces the sum over the org's containers, not only each one: a
  start, or a resize in the workspace settings, that would pass a limit is
  refused with `quota_exceeded`. Used versus limit is in the runner's
  capabilities (`quota`) and in the `runner.quota` event.
- **Layout.** The first start of this version moves the single-org state
  (`state/`, `home/`, `archive/`, `trash/`, `vault.key`) to
  `<dataDir>/orgs/default/`, after copying it to `<dataDir>/backup-pre-orgs/`,
  and removes this runner's own boxes once (their homes moved; they are made
  again on next use). Hosting, the proxy, `config.json`, the lock and the
  runner id stay at the top. **Rollback:** stop the runner, run
  `yard runner org-layout rollback`, start the previous version.

**Not a hard security boundary.** All orgs of one process share one Docker
daemon, one proxy and one listen address. Isolation is by labels, name
prefixes and per-session vaults. That is fine for orgs you run yourself; do not
rely on it for mutually untrusted tenants.
