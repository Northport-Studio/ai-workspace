# Self-hosting Yard

Yard is beta software. There are no plans, seats or limits, on the hosted
Yard at useyard.app or on an instance you run yourself.

There is one deploy path, in two sizes, and the hosted Yard as a third
option:

| Way | What runs where | For |
| --- | --- | --- |
| Small install: `yard server instance` | API, web app and database (PGlite) in one process from the `yard` executable; optionally a runner next to it | one person or a small team on one machine |
| Team install: compose | API, web server and Postgres as containers ([compose.yml](../compose.yml) with the `server` profile, [deploy.md](deploy.md)) | a team server with a domain and TLS |
| Your own runner, hosted Yard | only the runner on your machine; accounts and data on useyard.app | when you do not want to run a server |

Both sizes run the same API and web app from the same release; `yard server instance`
also takes a `postgres://` `DATABASE_URL` when you outgrow PGlite.

## `yard server instance`

The `yard` executable (from the release archives, or the desktop app) holds
the runner, the API, the web app and the database migrations. On one machine:

```sh
./yard server instance --runner
```

Then open <http://localhost:8080>, create an account, and make yourself the
instance admin at `/admin` (on a localhost address the first person to press
**Become admin** gets it). `--runner` also starts a runner on this machine,
registered as an official runner, so every organization on the instance can
put workspaces there: it needs Docker, or `--runner-mode direct` to run agents
as your own user without containers (no isolation; see
[runner.md](runner.md)).

| Option | Default | Meaning |
| --- | --- | --- |
| `--data-dir` | `~/.yard-server` (`/var/lib/yard-server` as root) | database, master key, migrations, the runner's files |
| `--port` / `--api-port` | 8080 / 8787 | the web app's and the API's ports |
| `--host` | `127.0.0.1` | the address both listen on; `0.0.0.0` for every interface |
| `--public-url` | `http://localhost:<port>` | the web app as browsers reach it |
| `--api-url` | `http://localhost:<api-port>` | the API as browsers and runners reach it |
| `--runner`, `--runner-mode` | off, `docker` | run a runner here too |

What it sets for the API, unless you set it yourself in the environment:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `pglite://<data-dir>/db`: Postgres in-process (PGlite). Set a `postgres://` URL to use a server instead |
| `MASTER_KEY_PATH` | `<data-dir>/master.key`, created once (0600). Back it up with the database: stored secrets cannot be read without it |
| `PUBLIC_WEB_URL`, `WEB_ORIGINS`, `PUBLIC_API_URL` | from `--public-url` and `--api-url` |
| `IGNORE_INITIAL_ADMIN` | `1` (only has effect on a localhost address) |
| `EMAIL_VERIFICATION` | `0` unless `EMAIL_TRANSPORT` is set: accounts are verified without a code, since no email is sent |

Every other variable of the API (`EMAIL_*`, `GITHUB_APP_*`, `S3_*`, …) is
passed through; [deploy.md](deploy.md) lists them. Connecting GitHub
repositories needs your own GitHub App ([github-app.md](github-app.md)).

Behind a reverse proxy with TLS, give the public addresses:

```sh
./yard server instance --host 0.0.0.0 --public-url https://yard.example.com --api-url https://api.yard.example.com
```

`yard server instance` runs in the foreground; keep it running with your service
manager (a systemd unit running the same command, for instance). Back up the
data folder while it is stopped.

From a checkout, `bun run build:web && bun apps/server/src/cli.ts server`
does the same with the files of the checkout.

### How it is built

`bun run release build runner` (scripts/release/runner.ts) builds the web app
into `dist/web` (when it is missing, or with `--rebuild-web`) and packs it with `apps/api/drizzle` into
one gzipped bundle embedded in the executable. `yard server instance`
([apps/server/src/cli/instance.ts](../apps/server/src/cli/instance.ts)) serves the
web files from memory, unpacks the migrations into the data folder at every
start, and gives PGlite its WebAssembly from the executable
([apps/api/src/db/pglite-embedded.ts](../apps/api/src/db/pglite-embedded.ts)).

## Pointing clients at your instance

- **Desktop app:** Help & logs → **Server** (or **Advanced** on the sign-in
  screen): the hosted Yard (the default), another Yard server (its API
  address), or **a Yard server on this computer**, which the app starts in the
  background with `yard server instance` (web app on <http://127.0.0.1:8080>, its log in
  `~/.yard-server/server.log`). A runner already set up on the computer stays
  with the server it was set up with.
- **CLI:** `yard login --server https://api.yard.example.com`.
- **A runner on another machine:** Admin → Runners (shared with every
  organization) or an organization's Settings → Runners, then the
  `yard server up --server … --token …` command it shows.
