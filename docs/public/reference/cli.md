---
title: CLI reference
slug: reference/cli
description: Every yard command and flag, for signing in, working with workspaces, running a computer and hosting apps on it.
section: Reference
order: 2
updated: 2027-01-02
covers:
  - apps/runner/src/cli.ts
  - apps/runner/src/cli/*.ts
  - apps/runner/src/hosting/index.ts
  - apps/runner/src/hosting/migrate.ts
  - docker/box/yard.ts
  - docker/box/yard-shot.ts
  - docker/box/yard-edit.ts
---

This page lists every `yard` command. To install the CLI and sign in, see
[Install the yard CLI](../install/cli.md); to set up a computer, see
[Connect a computer](../install/runner.md).

`yard help` (or `yard --help`, `yard -h`) prints a summary of the commands.

## General

| Command | What it does |
| --- | --- |
| `yard version` | Print the version. Also `yard --version` and `yard -v`. |
| `yard update` | Install the newest build from the API this machine is connected to as a computer (else `https://api.useyard.app`), and restart every computer service on this machine. |
| `yard update --check` | Only say whether a newer build exists. |
| `yard update --force` | Download, verify and install the newest build even when it is the version already running, then restart the service. Use it to repair an install. With `--check` it only reports. |

When the folder `yard` is installed in is not on your `PATH`, `yard update`,
`yard version` and `yard runner up` end with the line that adds it for your
shell; see ["yard: command not found"](../install/cli.md#yard-command-not-found).
A computer started from a source checkout is not updated this way, with or
without `--force`: update the checkout.

On a machine that only uses the CLI, `yard update` installs the newest
build from `https://api.useyard.app`; you can also [run the install script
again](../install/cli.md#updating).

## Connect and sign-in

| Command | What it does |
| --- | --- |
| `yard connect` | Connect this machine: shows a code to confirm in the browser, where you choose what it may do. Always keeps a personal API key (`read`, `write`, `runners`) so `yard` commands act as you; with **Run workspaces on it**, also sets up the computer (as `yard runner up`). `yard login` and `yard runner connect` are the same command. |
| `yard status` | Which Yard (and whether it is the official one), who you are signed in as, and this machine's computer. Takes `--json`. |
| `yard login --with-key` | Sign in with an existing API key, read from standard input or `YARD_API_KEY` (CI). |
| `yard whoami` | Who you are signed in as, on which server, and the organization in use. |
| `yard logout` | Revoke the CLI's key and forget it on this computer. |

`yard connect` flags:

| Flag | What it does |
| --- | --- |
| `--server <url>` | The Yard to connect to; a bare host is fine (`yard.example.com`). Default: `YARD_SERVER`, then the server this machine last connected to, then `https://api.useyard.app`. |
| `--no-browser` | Print the confirmation address without opening a browser. |
| `--json` | One JSON object per line on stdout: `connect` (`code`, `verifyUrl`, `expiresAt`), `connected` (`runners`, `cliKey`: `keychain`, `file` or null, `server`), the computer's setup events, and `done`. |
| `--add` | Computers only, for a computer already on this machine: serve more organizations. |
| `--no-start` | Save what was confirmed, and leave starting the computer to its service or container. |
| `--mode`, `--service`, `--data-dir`, … | Passed on to the computer's setup ([yard runner up](#yard-runner-up)). |

`yard whoami` takes `--json`.

## Common flags

The commands under Connect and sign-in, Organizations and Workspaces
accept (computer commands take `--server` too):

| Flag | What it does |
| --- | --- |
| `--server <url>` | Which Yard to talk to. Default: `YARD_SERVER`, then the server this machine last connected to (for computer commands: the one the computer is enrolled with), then `https://api.useyard.app`. |
| `--org <slug>` | Which organization to use for this command, instead of the one picked with `yard org use`. |

When you belong to only one organization, it is used without asking.

## Organizations

| Command | What it does |
| --- | --- |
| `yard org list` | Your organizations. The one commands use is marked with `*`. Takes `--json`. |
| `yard org use <slug>` | Make this organization the default for later commands. |

## Workspaces

`yard ws` is short for `yard workspace`. A workspace is named by its slug
in the organization, as `yard workspace list` shows it, or by its id
(`ws_…`).

| Command | What it does |
| --- | --- |
| `yard workspace list` | Workspaces in the organization, with their status and computer. Also plain `yard workspace`. Takes `--json`. |
| `yard workspace status <ws>` | A workspace's status, its computer and your role in it. Takes `--json`. |
| `yard workspace shell <ws>` | Open a shell in the workspace's container, in this terminal. |
| `yard workspace pull <ws> [path]` | Copy a file or folder from the workspace to this computer. Without a path, the whole workspace. |
| `yard workspace push <ws> <local> [path]` | Copy a local file or folder into the workspace, optionally to `path`. |

Flags:

| Flag | Command | What it does |
| --- | --- | --- |
| `--project <slug>` | `shell` | Open the shell in a project's container instead of the workspace's. |
| `--to <dir>` | `pull` | Where to put the files. Default: the current folder. |
| `--json` | `list`, `status` | Print JSON. |

`push` sends text files only; binary files are skipped with a message (upload
them in Yard instead). If a file was changed in the workspace in the
meantime, the changes are merged rather than overwritten. Folders named
`.git` and `node_modules` are skipped.

## Entities {#entity}

`yard entity` reads and changes a workspace's [entities](../features/entities.md):
docs, chats, monitors, projects, tasks and what mods add. Name the workspace
with `--workspace <slug>`; inside a workspace's box, `$YARD_WORKSPACE` is used.
An entity's id is its kind and its own id, such as `monitor:cron_…` or
`stat:ent_…`, as `yard entity list` shows it.

| Command | What it does |
| --- | --- |
| `yard entity list` | Entities newest first: id, state and title. Takes `--kind <kind>`, `--place <key>` (what was put into a place, such as `project:ctr_…`), `--q <words>`, `--limit <n>` and `--json`. |
| `yard entity get <id>` | One entity and each of its components as JSON. Takes `--json`. |
| `yard entity set <id> <Component> <json>` | Set one component, such as `yard entity set stat:ent_… Status '{"state":"done"}'`. Takes `--version <n>`: if the component changed since that version, nothing is written. |
| `yard entity delete <id>` | Delete an entity. |

Docs, chats, monitors, projects and tasks are listed here but changed where
they live, in Yard or with their own command; `set` and `delete` say so.
A component you cannot see (one narrowed to other people) is not shown.

## Search {#search}

`yard search "<words>"` [searches](../features/search.md) the workspace as the
search box in Yard does. Each result is printed with its key (such as
`doc:doc_…` or `file:uploads/…`), its kind and its title. `--kinds doc,task,…`
narrows it, `--limit <n>` sets how many come back, `--cursor <c>` fetches the
next page (the command prints it) and `--json` prints JSON. The keys work in
`yard context` and in `yard agent run --context`.

## Mods and features {#mod}

`yard mod` works with the workspace's [mods](../mods/mods.md), the add-ons
(Jira, Local models, Studio and any mod made or installed here), as its
**Mods** page in Yard does. Name the workspace with `--workspace <slug>`;
inside a workspace's box, `$YARD_WORKSPACE` is used. `--project <slug>` looks
at one project.

| Command | What it does |
| --- | --- |
| `yard mod list` | Every mod you can see here: on or off, id, version, source (By Yard, GitHub, the workspace), and its open drafts and problems. |
| `yard mod reload [--project <slug>]` | Read a project's [`.yard/mods`](../mods/config-files.md#project-mods) again now, or every project's without `--project`. |
| `yard mod show <mod>` | Its version and source, where it is turned on, its open drafts and its problems. |
| `yard mod on\|off <mod>` | Turn it on or off for the workspace. `--for project --project <slug>`, `--for me` or `--for org` turns it on or off there instead. |
| `yard mod run <mod>.<action>` | Run one of its actions. Each `--param key=value` is one input (values that read as JSON are taken as JSON). An action that asks first only runs with `--yes`, which gets a one-time approval for these inputs as you. A failed run exits with 1. |
| `yard mod draft list <mod>` | Changes proposed to it that wait for a person, with the files each changes. |
| `yard mod draft approve\|reject <mod> <draft>` | Approve a draft (it goes live) or reject it. `yard mod draft refine <mod> <draft> --feedback "…"` sends it back with what to change. |
| `yard mod setup <mod>` | Its setup steps, its secrets and whether each is set, and its services and whether each is connected. |
| `yard mod secret set\|unset <mod> <NAME>` | Set a secret from standard input (`printf %s "$KEY" \| yard mod secret set …`) or remove it. `--for me` (the default) or `--for org`. |
| `yard mod connect <mod>` | Opens the mod's setup page in your browser to connect its service: signing in to another service only works in the browser. `--no-browser` prints the address. |
| `yard mod webhooks <mod>` | Its webhooks and where each one sends. |
| `yard mod report <mod>` | Ask Yard what went wrong, with `--run <id>`, `--entity <key>`, `--webhook <id>` or `--note "…"`. |
| `yard mod add <owner/repo>` | Install mods from a GitHub repository. `--ref`, `--mod <folder>` (repeatable) and `--for me\|workspace\|project\|org`. |
| `yard mod remove <mod>` | Remove a mod installed from GitHub. |

`yard mod run checklist.add --param title="…"`, `checklist.toggle` and
`checklist.open` still work: checklists are part of Yard, and these are its
agent tools under their old names.

`yard feature` switches Yard's [features you can turn
off](../features/features.md), as **Settings › Features** does:

| Command | What it does |
| --- | --- |
| `yard feature list [--project <KEY>]` | Insights, Feedback, Preview, Research and Photos, each on or off for the organization, and for the project with `--project`. |
| `yard feature on\|off <insights\|feedback\|preview\|research\|photos>` | Turn one on or off for the organization (org admins). |
| `yard feature on\|off <feature> --project <KEY>` | Turn one on or off for that project only; the project's switch wins over the org's. |

Every command takes `--json`.

## Agents {#agent}

`yard agent` works with the workspace's [agents](../features/agents.md).

| Command | What it does |
| --- | --- |
| `yard agent list` | The agents: name, provider, model, and the tags that say what each is for. |
| `yard agent show <name\|id>` | One agent: its instructions, tags, computer and notes. |
| `yard agent run <name\|id> "<task>"` | Give it a task in your chat, or the project's chat with `--project <slug>`. `--new` starts a new chat (`--title "…"` names it). Each `--context <key>` gives it one thing as context. It prints the chat's address in Yard; follow the reply there. |

## Context {#context}

`yard context` works with [what an agent is given](../context/what-the-ai-gets.md).
Things are named by their keys, as `yard search` prints them. A project keeps
what it was given (its **Context**). A chat is given context with each
message, through `yard agent run --context`.

| Command | What it does |
| --- | --- |
| `yard context list --project <slug>` | What the project was given, and what pulled each one in. |
| `yard context add <key>… --project <slug>` | Give the project things, each with what it depends on. `--path <file>` (repeatable) gives it a file under the workspace's home. |
| `yard context forget <key>… --project <slug>` | Take given things out again. |
| `yard context preview <key>…` | How many tokens an agent would get of them, against its budget: the same figures as the [chips and budget bar](../features/chat.md#context-size) in the composer. Takes `--path`, `--provider` and `--model`. |

## Computers {#computers}

`yard computer list` lists your organizations' [computers](../computers/what-a-computer-is.md)
and your own: online or not, whose, how many workspaces and what each has.
`yard computer show <name|id>` shows one: its system, CPUs, memory, Docker,
graphics card, agent command lines and Git, and what runs on it now. Both
take `--json`. They need an API key with the `runners` scope; `yard connect`
gives the terminal one.

## Machines {#machines}

The commands for your organization's [machines](../computers/another-computer.md):
which computers keep a copy of each project, and which run work.

| Command | What it does |
| --- | --- |
| `yard machines add <name> --code <code>` | Registers this computer with a code from **Settings → Machines → Add a machine**, then starts it with `yard runner up`. The code works once and for 15 minutes. `--region <r>` names where it is, `--host <h>` what it is called on the network, `--server <url>` the Yard it belongs to, `--no-start` only registers it, `--json` prints what came back. The setup token goes to the runner in its environment, never on the command line. |
| `yard machines list` | Every machine, what it keeps (full copy, newest files, on demand, runner only) and its free space. A phone shows as an upload source. Takes `--json`. |
| `yard machines check [name]` | Says what is wrong with each machine, or with one: offline, low on space, or no longer taking copies. Exits 1 when something is wrong. Takes `--json`. |

## Run a command elsewhere {#run}

`yard run [--on <machine|local|remote_box|own_machine>] [--tests] [--fallback local|none] [--max-minutes <n>] [--project <id>] -- <command>…`
runs a command on another machine and streams its output back. With no `--on`, it
follows [`[runs]` in `yard.toml`](yard-toml.md): `--tests` uses `[runs.tests]`, anything else
`default`. A remote run needs the project's container: `--project`, or `$YARD_CONTAINER` inside a box.

- If the machine is a box that is asleep, it prints `Waiting for box: <name>` and waits up to 5 minutes.
  When it does not wake it prints `Box unreachable: <name>` and runs the command here, unless the fallback is `none`, which fails.
- If the run passes `max_minutes` (at most 120), it stops and prints `Over run-minutes`.
- The exit code is the command's.

## Secrets {#secrets}

| Command | What it does |
| --- | --- |
| `yard secrets set <NAME> --project <id>` | Sets a project secret. The value is read from standard input when it is piped (`printf %s "$KEY" \| yard secrets set STRIPE_KEY`), or asked for without echo. It is sealed on this computer with the organization's vault key before it is sent: Yard never sees the value. The value is never an argument, so it does not end up in your shell history. `--visibility owners` (the default) lets only you and the organization's admins see the name; `members` lets everyone in the project. |
| `yard secrets list --project <id>` | The project's secret names, whether each is set and who can see it. Never the values. |

The project defaults to `$YARD_WORKSPACE`. Both need a personal API key: an organization's key may not set secrets.

## What the CLI and the app cover {#coverage}

| Feature | In Yard (web) and its API | `yard` CLI | Yard for desktop |
| --- | --- | --- | --- |
| Workspaces | Workspace pages · `/v1/orgs/{org}/workspaces` | `yard workspace` | **Workspaces** |
| Entities | Pages, Everything · `/v1/workspaces/{ws}/entities` | `yard entity` | Not shown |
| Search | Search box · `/v1/workspaces/{ws}/entities/search` | `yard search` | Not shown |
| Mods | **Mods** · `/v1/workspaces/{ws}/mods` | `yard mod` | Links to each workspace's **Mods** |
| Features | **Settings → Features** · `/v1/orgs/{org}/features` | `yard feature` | Not shown |
| Agents | **Settings → Agents**, chat · `/v1/workspaces/{ws}/agents`, `/v1/chats/{id}/messages` | `yard agent` | Not shown |
| Context | Project **Context**, chat chips · `/v1/containers/{id}/links`, `/v1/workspaces/{ws}/context/preview` | `yard context`, `yard agent run --context` | Not shown |
| Computers | **Settings → Machines** · `/v1/orgs/{org}/runners`, `/v1/me/runners` | `yard computer`, `yard machines` | **This computer**, and a link to **Settings → Machines** |
| This computer's capabilities | **Settings → Machines** · the machine's details | `yard computer show` | **What this computer has** |
| Agent sessions on a computer | Not shown | Not shown | **Agent sessions here** |
| Adding this computer | **Settings → Machines → Add a machine**, the connect page | `yard connect`, `yard machines add` | Setup screen, **Run workspaces on this computer** |

## Computer {#runner}

Commands for running a computer on this machine. The same commands also work
without `runner` (`yard up`, `yard start`, …) and under the older name
`yard-runner`.

| Command | What it does |
| --- | --- |
| `yard runner up` | Prepare this machine, connect the computer and run it. |
| `yard runner setup` | Check Docker and build or pull the workspace image. |
| `yard runner enroll --token <token>` | Connect this machine to Yard with a computer token, without starting it. |
| `yard runner start` | Run the computer in this terminal, with the saved settings. Also logs to `<data-dir>/logs/runner.log`; `--debug` logs every git command with git's own trace. |
| `yard runner status` | The saved settings, whether the computer is running and connected, every organization it serves with its state (`connected`, `connecting`, `failed` and why), and whether a newer build exists (JSON). |
| `yard runner list` | Every computer service on this machine, with its data directory and state. Takes `--json`. |
| `yard runner config show` | The computer's settings and where each one comes from. Takes `--json`. |
| `yard runner config set token\|mode\|api\|data-dir\|home-root <value>` | Change one setting (`home-root`: the folder for new workspaces). The service is restarted and followed until it is online; `--no-restart` only saves it. |
| `yard runner config set debug git\|off` | `git` logs every git command with its timing and git's own trace; `off` stops it. |
| `yard runner config set gpu auto\|off\|"<GPU name>"` | What graphics card this computer says it has: found by itself (`auto`), none, or one named by hand (direct mode only; Docker boxes reach a GPU through Docker's nvidia runtime). |
| `yard runner config set display auto\|on\|off` | Whether this computer says it has a desktop session for programs that open windows. |
| `yard runner config set auto-update on\|off` | Yard for desktop only: install signed updates by themselves when no agent is working (`on`), or only offer them (`off`). Other computers use `RUNNER_AUTO_UPDATE=1`. |
| `yard runner add-org <org-id> <token>` | Let this computer serve another organization too (a **multi computer machine**). It starts within seconds, with no restart. Run again for an organization already added, it checks the new and the saved token with Yard: a rotated token is updated, a removed computer is replaced and its directory released, a computer that still works only with `--replace`. A token Yard refuses, or no answer from Yard, changes nothing. |
| `yard runner remove-org <org-id>` | Stop serving an organization. Its data stays under `<data-dir>/orgs/<org-id>`. |
| `yard runner org-layout rollback` | Restore the state taken before the per-organization data layout. Stop the computer first, then start the previous version. |
| `yard runner layout status [<workspace-id>]` | Which project homes on this computer were moved to the new folder layout (layout v2), from their backups: the state, how many moves, the home and its backup. `--org <id>` for an added organization. |
| `yard runner layout rollback <workspace-id>` | Put one project home back to the old layout from its backup. Stop Yard on this computer first. Then an instance admin tells Yard too (`POST /v1/admin/migrations/orgs/<org>/rollback`), which records it and starts the 30-day wait again. `--org <id>` for an added organization. |
| `yard runner layout prune-backups [--confirm]` | Delete the layout backups of homes moved more than 30 days ago. Without `--confirm` it only lists what it would delete. A backup of a home rolled back, stopped mid-move or without a journal is always kept. Stop Yard first. `--org <id>` for an added organization. |
| `yard runner adopt-data-dir --yes` | Let the next computer to connect claim this data directory, when the computer it belonged to is gone for good. |
| `yard runner adopt-data-dir --org <org-id> --yes` | The same for one added organization's directory, `<data-dir>/orgs/<org-id>`. The running service opens its session again within seconds. |
| `yard runner doctor` | What this machine offers for hosting workspaces: mode, Docker image, GPU and other capabilities, and hosting's listen address and any clash with a direct address (JSON). |
| `yard runner check [--mode docker\|direct]` | What this computer has and lacks to host workspaces: room to work, free disk, Git, the container engine (Docker Desktop, OrbStack, Colima, Rancher Desktop), WSL and virtualization on Windows, the workspace image. Each problem names its error code and guide. Exits 0 when the computer can host workspaces. Takes `--json`. |
| `yard runner install docker\|git\|python\|wsl` | Install what `check` found missing: `winget` on Windows, the Docker Desktop download on a Mac, `get.docker.com` on Linux. Asks first; `--yes` when you agreed already. Takes `--json`. |
| `yard runner config set control ask\|approved\|org` | What Yard may do on this computer without asking you ([local control](../install/desktop.md#control)). Only works on the computer itself. |
| `--json` on `up`, `setup`, `check`, `install` | One JSON object per line on stdout (`step`, `detail`, `progress`, `check`, `install`, `next` with the error code and guide, `done`), never a question; text for people goes to stderr. This is what Yard for desktop reads. |
| `yard runner help` | Print the command summary. Also `yard runner` and `yard runner --help`. |

One computer serves several organizations (`add-org`), so a machine rarely
needs more than one. For several computers on one machine, give each its own
data directory with `--data-dir <path>` on every computer command; each gets its
own service. `up` and `start` never run two computers on one data directory.

### yard runner up

| Flag | What it does |
| --- | --- |
| `--server <url>` | The Yard to connect to, with `--token`. Default: `YARD_SERVER`, then the saved one, then `https://api.useyard.app`. |
| `--token <token>` | The computer's token, from **Settings → Machines** in Yard. Not needed after `yard connect`, which hands it over. |
| `--mode docker` or `--mode direct` | How workspaces run: in a container each (default), or as processes on the machine (discouraged). Saved for later runs. |
| `--home-root <folder>` | The folder for workspaces (default `<data dir>/home`; on Windows in direct mode the first run asks, Enter for `%USERPROFILE%\yard`). Saved for later runs. |
| `--yes` | Skip the confirmation for direct mode. |
| `--service` or `--no-service` | Install and start the background service instead of running in this terminal, or do not. Without either, it asks. |
| `--install-docker` or `--no-install-docker` | Install Docker when it is missing (Linux), or do not. Without either, it asks. |
| `--wait <seconds>` | How long to wait for the service to come online. |
| `--verbose` | Also show the computer's log and what the host commands said. |
| `--rebuild` | Build the workspace image again. |
| `--no-gpu` | Do not build the GPU image. |
| `--insecure` | Allow a plain `http://` API address. |

### yard runner setup

| Flag | What it does |
| --- | --- |
| `--rebuild` | Build the workspace image again even if it exists. |
| `--no-gpu` | Do not build the GPU image. |

### yard runner enroll

| Flag | What it does |
| --- | --- |
| `--server <url>` | The Yard to connect to. Default: `YARD_SERVER`, then the saved one, then `https://api.useyard.app`. |
| `--token <token>` | The computer's token (required). |
| `--insecure` | Allow a plain `http://` API address. |

### yard runner service

The background service: launchd on macOS, systemd on Linux, and on Windows
a Scheduled Task that starts the computer when you sign in (in your desktop
session, so a direct-mode computer can open windows and take screenshots).

| Command | What it does |
| --- | --- |
| `yard runner service install` | Install the service; it starts now and at every login or boot. |
| `yard runner service uninstall` | Remove the service. |
| `yard runner service status` | Whether the service is installed and running, whether it is connected to Yard, and its last log lines. Exits 0 when it runs, 3 when it does not. |
| `yard runner service start` | Start the service. |
| `yard runner service stop` | Stop the service. It starts again at the next login or boot. |
| `yard runner service restart` | Restart the service. |
| `yard runner service logs` | Show the service's log, or a terminal computer's log file when no service is installed. |

Flags:

| Flag | Command | What it does |
| --- | --- | --- |
| `--json` | `status` | Print JSON. |
| `-n <lines>`, `--lines <lines>` | `status`, `logs` | How many log lines to show (default 10 for `status`, 50 for `logs`). |
| `-f`, `--follow` | `logs` | Keep showing new lines as they are written. |

### yard runner direct

Serve terminals and file downloads to browsers on the computer's own https
address. An organization admin then sets the address in the computer's
settings with `PUT /v1/orgs/{org}/runners/{id}/direct` (it is not on **Settings → Machines** yet). Restart the computer after changing this. See
[A computer's own address](../install/runner.md#own-address).

| Command | What it does |
| --- | --- |
| `yard runner direct set --listen <host:port>` | Listen on this address, behind a proxy or tunnel that serves https. |
| `yard runner direct set --listen <host:port> --cert <file> --key <file>` | Listen on this address with your own certificate and key. |
| `yard runner direct off` | Stop serving browsers directly. |

Flags of `direct set`:

| Flag | What it does |
| --- | --- |
| `--listen <host:port>` | Required. For example `127.0.0.1:7443` behind a proxy, or `0.0.0.0:443` with a certificate. |
| `--cert <file>` | A certificate file. Given together with `--key`. |
| `--key <file>` | The certificate's private key file. Given together with `--cert`. |

### yard runner hosting {#hosting}

Hosting runs a project's apps on this computer, behind a proxy on this
machine. It is turned on and configured in the computer's settings in Yard
(domain, TLS mode, max apps, free subdomain on yrd.sh); these commands cover
only the parts that stay on the machine. See [Apps](../features/apps.md).
`yard runner hosting`, `yard runner hosting help` and
`yard runner hosting --help` print a summary.

| Command | What it does |
| --- | --- |
| `yard runner hosting status` | What the computer last reported (domain, TLS, proxy, ports, tunnel) and the settings on this machine (JSON). |
| `yard runner hosting doctor` | Check that `<domain>` and a random `*.<domain>` name resolve to the same place, the `_yard-verify.<domain>` TXT record, Docker (and why it does not answer: not on PATH, no permission on the socket, the daemon not running, a timeout), what the running computer itself last saw of Docker and its proxy (with a warning when that differs from this check), the proxy image, that ports 443 and 80 (for http-01) are free or the proxy's (another container that holds one, such as `coolify-proxy`, is named, with how to move the listen address), a clash with a direct address, the Cloudflare token file for dns-01, the tunnel to the edge (or, in proxy mode, the certificate the edge pins), and the last error. Exits non-zero when something is wrong. |
| `yard hosting doctor [--json] [--apply]` (also `yard runner hosting doctor`) | Read-only diagnosis of hosting behind another proxy: states the deployment mode first, then an ok/warn/fail/skipped checklist, the proposed change as a diff and any manual steps. `--json` prints the report as data. Nothing is changed unless `--apply` is given, and the route is tested again after. See [Hosting behind another proxy](../install/behind-proxy.md). |
| `yard runner hosting set …` | Save the settings that stay on this machine. Restart the computer (`yard runner service restart`) to apply them. |

Flags of `hosting set`:

| Flag | What it does |
| --- | --- |
| `--listen <host:port>` | Where the proxy listens. Wins over **Listen address** in the computer's Hosting settings in Yard; without either, `0.0.0.0:443`. `--listen yard` drops the saved address, so the one set in Yard applies. |
| `--cert <file>` | A certificate file, for TLS `manual`. Given together with `--key`. |
| `--key <file>` | The certificate's private key file. Given together with `--cert`. |
| `--acme-email <email>` | The Let's Encrypt account for TLS `http01` and `dns01`. |
| `--dns-token-file <file>` | For TLS `dns01`: a file (mode 0600) with a Cloudflare API token that may edit the zone's DNS. |
| `--web <url>` | Where visitors of team apps sign in. Default: Yard's web app. |
| `--tunnel-port <port>` | The local port the tunnel to yrd.sh is served on (127.0.0.1). Default: `7481`. |

DNS: `<domain>` and `*.<domain>` point at this machine, and
`_yard-verify.<domain>` has the TXT record shown in the computer's Hosting
settings. With a free subdomain on yrd.sh in tunnel mode, no DNS and no open
port are needed. A direct address and hosting cannot both listen on 443:
move one.

Apps need Docker on the machine. The computer runs Traefik in a container on
the `--listen` address and each app in a container of its own.

### yard hoster

`yard hoster` was the command of a separate hoster daemon. Hosting is now
part of the computer, and `yard hoster` stays for one release as an alias that
prints the new command: `status` and `doctor` run `yard runner hosting
status|doctor`, `start` runs `yard runner start`, and `up` says to set up a
computer and turn on Hosting in its settings. A hoster's settings
(`hoster.json`) move into the computer's settings on its first start.

## Run your own Yard {#server}

`yard server` runs a whole Yard (the API, the web app and the database) on
this machine, from the one executable. See [Your own Yard on a
server](../computers/server.md). `yard server --help` prints every option.

| Flag | What it does |
| --- | --- |
| `--data-dir <dir>` | Where the database, the master key and the computer's files are kept. Default: `~/.yard-server`. |
| `--port <n>` | The web app's port. Default: `8080`. |
| `--api-port <n>` | The API's port. Default: `8787`. |
| `--host <address>` | The address both listen on. Default: `127.0.0.1`, this machine only; `0.0.0.0` for every interface. |
| `--public-url <url>` | The web app's address as people's browsers reach it. Default: `http://localhost:<port>`. |
| `--api-url <url>` | The API's address as browsers and computers reach it. Default: `http://localhost:<api-port>`. |
| `--runner` | Also run a computer here, shared with every organization on this Yard. Needs Docker, or `--runner-mode direct` to run agents as this user without containers. |

The API's environment variables (`DATABASE_URL`, `EMAIL_TRANSPORT`,
`GITHUB_APP_*`, `S3_*`, …) are passed through. Point the desktop app or the
CLI at it with `yard connect --server <api-url>`.

## Yard for desktop's backend {#desktop}

`yard desktop` is started by [Yard for desktop](../install/desktop.md)'s
window: it serves the window's pages and its API on `127.0.0.1` until it is
stopped. You do not run it yourself. Its flags are `--ui <dir>` (the window's
pages), `--port <n>` and `--port-file <file>` (where it writes the port it
chose).

## Inside a Yard box

Every Yard terminal and every agent has a `yard` command of its own. It
needs no sign-in, and it can only reach the workspace it runs in: in a
project's terminal, only that project. It acts as the person whose agent is
running, or who opened the terminal. Everyone in a terminal shares it, and
everything it can do needs edit access to the workspace anyway.

| Command | What it does |
| --- | --- |
| `yard whoami` | Who it acts as, with which role, in which workspace and project. |
| `yard repo list` | The repositories mounted in the workspace, with the status their block on a canvas shows (`ready`, `cloning`, `fetching`, `error`); a failure also says why and when it happened. |
| `yard project list` | The open projects, each project's sub-projects indented under it (`--json` names each one's `parent`). |
| `yard project family` | The project's parent, siblings (its parent's other sub-projects) and sub-projects, with each one's state, branch and what it is about. |
| `yard project create --batch <file.jsonl\|-> [--parent <project>] [--base main]` | Many sub-projects in one call: one JSON object per line, `{"title", "instructions", "repos"?}`. None of them starts; each one's instructions are its spec draft, and each starts from the parent's branch (`--base main`: from the main branch). Under the calling project, or `--parent`. One line in the chat links to the parent's Sub-projects card. At most 100 sub-projects per turn or terminal. |
| `yard project create --title "<title>" [--instructions <file>\|-] [--repo <repo>[@<branch>]]… [--base <branch>] [--attach <path>]… [--parent <project>\|--top-level]` | Create a follow-up project, set up but not started: in a project's box, a [sub-project](../features/projects-and-specs.md#sub-projects) of that project (`--parent` puts it under another, `--top-level` under none). A sub-project's repositories start from the parent's branch (pushed first) while it is not merged. The instructions (a file, or `-` for stdin) are its spec draft: its spec.md holds them from the start, and it starts only when someone sends a message or changes spec.md. Without them the project is empty. Each repository gets a new `yard/…` branch from `<base>`, by default the workspace's main branch of the repository (its default branch unless someone picked another), fetched first, so work merged since is in it; `--repo <repo>@<branch>` works on that existing branch as it is instead. `--repo` defaults to the calling project's repositories, and its linked blocks go with it; `--attach` adds a file (a path relative to `~/workspace`). It prints the new project's name and URL, and the calling project's chat links to it. Needs edit access; at most three top-level projects per turn or terminal, and 100 sub-projects. |
| `yard project message (<project>\|--parent\|--siblings\|--children) (--file <path>\|-) [--no-wake]` | From a project's box: send a message to another open project's agent, or to all of the project's family at once (one message against the limit). Family messages keep to the workspace's setting that lets agents message each other, and show as "From …" with its relation (parent, sibling, sub-project). It appears in that project's chat, marked "From <project>" with a link back, and starts its agent on it (after its current turn when it is busy). `--no-wake` only delivers it; a project not started yet only gets it, and is not started by it; the message also goes on that project's canvas as a note, so its agent reads it in full when it starts. A turn that was itself started by a project message can answer, but its messages never wake the other agent. The sending chat gets a "Message sent to …" line. Needs edit access; at most ten per turn or terminal. |
| `yard comments list [--all]` | From a project's box: the comments people left on lines of the project's diff (its Changes tab). Each thread with its id, repository, `path:line` and side, the line as it read, whether it is outdated (the diff no longer has that line as it read), whether and when it was sent to the agent, and who said what. Only open threads; `--all` lists resolved ones too. |
| `yard comments resolve <thread> [--note "<what was done>"]` | From a project's box: resolve one of its diff threads once it is addressed. `--note` answers in the thread first. From an agent's turn the thread is resolved by that agent ("Resolved by Claude Code"), and the note is the agent's comment; from a terminal, by you. The Changes tab updates at once and the thread's notifications settle, as with **Resolve** there. Needs edit access. |
| `yard comments reply <thread> "<text>"` | From a project's box: answer in one of its diff threads without resolving it; an answer opens a resolved thread again, and the others in the thread are told. Needs edit access. |
| `yard item show <KEY-n>` | An item of the org you may open (by its key, or a bare number in the box's project): its status and its description, with the version it is at and who saved it. |
| `yard item create "<title>" [--file <md>\|-] [--start]` | Make a task in the chat's project, with the file as its description, and attach this chat to it. It is assigned to the person the agent works for. With `--start` an agent starts on it. |
| `yard item attach <KEY-n>` | Make this chat the chat of a task that exists. See [attach a chat to work](../features/chat.md#attach). |
| `yard automation create "<title>"` | Make an empty draft automation, off, attached to this chat, and print the folder to write its `flow.yaml` in. A person turns it on. |
| `yard item describe <KEY-n> (--file <md>\|-) [--base <version>]` | Save a new version of the item's description (the Markdown at the top of its page); earlier versions are kept. With `--base`, refused when someone saved a newer version since: read it again with `yard item show`. The same text again saves nothing. Needs edit access. See [Items](../features/items.md#the-description). |
| `yard chat list` | The chats you may write to: id, what each is about, status. |
| `yard chat message <chat\|canvas:<id>\|doc:<id>\|project:<slug>> (--file <path>\|-) [--no-wake]` | Send a message to another chat of the workspace (a doc's, a canvas's or a project's). It is shown there as from this chat and starts that chat's agent on it; `--no-wake` only delivers it. |
| `yard goal …` | Removed: every `yard goal` command answers "Goals were removed from Yard". |
| `yard crew run <rule> "<task>" [--agent <name>] [--role <role>] [--wait] [--key <key>]`, `yard crew status`, `yard crew cancel` | Hand part of the work to a crew rule: a child chat that gets only its task, within the workspace's limits. |
| `yard agent call <agent> --task <file>\|- [--computer <name>\|any] [--wait [--timeout <s>]] [--key <key>]`, `yard agent list` | Have one of the workspace's agents do a task, by name: a child chat of this one under its name, whose end wakes the caller. An agent that runs on another computer works there through `yard remote run`; `no_computer` when none that fits is online. Needs runner 0.59.0. See [Agents](../features/agents.md#lead) and [Agents calling agents](../projects/agents-calling-agents.md). |
| `yard doc create "<title>" [--file <page.md>\|-]` | Make a [doc](../features/docs.md) in the project's Docs, with the page in the Markdown file (or stdin); a first `# heading` that repeats the title is left out. It prints the doc's id, its file and the link to put in a reply, `[[doc:<id>]](Title)`. Works in any chat and in a terminal. Needs edit access; at most 20 per turn or terminal. |
| `yard doc edit <doc> --after <file>\|- [--before <file>]` | From an agent's turn: change a doc, by its id or title. The text of `--before` becomes the text of `--after`; without `--before` it is added. Applied at once (with Undo) when the person asked for it in the doc's chat or named the doc, otherwise proposed for someone to accept. |
| `yard context [show]`, `yard context add <path>…` | From a project's box: `yard context` (or `show`) lists what the project was given as context, each thing with its files here and what pulled it in. `add` links files of the workspace home into the project as the things they are, with what they depend on: a doc's file (as `.yard/docs.json` lists it), `canvas/<note>.md`, `prototypes/<slug>/…`, `uploads/…` (a leading `./`, `~/workspace/` or `~/` is dropped; other paths are refused). It prints what was added, or "Nothing new" when it is there already. `add` needs edit access. See [Drag in context](../context/drag-in.md#from-a-terminal). |
| `yard mod list` | The mods on here, their kinds and the actions you may call; an action that writes is marked as asking first. |
| `yard mod show <mod>` | A mod's files and problems. |
| `yard mod run <action> [--param k=v]…` | Run a mod's action. One that writes waits for a person. |
| `yard mod draft <mod> [<dir>] --summary "<what changed>"` | Propose a mod's folder as a draft. A person approves, refines or rejects it on the mod's page; until then it is not live. See [Change a mod, approve or reject](../mods/drafts.md). |
| `yard mod add <owner/repo> [--ref <ref>] [--mod <path>]… [--for me\|workspace\|org]` | Install a repository's mods (all, or those named) and what they need, for you (the default), the workspace or the organization. `.yard/mods.lock` follows, when the workspace has a repository. See [Add a mod from GitHub](../mods/from-github.md). |
| `yard mod update <mod>` | A GitHub mod's newer version, as a draft a person approves. |
| `yard mod remove <mod>` | Remove a mod installed from GitHub. |
| `yard mod check <mod> [<dir>]` | Run the checks publishing runs, on a mod's folder. |
| `yard mod publish <mod> [--repo owner/name] [--path <folder>] [--version x.y.z] [--changelog "…"] [--yes]` | Show the version, changelog and checks. With `--yes` it commits, tags `<id>-v<version>` and makes a release. See [Publish your mod](../mods/publish.md). |
| `yard preview [<port>]` | The ports something in this project's box listens on, each with its private address, or the address of one port. People who can see the project open it signed in to Yard; a dev server on `127.0.0.1` works too, hot reload included. |
| `yard preview publish <port> [--public] [--label <name>] [--domain <domain>] [--until process\|box\|manual]`, `yard preview unpublish <port>` | Give a port an address of its own on this box's computer, for the team or, with `--public`, for anyone, or take it away. Agents do this only when a person asks. |
| `yard project note (<project>\|--parent\|--siblings\|--children) --title "<title>" (--file <path>\|-)` | From a project's box: put a Markdown note on another open project's canvas (or on each of its family's), ending with a line naming the sending project. It appears as `canvas/<name>.md` in that project, placed where it covers nothing; nothing is posted in its chat. Needs edit access; at most ten per turn or terminal. |
| `yard worktree list [--project <name>]` | A project's checkouts: repository, worktree or read-only, branch. |
| `yard worktree add <repo> [--base <branch>] [--readonly] [--project <name>]` | Check a repository out in the project as a worktree on its branch, or make a read-only checkout writable. With `--base`, a repository the project does not have yet starts from that branch instead of the workspace's, and its pull request goes into it. Yard's Git view, Git panel and agents see it at once. |
| `yard worktree fetch [<repo>] [--project <name>]` | Refresh `origin/*` in a project's checkouts (one, or all of them) and print how far each is ahead of and behind its base. Yard fetches with the GitHub App's read-only access, so it works without a token in the box. |
| `yard git push [--project <name>]` | From your own terminal: Yard pushes the project's branches with your GitHub connection (the shell itself can only read). Refused in an agent's turn and for viewers. |
| `yard app list` | The project's apps: state, hosted URLs, and "not on this branch"; under the table, each app's device links (or that they start with the apps) and a warning for a `link` address listed in certificate logs. |
| `yard app links <repo>/<app> [--qr]` | An app's device links, such as a development build's deep link, once it and the apps they name run. `--qr` draws each as a QR code in the terminal, to scan with a phone. |
| `yard app start\|stop\|restart [<repo>/<app>\|--all]` | Start (with what it depends on), stop, or restart one app, or all of them. |
| `yard app reset [<repo>/<app>\|--all] [--keep-data]` | Remove an app's container, image and logs; its data too, unless `--keep-data`. |
| `yard app logs <repo>/<app> [--tail 200] [--follow]` | The build and run log. |
| `yard app db tables\|rows\|query <repo>/<app> …` | A database app's tables, a page of rows (`<table> [--limit] [--offset]`), or a read-only query. |
| `yard app env <repo>/<app>` | Every variable the app runs with: its value (a secret's is masked), where it comes from (set by Yard, a database, a link to another app, the app's config, or an env value of the workspace or the project) and whether it needs a value or links to an app that is not there. |
| `yard app config show [<repo>]` | The resolved app configs, with the layer each comes from. In the workspace's box (no project): the workspace's apps over the org defaults, which is what every project sees. |
| `yard app config set <repo> <file.json>` | Save an app for this project only (`{ "name", "spec" }`, or `{ "apps": [...] }`); people promote it. Agents propose apps as chat cards instead, and use this only when asked. |
| `yard app ticket <url>` | A short-lived `x-yard-ticket` header that opens one of the project's team apps (`yard-shot` uses it by itself). |
| `yard criteria [--project <name>]` | The spec's acceptance criteria, numbered, with a tick on the ticked ones and the commits each stored tick was verified on; the `Open:` reason under an open one; each one's priority, area and tags when the spec has them (`(must · Behaviour · #e2e)`); the count, with the open must-haves (only they hold up the merge); and the last `yard check`. `--json` gives each item's `priority`, `area` and `tags`. |
| `yard criteria tick <n> [--note "<how>"]` | Tick criterion `n` in spec.md. Yard keeps the tick with the `HEAD` of each worktree in the project's directory (and the note), so it survives the computer losing its copy of spec.md, and the project's counts change at once. |
| `yard criteria open <n> "<reason>"` | Untick criterion `n` and put the reason under it (`- Open: …`). A tick Yard kept for it no longer holds. |
| `yard spec status [--project <name>]` | The project's state (`Draft`, `Working`, `Done`) and how many criteria are ticked, e.g. `Draft · 5/5 criteria ticked`, with `(done when this turn ends)` when an agent asked for Done, or `(a draft again when this turn ends)`. `--json` prints `{ ok, data: { status, label, criteria, pending } }`. |
| `yard spec status done [--project <name>]` | Mark the project done. Refused while criteria that hold the merge are open (every open one, or the open must-haves of a spec that ranks its criteria) and nobody accepted them as is (it names them), while the project is set up or its spec written, and for a member who can only read the workspace. From an agent's turn it is applied when that turn ends without an error, a stop or a question, and no worktree is removed. From a person's terminal it is **Mark done**, at once. |
| `yard spec status draft [--project <name>]` | From an agent's turn that wrote a plan for work not done yet (a project started without a spec, after prototypes): the project is a Draft again when that turn ends without an error or a stop, so a person reviews the plan and presses **Start work**. Refused outside an agent's turn (people use **Back to draft**), while the project is set up, and while one of its pull requests is open. |
| `yard check -- <command…>` | Run a check (`yard check -- bun run check`), print its output as it comes, and keep its exit code, duration, the last 4 kB of its output and the worktrees' commits in Yard. It exits with the command's own exit code. One argument after `--` is run by the shell. |
| `yard tests config show <repo>` | How Yard runs the repository's tests: the commands, their output formats and the setup, with the latest baseline. |
| `yard tests config set <repo> <file.json>` | Set them for the workspace (`{ "setup", "commands": [{ "name", "run", "format", "timeoutMin" }] }`). See [Test baselines](../features/test-baselines.md#config). |
| `yard tests baseline <repo>` | Take the baseline at the head of the workspace's branch now and list what fails there. Exits non-zero when no baseline could be taken. |
| `yard tests compare <repo> [--cached] [--for "<criterion>"]` | Run the checkout's tests and sort the failures into new, also failing on main, and fixed; waits up to 30 minutes. Exits non-zero on new failures or a command with no result. `--for` marks that spec criterion blocked by the base branch when only the base's failures remain. |
| `yard tests base <repo> [--setup "<install>"] [-- <command…>]` | Run your last failing `yard run` in that repository (or the last run of the command after `--`) again at the head of the base branch, in the same directory, and list which of its failures fail there too and which are new. The result is kept with the run. `--setup` installs the dependencies first when the repository has no test config (`--setup true` when it needs none). Exits non-zero on new failures or when the base run has no result. |
| `yard run [--timeout <minutes>] [--memory [<size>]] -- <command…>` | Run a slow command (tests above all) with its output kept for Yard, so the project shows how far the run is: tests done of the total and the failing ones by name. The output and the exit code stay the command's. `$YARD_TEST_PROGRESS` names a file the command may write its own progress to. See [Test progress](../features/test-progress.md). |
| `yard run [--memory [<size>]] -- <command…>` | Run a command, with its container's memory limit raised to `<size>` (`8g`, `6144m`; by default the workspace's **Check runs may use up to**) while it runs, when the workspace allows it and the computer has room. The command always runs; `yard run` ends with its exit code. See [agents](../features/agents.md#when-a-command-runs-out-of-memory). |
| `yard feedback ["<title>"] --details "<text>" [--area environment]` | Tell the people who build Yard what this environment lacks, with the computer's details, as sent by an agent on behalf of the person whose turn it is. Only when the organization turned on **Let agents send feedback about the environment to Yard**; at most five per turn. See [feedback](../features/feedback.md#agents-sending-it-themselves). |
| `yard feedback connect` | This workspace's feedback form, for connecting an app to its [Feedback inbox](../features/feedback-inbox.md#connect-your-app): published or a draft (or none yet), the address the app's server posts entries to (`YARD_FEEDBACK_URL`), whether it asks for an email address, and the fields an entry takes. Reads only. |
| `yard flow list` | The workspace's [flows](../features/monitors.md): health, schedule, step count and last run. |
| `yard flow show <flw_…>` | A flow's steps and its last run, step by step, with why a failing step failed. |
| `yard flow create <file.json> [--draft] [--source <repo>:<path>]…` | Create a flow from `{ "name", "steps": […], "schedule", "active", "environmentId" }` (the environment by name or id). Prints its id and the commands to run it and put it on the canvas. `--draft` makes a [draft](../features/automations.md#make-one) with its block in the workspace's docs, connected to its repositories; in a project's box it is always a draft of the project. `--source` (repeatable) records a [file it was written from](../features/automations.md#make-one). Needs edit access. |
| `yard flow update <flw_…> <file.json> [--source <repo>:<path>]…` | Change the fields the file holds. New steps mark the flow's linked files as checked; `--source` links more. Needs edit access. |
| `yard flow run <flw_…> [--env <name>]` | Run it now on the workspace's computer and print each step: status, response code and time, and for a failing step its error, failed assertions and the start of the body. Exits non-zero unless it passed. Recorded as an `agent` run from an agent's turn. Needs edit access. |
| `yard flow runs <flw_…>` | Its recent runs. |
| `yard cron list\|show <cmon_…>\|create <file.json>` | [Cron monitors](../features/automations.md#the-list) (automations now): their status, one with its ping URL and executions, or a new one from `{ "name", "schedule", "graceSeconds", "maxRuntimeSeconds" }`. `create` takes `--draft` and `--source` like `yard flow create`; a draft gets its ping URL when it is turned on. |
| `yard env list` | Monitor environments and their variables; a secret shows only that it is set. |
| `yard env set <environment> <NAME> [<value>\|-] [--secret] [--create]` | Set a variable (`-` reads the value from stdin, so a secret never appears in the command line); `--create` makes the environment, with `--draft` and `--source` like `yard flow create`. A secret's value is never shown again. Without a value the variable is only named, for a person to fill in (draft environments only), and a secret of a draft is always only named. Needs edit access. |
| `yard insight list` | The connected databases and the stats on the workspace's canvases. Not available in a project. |
| `yard insight tables [--source <name>] [--refresh]` | A connected database's tables and columns: names, types and which columns only people see the values of. No value is read. Tables never read before (or with `--refresh`) are read from the database first, which needs edit access; tables turned off for agents are only counted. Not available in a project. |
| `yard insight add "<question>" [--source <name>] [--viz stat\|table\|line\|bar]` | Puts a stat in the workspace's docs (in a project's box, the project's). The stat's own agent writes one read-only query; a person approves it before it runs. A database whose tables were never read is read first. Needs edit access. |
| `yard insight ask --sql "<query>"\|- --title "<title>" [--viz …] [--value <col>] [--x <col>] [--y <col>,…]` | In a stat's own chat: hands in the query for the stat's question (`-` reads it from stdin). It is kept as a proposal and does not run until a person approves it on the block. |
| `yard incident list\|show <inc_…>` | Incidents of the workspace's [status pages](../features/status-pages.md), or one with its updates and postmortem. |
| `yard incident update <inc_…> <status> "<text>"` | Post an update (`investigating`, `identified`, `monitoring`, `resolved`); a published incident's subscribers are emailed. Needs edit access. |
| `yard incident postmortem <inc_…> [--brief]` | Draft a postmortem (or a brief) from the incident's evidence with your own agent account. Claims that cite no evidence are dropped; a person reviews and applies the draft in the app, and it is never published by this. Needs edit access. |
| `yard edit [--file <path>]` | Checked edits to many files in one call. Blocks come on stdin (or in `<path>`): a line `<<<<edit <path>`, the old text, `====edit`, the new text, `>>>>edit`. Text is literal. Without `--all` the old text must match exactly once; with `--all` (the path may then be a glob, which skips `.git` and `node_modules`) every match is replaced and there must be at least one. Nothing is written unless every block matches: it then prints one line per file (`a.ts: 2 edits, +3 -1`), else what did not match, with exit code 1. Works without a session; `yard edit --help` prints the format. |
| `yard pg start\|url\|reset\|stop` | A PostgreSQL server of this box's own, as your user, on 127.0.0.1 only: `start` prints its `DATABASE_URL` (`postgres://yard@127.0.0.1:<port>/yard`), `url` prints it again, `reset` empties the database, `stop` stops it. Its data is kept in `~/.cache/yard/pg/<box>`; it belongs to the box, not to the agent turn that started it (the turn does not wait on it, and the next turn does not stop it), and it stops with the box. |
| `yard redis start\|url\|reset\|stop` | A Redis server of this box's own, as your user, on 127.0.0.1 only: `start` prints its `REDIS_URL` (`redis://127.0.0.1:<port>/0`), `url` prints it again, `reset` empties it (`FLUSHALL`), `stop` stops it. Its data is kept in `~/.cache/yard/redis/<box>`; like `yard pg`, it belongs to the box, not to the turn, and it stops with the box. |
| `yard needs set desktop\|machine [--os windows\|macos\|linux] [--real-screen] [--gpu] [--kvm] --why "<text>"`, `yard needs show` | What a project needs from a machine its box is not. It is saved on the project and a card in its chat lets a person pick one of the organization's computers to run its checks on (Remote runs in the computer guide). |
| `yard remote runners\|run [--timeout <min>] -- <command…>\|status [<run>]\|cancel <run>` | `runners` lists the computers a project can use (`yard computers` is an alias). `run` runs a command on the computer picked for the project, against its worktrees as they are now (uncommitted changes too). The log streams back and the exit code is yard's; what the command writes to `$YARD_OUT` comes back under `.yard/remote/<run>/`, PNGs also under `.yard/screenshots/`. 30 minutes by default, at most 120. See [Work on another computer](../projects/another-computer.md). |
| `yard computers` | The same as `yard remote runners` (`yard remote computers` too): the organization's computers this project can use, with their state (confirmed, should work, fits but not allowed here yet, does not match), whether each is online, its platform and a note. `*` marks the one picked for this project's remote runs. |
| `yard android setup\|start\|shot -o <file.png>\|install-expo-go [--sdk <n>]\|stop` | An Android emulator in this box, to look at a React Native or Expo app's screens. `setup` downloads a JDK, the Android command-line tools, the emulator and an Android 14 system image into `~/.cache/yard/android` (a few GB, once per workspace; run again, it downloads nothing). `start` boots an emulator on the virtual display and waits for it; it needs `/dev/kvm`, which a box has only when **Android emulator (KVM)** is on in the workspace's Computer settings, on a computer whose machine has KVM, and otherwise it refuses at once. `shot` saves a picture of its screen, `install-expo-go` installs the Expo Go that matches the app's `expo` version (then `npx expo start --android`), `stop` stops it. |

`--project` is only needed in the workspace's own terminal. In a project it is
always that project. `--json` prints the answer as one line of JSON. A person
adds new repositories to the workspace in Yard: the box cannot.

Next to `yard`, `yard-shot` takes screenshots: `yard-shot url <url>` (http
and https only), `yard-shot file <file.html>` and `yard-shot dir <folder>
[--path /page.html]` (a local file or folder, served on 127.0.0.1 inside the
box for the picture), and `yard-shot screen` (the virtual display; on a
Windows computer in direct mode the PC's desktop, `--monitor <n>` one monitor
and `--window "<part of the title>"` one window); each with `-o <file.png>`.

Agents are asked to tick each criterion with `yard criteria tick` as soon as
it is verified, and to run the checks that verify it with `yard check`, so
the project's page shows which commit each tick and the last check were on.
Ticking a box in spec.md by hand still counts. When every criterion is ticked
and the work is committed, they run `yard spec status done`, so a project
worked on through chat does not stay a Draft.

When you ask a project's agent for a follow-up round (for example after its
pull request was merged), it creates the new project itself with
`yard project create` and says what it created. The new project waits for you,
with the agent's instructions already in its spec.md: its agent writes the
full spec once you open it and send a message or edit spec.md. Agents cannot start it, push, or open pull requests for it.

A project's agent can also hand work to another open project, or coordinate
work that overlaps, with `yard project message` (a hand-over or a question,
which wakes that project's agent) and `yard project note` (material to keep,
on its canvas). Both work while the other project's session is not running.

A project's agent works through the comments people leave on lines of its
diff with `yard comments list`, and resolves what it addressed with
`yard comments resolve <thread> --note "<what was done>"`. These see only the
box's own project's comments, and do not work in the workspace's box.

## Environment variables

| Variable | Used by | What it does |
| --- | --- | --- |
| `YARD_SERVER` | every command, the install scripts | The Yard to use when `--server` is not given. Without either: the server this machine last connected to, then `https://api.useyard.app`. A computer in a container from runner-compose.yml before version 5 reads `RUNNER_API_URL`, its older name, after it. |
| `YARD_API_KEY` | sign-in, org, workspace | An API key to use instead of the saved one; also read by `yard login --with-key`. |
| `YARD_CONFIG_DIR` | sign-in, org, workspace | Where the CLI keeps its settings. |
| `YARD_CREDENTIAL_STORE` | `yard connect`, `yard login` | `file`: keep the key in a file even where there is a keychain. |
| `RUNNER_TOKEN` | computer | Connect the computer from its environment instead of saved settings. |
| `RUNNER_DATA_DIR` | computer | Where the computer keeps its data. With the compose file: unset, or a folder inside `/var/lib/yard` ([Several computers on one server](../install/runner.md#several-compose-runners)). |
| `RUNNER_HOSTING_LISTEN`, `RUNNER_HOSTING_CERT`, `RUNNER_HOSTING_KEY`, `RUNNER_HOSTING_ACME_EMAIL`, `RUNNER_HOSTING_DNS_TOKEN_FILE`, `RUNNER_HOSTING_WEB_URL`, `RUNNER_HOSTING_TUNNEL_PORT` | computer | The same as the flags of `yard runner hosting set`; they win over the saved ones. `RUNNER_HOSTING_LISTEN` also wins over **Listen address** in the computer's Hosting settings in Yard. |

The computer reads more settings from its environment; see
[Connect a computer](../install/runner.md#settings).
