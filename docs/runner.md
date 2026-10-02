# Runners

A runner is the machine that hosts workspaces: their files, containers, git
worktrees, terminals and agents. The API never runs any of that. You can use
an official runner or register your own on a server, a cloud VM or the PC
under your desk.

A runner **dials out** to the API over one WebSocket. It needs no inbound
port, no public IP and no TLS certificate.

## What a runner does

- Creates one **POSIX user per workspace** (in one POSIX group per
  organization). That user's home directory is the workspace, so `~` is the
  workspace and `~/<container>` is a task.
- Starts one **box** (a Docker container) per workspace and one per task
  container. Boxes run as the workspace's uid.
- Runs git, shells, agent CLIs and anything from a repository **inside a
  box**, never on the host.
- Mirrors workspace files to the organization's bucket using signed URLs it
  gets from the API. It never holds bucket credentials.

## Requirements

| | Minimum |
| --- | --- |
| OS | Linux (Ubuntu/Debian recommended). macOS and WSL2 work in `numeric` mode. |
| Docker | Engine 24 or newer |
| Access | root, for creating users (`host` mode) and starting containers |
| Disk | room for your repositories and their worktrees |
| GPU (optional) | NVIDIA driver + `nvidia-container-toolkit` |

## Install on a Linux server or PC (recommended)

1. In Horus, open **Runners → Register runner** and copy the token.
2. On the machine, from a checkout of this repository:

   ```sh
   sudo ./deploy/install-runner.sh --api https://api.example.com --token <token>
   ```

   The script installs bun if needed, builds the box image, enrols the runner
   and starts it as the `horus-runner` systemd service.

3. Check it: `sudo journalctl -u horus-runner -f`, and the runner turns
   **online** in Horus.

Useful commands:

```sh
horus-runner doctor     # what this machine offers: docker, GPU, posix mode
horus-runner status     # where it is enrolled
horus-runner enroll --api <url> --token <token>
horus-runner start
```

## Install as a container

Use this where you would rather not run the daemon as a host service.

```sh
export HORUS_DATA_DIR=/var/lib/horus
docker build -t horus-box:latest docker/box
docker compose -f docker-compose.runner.yml run --rm runner enroll --api https://api.example.com --token <token>
docker compose -f docker-compose.runner.yml up -d
```

The data directory is mounted at the same path inside the runner container
as on the host. That is required: when the runner asks Docker to bind-mount a
workspace home into a box, the host's Docker daemon resolves the path.

In this setup the runner uses `HORUS_POSIX_MODE=numeric`: it allocates a
distinct uid and gid for each workspace and chowns its home to them, but does
not add entries to the host's `/etc/passwd`. Isolation between workspaces is
the same; you just see numbers instead of names in `ls -l` on the host.

## POSIX modes

| Mode | What happens | Use it for |
| --- | --- | --- |
| `host` | `groupadd` / `useradd` create real accounts; `sudo -iu hws-…` works on the host | servers and PCs, installed as a service |
| `numeric` | uids/gids are allocated and applied with `chown`; no account entries | the container install, macOS, WSL2 |
| `off` | everything stays owned by the current user | automated tests only |

Ids start at gid 61000 and uid 62000, are recorded in
`<dataDir>/state/posix.json`, and are never reused.

Inside a box the workspace account always exists (the runner mounts a small
read-only `passwd` and `group`), so `whoami` prints `hws-…` and `~` expands
to the workspace home.

## Where things live

```
<dataDir>/config.json           enrolment (API URL and token, mode 0600)
<dataDir>/home/hws-<id>/        a workspace (see docs/architecture.md)
<dataDir>/run/<boxId>/          per-box runtime directory, mounted at /run/horus
<dataDir>/state/                uid/gid allocations, sync manifests
<dataDir>/archive/, trash/      archived workspaces, deleted containers
```

`HORUS_DATA_DIR` defaults to `/var/lib/horus`.

## Screenshots and the virtual display

Every box can take pictures of what runs in it, with or without a monitor:

```sh
horus-shot url http://localhost:3000 -o uploads/home.png      # a page, in headless Chromium
horus-shot url http://localhost:3000 --viewport 390x844 --full-page -o uploads/home-phone.png
DISPLAY=$(horus-display) ./my-app &                           # anything that opens a window
horus-shot screen -o uploads/app.png                          # the whole virtual display
```

`horus-shot` prints one line of JSON with the size and any warnings (a blank
page, content wider than the viewport, console errors). Pictures saved under
`uploads/` appear on the canvas. Agents are told about both commands, and
the **Screenshot** button in a container does the same through the API.

`horus-display` starts Xvfb (`:99`, 1920×1080) on first use and prints the
display name.

## GPU and desktop machines

If the machine has an NVIDIA GPU and Docker's `nvidia` runtime
(`nvidia-container-toolkit`), the runner reports it: `horus-runner doctor`
lists it under `gpu`. A workspace can then switch **Use GPU** on, and its
boxes start with `--gpus all`. Changing the setting restarts the workspace's
boxes.

Boxes need the GPU image so programs can render with it while drawing to
the virtual display. `install-runner.sh` builds and selects it on its own
when it finds a GPU; by hand:

```sh
docker build -t horus-box:latest docker/box
docker build -t horus-box:gpu -f docker/box/Dockerfile.gpu docker/box
HORUS_BOX_IMAGE=horus-box:gpu        # in the runner's environment
```

Worked example, in a container's terminal on a GPU runner:

```sh
nvidia-smi                                   # the GPU is visible
export DISPLAY=$(horus-display)
vglrun -d egl glxinfo -B | grep renderer     # OpenGL is rendered by the GPU
# install an engine under ~ (it stays: the home directory is the workspace)
curl -fsSL -o /tmp/godot.zip https://github.com/godotengine/godot/releases/download/4.3-stable/Godot_v4.3-stable_linux.x86_64.zip
unzip -q /tmp/godot.zip -d ~/.local/bin
vglrun -d egl ~/.local/bin/Godot_v4.3-stable_linux.x86_64 --path atlas-game &
horus-shot screen -o uploads/game.png
```

Anything installed under the workspace home (`~/.local`, `~/.cache`)
survives box restarts. Software installed with `apt` does not: boxes run
without root. Put system packages in your own image built `FROM horus-box`.

**Using the machine's own screen.** On a desktop runner you can set
`HORUS_SHARE_HOST_DISPLAY=1`: boxes then mount the host's X socket and open
windows on the real monitor instead of the virtual display. This lets code
in a box read and control everything on that screen, so only use it on a
machine where you are the only person with workspaces.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `HORUS_DATA_DIR` | `/var/lib/horus` | everything the runner owns |
| `HORUS_RUNNER_DRIVER` | `docker` | `process` is test-only and needs `HORUS_UNSAFE_NO_ISOLATION=1` |
| `HORUS_POSIX_MODE` | `host` | see above |
| `HORUS_BOX_IMAGE` | `horus-box:latest` | image for boxes |
| `HORUS_BOX_IDLE_MINUTES` | `30` | stop a box with no terminal, turn or request for this long (0 = never) |
| `HORUS_AGENT_CONCURRENCY` | `4` | agent turns that may run at once |
| `HORUS_SHARE_HOST_DISPLAY` | off | boxes use the machine's X display (see above) |
| `HORUS_TRASH_HOURS` | `24` | how long a deleted container's directory stays in `trash/` (0 = keep) |
| `HORUS_ARCHIVE_DAYS` | `30` | how long an archived workspace's local copy stays in `archive/` (0 = keep) |
| `HORUS_API_URL`, `HORUS_RUNNER_TOKEN` | — | override the saved enrolment |

## Trust model

- **Who can make a runner do things:** only the API, authenticated by the
  runner's token (the API stores a hash of it). A runner serves only the
  workspaces the API has placed on it. Register org runners only with an API
  you trust: whoever controls the API can run code in boxes on your machine.
- **What a box can touch:** the one workspace home, mounted read-write, and
  its run directory. It runs as a non-root uid with every Linux capability
  dropped, `no-new-privileges`, a process limit, and no Docker socket. It has
  ordinary outbound network access.
- **What a box cannot touch:** other workspaces (different uid, home mode
  0700), the runner's own files, the host's Docker.
- **Inside one workspace** all containers share the workspace uid. People
  with edit access to a workspace can open a terminal in any of its
  containers.
- **Secrets:** GitHub tokens are passed to a single git command through its
  environment and are not written to disk. Agent credentials are placed in a
  box's run directory for the duration of a turn and removed afterwards.
- **Paths:** every path the API sends is resolved component by component
  with symlinks checked, so a symlink committed to a repository cannot be
  used to read or write outside the workspace.

The `process` driver has none of these protections. It runs commands as the
runner's own user and exists so the test suite can run without Docker.
