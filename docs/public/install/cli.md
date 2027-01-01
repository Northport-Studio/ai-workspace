---
title: Install the yard CLI
slug: install/cli
description: Install the yard command-line tool on macOS, Linux or Windows, connect it to Yard with one code, and keep it up to date.
section: Install
order: 1
updated: 2026-12-30
covers:
  - apps/api/src/lib/install-scripts.ts
  - apps/api/src/app.ts
  - apps/runner/src/cli/login.ts
  - apps/runner/src/cli/machines.ts
  - apps/runner/src/cli/status.ts
  - apps/web/src/routes/(app)/connect/+page.svelte
  - apps/runner/src/cli/credentials.ts
  - apps/runner/src/cli/api.ts
  - apps/runner/src/update.ts
  - apps/runner/src/cli/connect.ts
  - apps/runner/src/cli.ts
---

`yard` is one command-line tool for two jobs: working with your projects
from a terminal, and turning a computer or server into one of your
organization's machines. Getting it takes three steps: **install** it (the
script asks for nothing), **connect** with `yard connect` (one code
confirmed in the browser), and **choose** there what the machine may do. To
run projects on a machine, see also [Connect a machine](runner.md). Every
command is listed in the [CLI reference](../reference/cli.md).

The CLI is older than some of Yard's names: its commands still say
`runner` and `workspace` (`yard runner up`, `yard workspace list`) where the
app now says machine and project.

The examples use the official Yard, `https://api.useyard.app`, which is also
what `yard` talks to by default. If your organization runs its own Yard,
use its address instead.

## macOS and Linux

Run the install script that the API serves:

```sh
curl -fsSL https://api.useyard.app/install.sh | sh
```

The script downloads the newest build for your system (Intel or ARM),
checks its SHA-256 checksum and puts `yard` in `~/.yard/bin`, or in
`/usr/local/bin` when you run it as root. It needs `curl` and `tar`.

When the folder it installed to is not on your `PATH`, the script asks
whether to add it to your shell's profile, for example `Add ~/.yard/bin to
PATH in ~/.bashrc? (Enter for yes, n for no)`. Enter adds the line once (it
is never added twice); `--yes` adds it without asking. Without a terminal
to ask on and without `--yes` it changes nothing and prints the line
instead:

| Shell | The profile | The line |
| --- | --- | --- |
| bash | `~/.bashrc` (`~/.bash_profile` on macOS) | `export PATH="<folder>:$PATH"` |
| zsh | `~/.zshrc` | The same line |
| fish | (printed only) | `fish_add_path "<folder>"` |
| Any other | `~/.profile` | The `export` line |

When another `yard` comes first on your `PATH` (an older install in
`/usr/local/bin` from a root install, say), the script says so once, with
its version and the `rm` that removes it.

A new profile line reaches new terminals. Run it in the terminal you are in
to use `yard` there straight away. For the default folder it is:

```sh
export PATH="$HOME/.yard/bin:$PATH"
```

Options go after `sh -s --`:

```sh
curl -fsSL https://api.useyard.app/install.sh | sh -s -- --dir ~/bin
```

| Option | What it does |
| --- | --- |
| `--dir <path>` | Where to put `yard`. |
| `--server <url>` | Download from another Yard than the one the script came from (or `YARD_SERVER`). |
| `--data-dir <path>` | Passed on to `yard connect`, for a machine's data directory (or `YARD_DATA_DIR`). |
| `--yes` | Add the folder to `PATH` without asking. |

The script only installs: it asks for no token and no account. It ends
with the next command, `Next: yard connect` (with `--server` when the script
came from another Yard than the official one).

## Windows

In PowerShell:

```sh
irm https://api.useyard.app/install.ps1 | iex
```

This puts `yard.exe` in `%LOCALAPPDATA%\Yard\bin` and adds that folder to
your user `PATH`. New windows pick that up; for the window you are in, the
script prints the line to run (`$env:Path += ";<folder>"`), then
`Next: yard connect`. Set `YARD_DIR` first to install somewhere else, or
`YARD_SERVER` to download from another Yard. Only x64 builds exist. Windows
support is experimental.

From **Git Bash**, `curl -fsSL https://api.useyard.app/install.sh | sh` hands
over to this PowerShell installer by itself. Run the same line again later to
update `yard.exe`, also while Yard is running on the machine: the installer
moves the running file aside and restarts it.

Check the install:

```sh
yard version
```

## Connect

```sh
yard connect
```

`yard connect` shows which Yard it connects to, a short code and a link,
and opens your browser:

```
Server   useyard.app (official · another: yard connect --server yard.example.com)
Code     K7QM-4P2X
Open     https://useyard.app/connect?code=K7QM-4P2X  (opened in your browser)
✓ Confirmed
✓ Terminal   yard commands act as you, Alex Kim <alex@example.com> (key in the keychain)
```

Check that the browser shows the same code, then choose what this machine
may do:

- **Use Yard from its terminal.** Always on: `yard` commands act as you.
- **Run workspaces and agents' commands on it.** Only if you want. Under
  **Who can use it**: **Only me** (your own computer, for your own
  projects), and **Share with** an organization you are an owner or admin
  of. **Allow it in** lets the projects you pick send it remote runs. See
  [Connect a machine](runner.md#connect).

If you refuse in the browser, nothing is connected. The code expires after
15 minutes; run `yard connect` again if it does. `yard login` does the
same as `yard connect`.

Connecting creates a personal API key named after your computer. You can
see and revoke it under **Settings → API keys** (in the **You** group),
like any other [API key](../features/api-keys.md). It may read, write and
manage machines ([scopes](../api.md#scopes)).

| Flag | What it does |
| --- | --- |
| `--server <url>` | The Yard to connect to, only for a self-hosted one. A bare host is fine: `--server yard.example.com`. Without it: `YARD_SERVER`, then the server this machine last connected to, then the official `https://api.useyard.app`. |
| `--no-browser` | Do not open the browser. Open the address it prints yourself, on any device. |
| `--json` | One JSON event per line, for programs (Yard for desktop). |

To see where you stand at any time:

```sh
yard status
```

```
Server   useyard.app (official)
You      Alex Kim <alex@example.com>
Computer not set up on this machine (yard connect, and choose to run workspaces on it)
```

### Add a machine with a code {#machines-add}

An admin can also make a one-time code under **Settings → Machines → Add a
machine**. On the machine, the command it shows adds it to the organization
without a browser:

```sh
yard machines add render-01 --code <code>
```

The code works once, for 15 minutes. See
[Connect a machine](runner.md#add-a-machine).

### Sign in with an existing key

On a server or in CI, where there is no browser, pass a key you created
under **Settings → API keys**, either on standard input or in `YARD_API_KEY`:

```sh
echo "$KEY" | yard login --with-key
```

The key is checked against the API before it is kept.

`YARD_API_KEY` also works without `yard login` at all: when it is set,
every command uses it instead of a saved key.

## Who you are signed in as

```sh
yard whoami
```

This prints your name, email address, the API and the organization commands
use. Add `--json` for the same as JSON.

## Sign out

```sh
yard logout
```

This revokes the key in Yard, so a copy of it left anywhere stops working
too, and removes it from this computer.

## Where the key is kept

The CLI keeps its key in your system's keychain when there is one:

- **macOS:** the login Keychain.
- **Linux desktops:** the desktop's secret store (such as GNOME Keyring),
  through `secret-tool`.

Elsewhere (a server, Windows, a container) the key goes in a file only your
user can read: `credentials.json` in the CLI's config folder. The rest of
what the CLI remembers (which API, which organization) is in `config.json`
beside it. The config folder is:

- `~/.config/yard` on macOS and Linux (`$XDG_CONFIG_HOME/yard` when set);
- `%APPDATA%\yard` on Windows.

| Variable | What it does |
| --- | --- |
| `YARD_CREDENTIAL_STORE=file` | Always use the file, even where there is a keychain. |
| `YARD_CONFIG_DIR` | Use another config folder. |
| `YARD_SERVER` | The Yard to use when `--server` is not given. Without either: the server you last connected to, then `https://api.useyard.app`. |
| `YARD_API_KEY` | A key to use instead of the saved one. |

The CLI keeps one sign-in per server, so you can be connected to several
Yards and pick one with `--server`.

## Updating

Run the install script again. It replaces `yard` with the newest build and
keeps your sign-in:

```sh
curl -fsSL https://api.useyard.app/install.sh | sh
```

On a machine that runs projects, `yard update` does the same and restarts
Yard's services on it; see [Connect a machine](runner.md#updating).

## yard update: the downloaded build does not run on this machine

Before it replaces anything, `yard update` runs the downloaded build once
(`<build> version`). If that does not answer with the new version, nothing
is changed and the message says why: the build's platform (`darwin-arm64`,
`linux-x64`, …), its exit code (132 means the processor lacks an
instruction the build needs) and the first lines it printed. Older builds
only say "does not run on this machine". Run the install
script above to install the newest build without the old `yard`'s help.
With Yard for desktop, **Update Yard here** on its computer screen does the
same ([YRD-UPDATE-002](../troubleshooting/runner-outdated.md)).

## yard: command not found

Your shell looks for commands in the folders listed in `PATH`. The install
script puts `yard` in `~/.yard/bin` and changes `PATH` only when you say
yes, so a new terminal may not find it. Run it once by its full path:

```sh
~/.yard/bin/yard version
```

It prints the version and then the line that adds its folder to `PATH` for
your shell, with the file to put it in: `~/.bashrc` for bash
(`~/.bash_profile` on macOS), `~/.zshrc` for zsh, `fish_add_path` for fish,
and for PowerShell on Windows the command that adds it to your user `Path`.
`yard update` and `yard runner up` print the same line (the setup started
by the install script leaves it to the script). Nothing is printed once the
folder is on `PATH`. `yard runner up` also names another `yard` that comes
first on `PATH`, and its header line shows which `yard` runs.

In a Yard project's terminal `yard`, `yard-canvas`, `yard-shot` and
`yard-display` are always found: they are part of the box. If one is
missing there, the machine's box image is older than its Yard; it is
rebuilt when the machine updates (or with `yard runner setup --rebuild`).

## Next steps

- [Work with projects from a terminal](../reference/cli.md#workspaces).
- Mods, agents, context, search and entities from a terminal: [what the CLI and the app cover](../reference/cli.md#coverage).
- [Connect a machine](runner.md) to run projects on this machine.
