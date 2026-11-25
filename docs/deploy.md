# Deploying Yard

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

The compose file is `docker-compose.yml` at the repository root. On Coolify
(or another platform that deploys a compose file from the repository), point
it at `/docker-compose.yml` and set the variables from `deploy/.env.example`
in its environment settings, `MASTER_KEY` included; nothing has to exist on
the server beforehand. Values containing `$` must be marked literal there
(Coolify's "Is Literal?"), or compose reads `$NAME` inside them as a variable.
Coolify publishes no host ports for this stack (its own proxy uses 8080): in
the service settings give `web` the domain `https://app.example.com:8080` and
`api` the domain `https://api.example.com:8787`. The `:port` tells Coolify's
proxy which container port to route to; WebSockets pass through it as is.

Run by hand, this starts Postgres, the API on `127.0.0.1:8787` and the web app
on `127.0.0.1:8080`. Those bindings come from `docker-compose.override.yml`,
which compose loads automatically when no `-f` is given (if you pass
`-f docker-compose.yml`, add `-f docker-compose.override.yml` too). Put your
TLS proxy in front:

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
| `BILLING` | no | plans limit every organization unless `BILLING=0` (see [Plans and billing](#plans-and-billing)) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | no | Stripe takes the payments for paid plans; without them limits still apply and paid plans cannot be bought |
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

## Plans and billing

Billing is **on** unless the API runs with `BILLING=0`: every organization is
limited by its plan, and a new one starts on the default plan (free, one
person who can edit), even before Stripe is set up. With `BILLING=0` nothing
is limited; viewers are still read-only, which is a role, not billing.

Plans are not configuration: instance admins create and edit them in
**Admin → Plans** (prices, limits, order, which one is the default), and the
pricing page and docs read them from `GET /v1/plans`. To take payments, set
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, create a product and a
monthly and a yearly price per paid plan in the Stripe dashboard (Stripe Tax
on, tax behaviour inclusive), paste the price ids into the plan in Admin →
Plans, and point a Stripe webhook at `<api>/v1/webhooks/stripe` for
`checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`,
`subscription_schedule.released` and `invoice.payment_failed`. Yard never creates Stripe products or prices. Until
then Settings → Billing shows the plans with "Payments are not set up yet"
instead of a buy button. See [Plans and billing](public/features/billing.md).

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
workspaces. At the first boot after this change every existing workspace is
pinned to the bucket that holds its files.

**Upgrading.** A bucket that an earlier version imported from `S3_*` is removed
from the registry at boot. Its workspaces are re-pinned to the admin default
bucket and re-synced from their runner; the old objects stay in the `S3_*`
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

Register one in the app (Runners → Register runner) and run the one-line
installer it shows on the machine, or deploy the compose file it shows
(`GET /runner-compose.yml`, for Coolify and other compose hosts) with
`RUNNER_TOKEN` and `RUNNER_API_URL` set; details and the manual routes are in
[runner.md](runner.md). Official runners, shared by every organization, are
registered by an instance admin.

The API hands out the runner builds itself, so the repository can stay
private: `GET /install.sh`, `GET /install.ps1`, `GET /runner-compose.yml` and
`/v1/runner/releases` are public and serve what `RUNNER_DIST_DIR` holds (`bun run build:runner`
output). The API image builds them for every platform, which adds about
150 MB and a few minutes to `docker build`; pass
`--build-arg RUNNER_TARGETS=linux-x64,darwin-arm64` to build fewer.

### Yard for desktop

The Register runner dialog offers the desktop app's installers once there are
some to offer. The API serves them itself when `DESKTOP_RELEASES_REPO` is set
to the repository the desktop workflow (`.github/workflows/desktop.yml`)
publishes to, for example `Northport-Studio/ai-workspace`; it may be private,
since the API reads it with its GitHub App (installed on that repository,
`contents: read`). A release:

1. Merge into `main`. Every push to `main` tests, builds and signs the app
   and keeps the installers with that workflow run; nothing is published.
2. Push a `desktop-v0.1.1` tag on the commit to release (or create it from
   GitHub's Releases page, saved as a draft: the run then fills that release
   instead of making one). The tag's run tests and builds that commit with
   the tag's version, so `version` in
   `apps/desktop/src-tauri/tauri.conf.json` does not need a bump (it only
   names the version of builds of `main`). The tag must be
   `desktop-v<MAJOR>.<MINOR>.<PATCH>`, since the Windows MSI takes nothing
   else. The run leaves a draft release holding
   `Yard-macos-arm64.dmg`, `Yard-macos-x64.dmg`, `Yard-windows-x64.exe`,
   `Yard-linux-x64.AppImage`, the updater's files and its `latest.json`.
   When a test or build fails, no release is made: fix it, then move the tag
   (`git push --delete origin desktop-v0.1.1`, then push it again).
3. Publish the draft on GitHub. Within five minutes the dialog links to
   `/v1/desktop/latest/<installer>`, a redirect to GitHub's signed download
   link, and the app's updater reads `/v1/desktop/latest/latest.json`.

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
