# Deploying Yard

There is one deploy path, in two sizes:

- **Small install:** `yard server`, one executable with the API, the web app
  and an embedded database (PGlite) on one machine:
  [self-hosting.md](self-hosting.md).
- **Team install:** `compose.yml` at the repository root with the `server`
  profile (Postgres, the API and the web app as containers), a domain and
  TLS. This page.

Both run the same API and web app from the same release.

Three things run in production:

| Piece | What | Where |
| --- | --- | --- |
| **API** | one Bun process, stateless apart from Postgres and a key file | any host or container platform |
| **Web** | a static build | any static host or the bundled Caddy image |
| **Runners** | a daemon per machine that hosts workspaces | servers, cloud VMs, GPU desktops — see [runner.md](runner.md) |

The browser calls the API directly, so the web app and the API need
**https origins under one parent domain** (for example `app.example.com`
and `api.example.com`): the session cookie is set by the API and sent with
requests from the app.

## With Docker Compose

```sh
cp deploy/.env.example deploy/.env    # fill in the URLs, a database password and MASTER_KEY
docker compose --env-file deploy/.env up -d --build
```

`compose.yml` has three profiles, and a service runs only when its profile is
on:

| Profile | Services | For |
| --- | --- | --- |
| `server` | `db` (Postgres), `api`, `web` (Caddy serving the static build, `deploy/Caddyfile.web`) | the team install |
| `runner` | `runner` | a runner on a compose host ([runner.md](runner.md)) |
| `dev` | `postgres` on `127.0.0.1:5432` | tests against Postgres in development ([development.md](development.md)) |

`deploy/.env.example` sets `COMPOSE_PROFILES=server`, so the command above
starts the server; `--profile server` on the command line does the same.
Every variable compose reads is in that file with what it means. It is
generated from the env schemas (`apps/api/src/env.ts`,
`apps/runner/src/env.ts`) with `bun run release:env`, and `bun run check`
fails when it is out of date.

This starts Postgres, the API and the web app. `compose.yml` itself binds no
host port: it exposes the API on 8787 and the web app on 8080 to a proxy on
compose's network. `deploy/.env.example` also sets
`COMPOSE_FILE=compose.yml:deploy/compose.ports.yml`, and that override
publishes them on `127.0.0.1:8787` and `127.0.0.1:8080` for a TLS proxy on the
same host. `YARD_API_PORT` and `YARD_WEB_PORT` move them (a host address and
port, e.g. `127.0.0.1:18080`, or `8080` for every interface).

On Coolify (or another platform that deploys a compose file from the
repository), set Docker Compose Location to `/compose.yml` (not the old
`/docker-compose.yml`, which is gone) and set the variables from
`deploy/.env.example` in its environment settings, `COMPOSE_PROFILES=server`
and `MASTER_KEY` included; nothing has to exist on the server beforehand.
Without `COMPOSE_PROFILES=server` compose starts no service at all.
Leave out `COMPOSE_FILE`, `YARD_API_PORT` and `YARD_WEB_PORT`: Coolify's proxy
reaches the containers on its own network, so nothing is bound on the host
and nothing clashes with Coolify's own 8080. Values
containing `$` must be marked literal there (Coolify's "Is Literal?"), or
compose reads `$NAME` inside them as a variable. In the service settings
give `web` the domain `https://app.example.com:8080` and `api` the domain
`https://api.example.com:8787`. The `:port` tells Coolify's proxy which
container port to route to; WebSockets pass through it as is.

Run by hand, put your TLS proxy in front:

- `https://app.example.com` → `127.0.0.1:8080`
- `https://api.example.com` → `127.0.0.1:8787`, with WebSocket upgrades
  allowed (`/ws`, `/ws/runner`, `/ws/terminals/*`) and no response
  buffering or short idle timeouts on them.
- Plain HTTP requests to the API that wait on a runner (fetching, pulling,
  pushing and updating a worktree, `/git/*`; pushing, opening and merging a
  project's pull requests, `/containers/*/push|prs|merge`; copying files
  between runners, `/fs/transfer`) can take up to 15 minutes. The web app
  and the `yard` CLI ask for these with `X-Yard-Keepalive: 1`: the API then
  answers at once and sends a newline every 5 seconds until the real answer
  follows as one JSON line inside the 200 (`apps/api/src/middleware/keepalive.ts`),
  so idle and first-byte timeouts (Cloudflare's 100 s) and proxies that
  replace a 5xx with their own page do not cut them off. Do not buffer
  these responses. A client that does not ask still holds the request
  open, and a proxy that gives up sooner answers 502 without CORS
  headers, which the browser shows as "Failed to fetch". With Traefik
  (Coolify), raise the entry point's `respondingTimeouts`:

  ```yaml
  entryPoints:
    https:
      transport:
        respondingTimeouts:
          readTimeout: 20m
          writeTimeout: 20m
          idleTimeout: 20m
  ```

Migrations run when the API starts.

## Without Docker

```sh
bun install --frozen-lockfile
bun run build:web                               # → apps/web/build (serve it as static files)
cd apps/api && NODE_ENV=production DATABASE_URL=postgres://… MASTER_KEY_PATH=/etc/yard/master.key \
  PUBLIC_API_URL=https://api.example.com PUBLIC_WEB_URL=https://app.example.com \
  WEB_ORIGINS=https://app.example.com COOKIE_DOMAIN=.example.com TRUST_PROXY=true bun src/index.ts
```

For the static build, serve `200.html` for unknown paths (it is the app
shell), and replace `config.js` next to `index.html` with:

```js
window.__YARD_CONFIG__ = { apiUrl: "https://api.example.com" };
```

`deploy/Caddyfile.web` shows the headers to send, including the content
security policy. A host with its own headers must let the app frame itself
(`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`): with `DENY` or
`'none'`, the browser refuses docs and other pages opened in a pane.
`/view-frame.html` (the page a mod's view `frame` loads) gets a policy of
its own, not the app's: copy its `header /view-frame.html` block, and keep
the app's policy off that path, or custom elements in views draw blank.

## Passkeys and two-factor sign-in

Passkeys are bound to the web app's host name: the relying-party id is the
host of `PUBLIC_WEB_URL`, and `WEB_ORIGINS` are the origins a passkey may be
used from. Changing the web app's domain later means people add their
passkeys again (authenticator apps and recovery codes are not affected).

## The master key

`MASTER_KEY_PATH` points at 32 random bytes (raw or base64). It seals Yard's
own stored secrets (two-step material, the ticket and CLI-login keys) and
personal GitHub tokens. Customer secrets (agent credentials, bucket keys,
app and monitor secrets) are sealed to each organization's vault instead,
which only its runners open ([security.md](security.md#secrets)); secrets
saved before the vault stay under the master key until a runner holding it
is online, and `CUSTOMER_SECRETS_SEALED=1` then refuses any new one. On a host with
no disk that survives a deploy (most container platforms), set `MASTER_KEY`
instead: the same 32 bytes, base64 (`head -c 32 /dev/urandom | base64`), as
a secret environment variable. It wins over the file.

- In production the API refuses to start without it (it is only generated
  automatically in development).
- **Back it up separately from the database.** Without it the sealed values
  cannot be read: people would have to reconnect GitHub and sign their
  agents in again, and organizations re-enter bucket keys.
- A database dump without the key reveals no secrets.
- **If the key changes** (a deploy that started with a fresh disk and
  `NODE_ENV` other than `production`, say), nothing crashes: the API logs
  `secret_unreadable`, treats each such secret as missing, and the app asks
  for it again — agent accounts show "needs signing in", GitHub has to be
  reconnected, and cloning a private repository fails with a message that
  says so. `master_key_created` in the API log at start is the sign that a
  new key was just made.

## Environment

Every variable, with its default and meaning, is in `.env.example`
(development) and `deploy/.env.example` (compose), both generated from the
schemas in `apps/api/src/env.ts` and `apps/runner/src/env.ts`; the API and
the runner check their environment against them when they start.
`.env.example` sorts the API's variables into three groups:

- **Required** on a server: `DATABASE_URL` and the master key
  (`MASTER_KEY_PATH` or `MASTER_KEY`). A local instance (`bun run dev`,
  `yard server`, Yard for desktop) needs nothing: every variable has a
  working default.
- **Public hosting**, for a server people reach from the internet: its
  addresses (`PUBLIC_API_URL`, `PUBLIC_WEB_URL`, `WEB_ORIGINS`,
  `COOKIE_DOMAIN`, `TRUST_PROXY`) and an email provider (`EMAIL_TRANSPORT`
  and its key), so sign-in codes reach people.
- **Optional overrides**: everything else.

**Instance settings.** These used to be variables only, and are now set by an
instance admin on `/admin/system` under *Instance settings*
(`apps/api/src/lib/instance-settings.ts`, `GET`/`PUT
/v1/admin/instance-settings`): `NEW_WORKSPACE_MODS`, `CHAT_TERMINAL_AGENTS`,
`FEEDBACK_WEBHOOK_URL`, `INBOUND_MAIL_DOMAIN`, `AUTOMATIONS_ENGINE`,
`LAYOUT_V2_MOVE`, `YARD_SYNC_V2` and `CUSTOMER_SECRETS_SEALED`. Each is kept in
the `setting` table as `instance.env.<VARIABLE>`, parsed by the variable's own
schema, and read once when the API starts. The variable stays an override:
set in the environment, it wins and the panel shows it read-only. With nothing
stored, a setting is what the variable (or its default) says, so an upgrade
changes nothing. A change in the panel applies at once, except
`LAYOUT_V2_MOVE` and `CUSTOMER_SECRETS_SEALED`, which wait for a restart.
Workspace buckets are set on `/admin/storage`; the disk is the default.

The ones that matter most:

| Variable | Required | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | yes | `postgres://…`; percent-encode special characters in the password, or omit it and set `PGPASSWORD` |
| `MASTER_KEY_PATH` | yes, unless `MASTER_KEY` | see above |
| `MASTER_KEY` | no | the key itself, base64; for hosts without a persistent disk |
| `CUSTOMER_SECRETS_SEALED` | no | `1` once every organization's secrets moved into its vault (the last `vault_migrate` log line says `left: 0`): the master-key store then refuses customer secrets and keeps only Yard's own and GitHub tokens |
| `FEEDBACK_WEBHOOK_URL` | no | where "Suggest this to the Yard team" messages are also sent, as a JSON POST (`text`/`content` fields suit Slack and Discord incoming webhooks); instance admins read them at `GET /v1/admin/feedback` either way |
| `PUBLIC_API_URL`, `PUBLIC_WEB_URL` | yes | the two public origins |
| `WEB_ORIGINS` | yes | origins allowed to call the API (comma-separated); normally the web URL |
| `COOKIE_DOMAIN` | usually | the shared parent domain, e.g. `.example.com` |
| `PREVIEW_URL` | no | where private previews of ports in project boxes are served, e.g. `https://preview.example.net` ([previews.md](previews.md)): `*.preview.example.net` must reach the API, with a wildcard certificate. Best on a domain outside `COOKIE_DOMAIN`. Unset: `preview.localhost` on a local instance, off elsewhere |
| `TRUST_PROXY` | behind a proxy | use `X-Forwarded-For` for rate limits |
| `LOG_REQUESTS` | no | one JSON log line per request (method, path, status, ms); default `true`, `false` silences it |
| `S3_*` | no | the bucket for account content (avatars, org images); not used for workspace files |
| `GITHUB_APP_*` | no | see [github-app.md](github-app.md); without it people connect with personal tokens |
| `RUNNER_DIST_DIR` | no | compiled runner archives to serve; `dist/runner` in a checkout, `/app/dist/runner` in the image |

`YARD_ENABLE_FAKE_AGENT` and `YARD_TEST_ENDPOINTS` are test switches; the
API refuses to start with them in production.

## The first admin

An instance admin runs `/admin`: people, organizations, runners, AI usage,
feedback, email and the audit log. The first one claims it:

1. Sign up, open `/admin` and press **Request admin access**.
2. The API prints `admin claim code for you@example.com: 1234-5678 (expires
   in 10 minutes)` to its console (`docker compose logs api`). Only someone
   who can read the server's output can finish: type the code in.
3. From then on the claim is closed. Whoever claimed it is the **owner**:
   only the owner makes others admins (and removes them) on `/admin/users`,
   and the owner cannot be demoted or disabled.

`IGNORE_INITIAL_ADMIN=1` skips the code on a local instance
(`PUBLIC_WEB_URL` on localhost): the first person to press **Become admin**
is the admin, and the API warns at boot while that is possible.
`IGNORE_INITIAL_ADMIN=force` allows it anywhere; use it only on a trusted
network.

## Early access

With early access on, the sign-up form says **Join early access** (except
for someone coming from an organization invite), and a new account (email or
GitHub sign-up) is created and verified as usual, but waits: it reaches only
its own account settings and a "You're on the early access list" screen
(`/early-access`), and every other API call (organizations,
workspaces, API keys, the CLI, runners) answers `403 pending_approval`. An
instance admin lets people in under **People → Waiting** on `/admin/users`
(**Approve**): the change is in the audit log, the person gets a "You're in"
email, and their open session works at once.

- Someone who accepts an organization invite is let in by accepting it.
- Instance admins and the owner are always in, so the first person can still
  claim a fresh instance.
- Everyone who had an account before early access existed was approved by the
  migration that added it.

The setting is `signup.requiresApproval`, toggled under **Early access** on
`/admin/system`; it is stored in the database, not in the environment, and a
new instance starts with it off. Turning it off lets new sign-ups straight in; people
already waiting stay waiting until approved.

## Email

Verification codes, invite links and notifications go through one of four
transports, chosen with `EMAIL_TRANSPORT`:

| Value | What it needs | What it does |
| --- | --- | --- |
| `console` (default) | nothing | writes each message to the API log as a `{"tag":"email",…}` line; nothing is delivered |
| `smtp` | `EMAIL_FROM`, `SMTP_URL` (`smtp://user:pass@host:587` or `smtps://…:465`) | sends through your mail server |
| `resend` | `EMAIL_FROM`, `RESEND_API_KEY` | sends through Resend's HTTP API |
| `postmark` | `EMAIL_FROM` (a verified sender signature or domain), `POSTMARK_SERVER_TOKEN`; optional `POSTMARK_MESSAGE_STREAM` (default `outbound`) | sends through Postmark's email API on a transactional stream, with open and link tracking off (the mail holds codes and invite links); a 5xx or a timeout is retried once |

A transport that is missing a setting stops the API at boot. A message the
transport refuses does not fail the sign-up or invite that caused it: it is
logged as `email_failed` together with its text, so a code or link can still
be passed on by hand. Every account confirms its email with a code before it
can use the app. With `console`, read the code from the API log (`docker
compose logs api`) and pass it on, and hand invite links over yourself (the
app shows each link once when it is created).

## Storage

Workspace files go to buckets that instance admins add on `/admin/storage`, or
that each organization enters under Settings → Storage & git (R2, S3 or GCS).
The `S3_*` variables configure a separate bucket for account content only
(avatars, org images). With no bucket
at all Yard still works, but a workspace then lives only on its runner:
nothing is backed up, and while that runner is offline nothing of it can be
shown or moved.

What a bucket changes when a runner goes offline:

| | With a bucket | Without one |
| --- | --- | --- |
| Canvas | read-only, the last synced copy | read-only, only what the page already had loaded |
| Images and files | served from the last synced copy | unavailable until the runner is back |
| Moving the workspace to another runner | allowed: restored from the last synced copy; clones and worktrees are made again from GitHub | refused: the runner holds the only copy |

### Several buckets, and moving a workspace between them

Buckets are a registry. Instance admins add the host's buckets on
`/admin/storage`; org admins add their own under Settings → Storage & git and pick
the default for new workspaces. A workspace is pinned to the bucket it was
made in (the New workspace dialog offers a choice when there are several)
and stays there: adding or changing buckets never moves existing
workspaces. A workspace not yet pinned is pinned to its org's default bucket
before any bucket is added, changed or removed.

**Upgrading.** A bucket that an earlier version imported from `S3_*` is removed
from the registry by migration `0140`. Its workspaces are re-pinned to the
default bucket and re-synced from their runner; the old objects stay in the `S3_*`
bucket and are not migrated. To keep using that bucket for workspaces, add it
on `/admin/storage` before upgrading and move the workspaces to it.

To move one, an org admin opens Workspace settings → General → Storage and
picks another bucket. The API copies the files through signed URLs, pauses
new uploads for the final catch-up copy (about two minutes, after waiting
up to fifteen for upload links handed out before the move), switches the
workspace over and has the runner sync. A failure leaves it where it was;
the old copy is kept. A bucket that workspaces still use cannot be removed.

A move between two runners that are both online never needs the bucket; the
files go straight across, relayed by the API. First the workspace is frozen:
agents at work pause (each carries on where it left off on the new runner, and
messages sent meanwhile wait), the old runner stops the workspace's boxes and
shells, and refuses every change to its files. The new runner unpacks into an
empty home, then both runners list what they hold (every file with its sha256,
symlinks, directories, and each project's worktrees) and the workspace switches
over only when the two lists match; otherwise the move fails and names what
differs. Chats, projects and their settings live in the API's database and
need no copying. If either runner's link drops during the copy, the move waits
up to fifteen minutes for both to be back and copies again from the start
(three tries at most); until it finishes the workspace stays on its old runner,
which is thawed again if the move fails. Freezing and checking need runner
0.13.0 on both ends; with an older one the move copies without them. When the old runner of an offline move comes back,
the API tells it to let go of its stale copy (kept in that runner's
`archive/` for `RUNNER_ARCHIVE_DAYS`).

For Cloudflare R2: create a bucket and an API token with object read and
write on it; the endpoint is `https://<account-id>.r2.cloudflarestorage.com`
and the region `auto`. Add a CORS rule on the bucket allowing `PUT` and `GET`
from your web origin, because browsers upload straight to it.

## Runners

Connect one from the app (**Computers** in the sidebar → **Connect a machine**): install Yard
on the machine (the desktop app, the one-line installer, or the compose file
`GET /runner-compose.yml` for Coolify and other compose hosts; none of them
carries a token), then run `yard connect` there and confirm its code in the
browser. Details and the manual routes are in [runner.md](runner.md). Official
runners, shared by every organization, are registered by an instance admin.

The API hands out the runner builds itself, so the repository can stay
private: `GET /install.sh`, `GET /install.ps1`, `GET /runner-compose.yml` and
`/v1/runner/releases` are public and serve what `RUNNER_DIST_DIR` holds
(`bun run release build runner --sign` output), or the release store
`RELEASE_STORE` names (see Yard for desktop below). By default the images
build from the checkout: the web image builds the web app, and the API image
builds the runner archives for every platform, unsigned (the archives add
about 150 MB to the API image). The build argument
`RUNNER_TARGETS=linux-x64,darwin-arm64` builds fewer platforms.
`bun run release build images` builds them once outside, signed when
`YARD_RELEASE_SIGNING_KEY` is set, and passes `DIST=prebuilt` so the images
copy `dist/runner` and `dist/web` instead.

### Yard for desktop

Connect a machine offers the desktop app's installers once there are
some to offer. The API serves them itself from its release store:
`RELEASE_STORE` (`dir:<path>`, `s3://<bucket>/<prefix>` or
`github:<owner>/<repo>`, for the runner's archives too), or else
`DESKTOP_RELEASES_REPO`, the repository the release workflow
(`.github/workflows/release.yml`) publishes to, for example
`Northport-Studio/ai-workspace`. A GitHub repository may be private, since
the API reads it with its GitHub App (installed on that repository,
`contents: read`). Without GitHub, `bun run release publish --to dir <path>`
or `--to s3 s3://<bucket>/<prefix>` puts a release where `RELEASE_STORE`
points. A release:

1. Bump the root `VERSION` (`bun run release version set 0.67.0`; one
   `<MAJOR>.<MINOR>.<PATCH>` version for the runner and the desktop app) and
   merge into `main`. A push to `main` builds nothing.
2. Push the tag `v0.67.0` on that commit, or run the `release` workflow by
   hand on it with "publish" ticked. The run tests and builds that commit and
   leaves a draft release `v0.67.0` holding the runner's archives and
   `manifest.json`, `Yard-macos-arm64.dmg`, `Yard-macos-x64.dmg`,
   `Yard-windows-x64.exe`, `Yard-linux-x64.AppImage`, the updater's files and
   its `latest.json`. When a test or build fails, no release is made: fix it
   and run it again (a draft's files are replaced; a version already
   published is refused). Run by hand without "publish", it only builds.
3. Publish the draft on GitHub. Within a minute the dialog links to
   `/v1/desktop/latest/<installer>`, a redirect to that release's own
   `/v1/desktop/releases/<tag>/<installer>` (and from there to GitHub's
   signed download link), and the app's updater reads
   `/v1/desktop/latest/latest.json`. `GET /v1/desktop/latest` answers which
   version is live, and the redirect carries it in `X-Yard-Version`. The
   release list is re-read every minute as a conditional request, which
   costs no GitHub rate limit while nothing changed.
   Releases tagged `desktop-v…` before the one tag scheme are still read.

The workflow needs the secrets listed at its top, and the repository variable
`DESKTOP_DOWNLOAD_URL` when the API is not `https://api.useyard.app`
(`<PUBLIC_API_URL>/v1/desktop/latest`: where the app looks for updates). To
host the installers elsewhere (a bucket), set the API's `DESKTOP_DOWNLOAD_URL`
to that folder instead; it wins over `DESKTOP_RELEASES_REPO`.

## One API process, or several

By default (`CLUSTER=off`) run a single API instance; restarting it is safe
(runners and browsers reconnect, and a turn that was running is reported as
stopped).

`CLUSTER=postgres` lets several API processes share the work, coordinated
through the database (no other service): each sets `INTERNAL_URL` (how the
others reach it, e.g. `http://10.0.0.5:8787`), all share the same
`MASTER_KEY` and `DATABASE_URL` (a real Postgres). What works across
processes today:

- a runner's link lives on one process (`runner_connection`); every other
  process sees it online and forwards its calls there over
  `/internal/runner-call`, signed with a key derived from the master key;
- hub events (chat, status, comments, notifications…) reach browsers on
  every process (Postgres `LISTEN/NOTIFY`, large payloads through a table);
- periodic jobs (retention, direct-domain checks) run on one process at a
  time under an advisory lock.

Not yet: **streams** (terminals, agent turns, agent sign-ins, live
documents) must be opened on the process that holds the runner; elsewhere
they answer `409 runner_elsewhere`. Until they are forwarded too, give the
load balancer sticky sessions (by cookie) and accept that a workspace whose
runner is on another process needs a reload; or keep one process.

## Upgrading

Deploy the new API first (it migrates the database on start), then the web
build, then runners. A runner speaking an older protocol version is told so
when it connects and stays offline until updated.

## Try it without deploying anything

```sh
bun install && bun run build:web && bun run demo
```

starts the whole product on your machine with a scripted agent and a
stand-in GitHub. Nothing is isolated or kept: it is for looking around.
