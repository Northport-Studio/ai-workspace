# Hosters ("apps") — plan

**Status: the first slice and most of the second are built** (enrolment,
the link, `yard hoster`, the Hosters page; source tarballs, `service` /
`static` / `dockerfile` / `database` apps, the Apps tab with logs and a data
browser, `team` visibility, the Traefik proxy; see "Order of work"). The rest of
this page is the design to build from. It draws on the "apps runtime" of Eye of Horus, the product Yard grew
out of, which runs per-worktree previews behind a wildcard domain and works
well in practice. What is described here stands on its own; nothing depends
on that codebase.

## What it is for

A project's worktree often holds something you can run: a web app, an API,
a socket server, a static site, an Expo app. A hosted environment gives the
team a URL for that worktree's current state, so a change can be looked at
(or tapped through on a phone) without checking the branch out.

## Runners and hosters are separate

| | Runner | Hoster |
| --- | --- | --- |
| Job | the **workspace environment**: files, git, terminals, agents | **builds and preview environments** |
| Network | dials out, no inbound port | serves the internet on 80/443 under a wildcard domain |
| Holds | workspace homes, agent credentials for one turn | built images, app containers, preview volumes |
| Sees workspace files | yes | never; it gets a source tarball |
| Builds images | no | yes |

Mixing the two would put an internet-facing surface on the machines that
hold workspace files and agent credentials. A hoster is its own enrolled
daemon. One machine *may* run both for a small self-hosted install
(`yard runner` and `yard hoster` side by side), with a warning in
`yard hoster doctor`; it is never the default.

## Domains

A hoster owns one domain, say `domain.com`:

| Record | Points to | Why |
| --- | --- | --- |
| `yard.domain.com` `A`/`AAAA` | the hoster machine | the hoster's own name; health and wake pages |
| `*.domain.com` `CNAME` | `yard.domain.com` | every app gets `<subdomain>.domain.com` without a DNS change |

An **official** hoster's domain is declared by the instance admin when they
register it (`POST /v1/admin/hosters`, **Admin → Hosters**), and the hoster
must connect with exactly that domain. A domain belongs to one hoster at a
time, official or an organization's (`hoster_domain_uniq`): a second hoster
that says the same domain is refused in its hello. Every organization sees the
official hosters on its Hosters page; only instance admins manage them.

The Yard web app and API keep their own domain. The hoster domain should be
a different registrable domain (or at least not a parent of the Yard cookie
domain), so app code served from it can never read or set Yard's session
cookie.

**TLS**, chosen at `yard hoster up`:

- `dns01` (recommended): one wildcard certificate for `domain.com` and
  `*.domain.com` from Let's Encrypt by DNS-01. Needs a DNS API token
  (Cloudflare first; the token is checked when it is entered and kept on the
  hoster only, mode 0600). The wildcard is pinned on the entrypoint
  (`tls.domains`); without that Traefik asks for a certificate per router and
  runs into Let's Encrypt's 50-per-week limit (Eye of Horus learned this).
- `http01`: with Traefik, a certificate per router, requested when the
  router appears (in the hoster's route files), not on a host's first request:
  Traefik has no "is this a host you serve?" hook (that is Caddy's on-demand
  TLS). Names come only from the hoster's own routers, so nobody can make it
  request certificates for random names; the catch-all wake route serves
  Traefik's default certificate, so a sleeping app's wake page shows a
  certificate warning until the app has run once.
- `manual`: certificate and key files the operator renews.

**Reverse proxy.** The hoster runs Traefik v3 in a container next to it
(Eye of Horus uses the same and it has held up). Routes come from files the
hoster writes for Traefik's file provider, not from container labels: labels
would need `docker.sock` mounted into an internet-facing proxy, and would
make a route live before the app is healthy. An app's routes (one router per
public port, each with its own ``Host(`…`)``) are written once its health
check passes; the same files hold the catch-all route and the auth
middleware. Traefik cannot set timeouts per route: the
read and idle timeouts are switched off for the whole entrypoint (as Eye of
Horus does), so long-lived WebSockets and dev servers are not cut, and every
app shares that. Lessons from Eye of Horus to keep: Traefik v3's catch-all is
`HostRegexp(`^.+$`)` (the v2 form silently matches nothing); Traefik's own
config files do not expand environment variables, and `env_file` changes
need the container recreated, not restarted; the wake gateway is reachable
only on the Docker network, never published on the host; forward-auth does
not forward bodies (`forwardBody` off) and strips the credential header
before the app sees it; a share cookie is host-only and checked against the
app on the server, so a sibling preview's cookie grants nothing, every
refusal looks the same and checks are rate-limited; databases never sleep,
because the wake path cannot revive them. A new third-party runtime
dependency needs a row in `docs/decisions/README.md` when it lands.

## Starting a hoster from the CLI

Same `yard` binary, its own command group. It differs from `yard runner` in
that it needs a domain, inbound ports and a proxy:

```
yard hoster up --token <token> --domain domain.com [--api <url>] \
               [--tls dns01 --dns cloudflare | --tls http01 | --tls manual --cert <f> --key <f>] \
               [--email <acme email>] [--service]
yard hoster setup                Pull the proxy and base images, write the proxy config
yard hoster doctor               Docker, ports 80/443 free, yard.domain.com and a random
                                 *.domain.com name resolve to this machine, certificate state
yard hoster start | status
yard hoster service install | uninstall
yard hoster domain set <domain>  Change the domain (apps get new URLs)
```

The token comes from **Hosters → Register hoster** (an org hoster) or from
the admin panel (an official hoster shared by every org), exactly like
runners. The hoster dials out to the API over `/ws/hoster` with the same
framing, hello/welcome, ping and backoff as the runner link, and the same
device pinning and token rotation the runners get.

## What an app is

An **app** is one runnable thing in one repository. A repository can have
several (a web front end, an API, a worker, a database). The spec grows from
today's `HosterAppSpec`:

| Field | Meaning |
| --- | --- |
| `name`, `repo`, `workdir` | which app, where in the repository |
| `kind` | `service` (a long-running process in a base image), `static` (build, then serve a directory), `dockerfile`, `compose`, `database` |
| `setup`, `build`, `start` | commands; `start` for `compose` names the file |
| `baseImage` | for `service`/`static`; default a Bun + Node image |
| `ports[]` | `{ name, port, protocol: http \| ws \| tcp \| udp, public }`; the first public `http` port is the app's URL |
| `env` | values, `{{secret:NAME}}` references to org secrets, and references to other apps (`{{app.api.url}}`) |
| `dependsOn`, `databases` | start order; a `database` app binds its connection URL into the apps that use it |
| `healthcheck` | HTTP path or TCP probe, interval, grace; the route goes live only when healthy |
| `restart`, `resources`, `volumes` | on-failure policy; CPU and memory caps; named volumes kept across restarts |
| `dev` | a dev server: keep it running, sync changed files into it instead of rebuilding |
| `visibility` | `team` (behind a Yard sign-in, the default), `link` (a share link, optional passphrase), `public` |

**Kinds of traffic**

- **Web** (`http`): routed by host name; `PORT`, `HOST=0.0.0.0`,
  `PUBLIC_URL` are set.
- **Sockets** (`ws`): same host routing, upgrade passed through, no
  timeouts. Vite/Next HMR works because `HMR_CLIENT_PORT=443` and the
  allowed-hosts variables are set; the common dev commands get
  `--host 0.0.0.0 --port $PORT` appended when they lack them.
- **Raw TCP/UDP** (a game server, a database a person wants to reach): a
  host port from a pool (`7000-7099` by default), picked deterministically
  from the subdomain so it stays stable across restarts, shown in the Apps
  tab. These bypass the proxy, so they are `team`-only by an allowlist, or
  `public`.
- **Dev servers such as Expo.** Metro is an `http` + `ws` port (8081) with
  `dev: true`. The hoster sets `EXPO_PACKAGER_PROXY_URL=https://<sub>.domain.com`
  and `REACT_NATIVE_PACKAGER_HOSTNAME=<sub>.domain.com`, so the manifest
  Expo Go loads points at the public name rather than a container address,
  and the Apps tab shows the `exp://` / `exps://` link as a QR code. Expo
  Go cannot pass a Yard sign-in, so an Expo app needs `link` or `public`
  visibility. *To verify against a real Expo Go before building (AGENTS.md:
  "Verify CLI output before writing a parser")*: which scheme Expo Go
  accepts through a TLS proxy, and whether tunnels (`--tunnel`) are ever
  still needed.

## Where settings live

In the database, never in the repository (`yard.app.json` is dropped), in
three layers. A lower layer replaces an app **as a whole** (no field-by-field
merge, so what runs is easy to read):

| Layer | Scope | Who edits | Purpose |
| --- | --- | --- | --- |
| Org default | org + repository | org admins | "Save as org default": every workspace that has the repository inherits these apps |
| Workspace | workspace + repository | workspace members | **The source of truth.** Every project in the workspace sees the same apps |
| Project | project + repository | project members (the agent proposes apps as chat cards a person confirms; `yard app config set` when asked) | Try a new app, or change one, on one branch. **Promote to workspace** when it is ready |

All projects read the workspace layer, so an app added from project A shows
up in project B at once (an `app.config` event on the workspace channel makes
open Apps tabs reload). When B's worktree lacks the app's `workdir` (or its
`Dockerfile`), the app is **Not on this branch** and Start is refused
(`not_on_branch`): the API asks the runner (`container.pathsExist`) when it
lists apps, and the hoster checks the tarball again (`app.preflight`) when it
starts. An app that only makes sense on one branch stays a project-layer app
until it is promoted. An app inherited from a higher layer is hidden in a
lower one by a row with `disabled: true`. The org default is inherited live:
editing an app in a workspace writes a workspace row over it, and never
changes the org default or another workspace.

Any workspace member may edit the workspace layer. Its commands run only on
the hoster, never on the runner or the API.

**Env** resolves per instance, the later winning: what the API injects
(`PORT`, `HOST`, `PUBLIC_URL`, `PUBLIC_URL_<PORT>`, `YARD_APP_<NAME>_URL` /
`_HOST` for sibling apps, and each bound database's URL), the app's `env`
defaults, workspace env, project env (`app_env`; a row may be for every
repository, one repository, or one app). No value is personal, so whoever
starts an app gets the same env. Secret values are sealed in `secret`
(`app-env:<row id>`), never returned by the API (`{ secret: true, set: true }`)
and redacted from logs by the hoster. `{{secret:NAME}}` resolves to a secret
env value called `NAME` in the workspace or project layer, else to the org
secret `app:NAME`; `{{app.<name>.url}}` to a sibling app's URL.

## Environments

- **Preview** (first): one per project worktree. Started from the project's
  **Apps** tab or by the agent ("start the preview"), restarted on new
  commits in the worktree, stopped when the project closes, deleted (with
  its volumes) when the project is deleted. Subdomain:
  `<app>-<project-slug>-<repo>` by default, editable per repository with a
  template (`{app}`, `{project}`, `{repo}`, `{branch}`, `{sha}`).
- **Branch environments** (later): `staging` tracking a branch on GitHub,
  deployed when its tip moves, with a deployment history and rollback. The
  hoster fetches the branch itself with a short-lived installation token,
  since no worktree is involved.
- **Production**: out of scope.

## Source and builds

The API never builds anything. For a preview, the **runner** makes the
source: `git stash create` gives a commit of the worktree's current state,
including uncommitted changes, without touching it; `git archive` of that
commit (minus `.git` and `node_modules`) goes to the org bucket through a
signed PUT. The hoster fetches it through a signed GET. `sourceSha` lets the
hoster skip a rebuild when nothing changed. Without a bucket the tarball
streams runner → API → hoster over the two links (slower, size-capped).

Builds run on the hoster: `docker buildx` for `dockerfile`, a one-shot build
container for `static`, the start command for `service`. A per-app cache
volume (`/root/.cache`) and a BuildKit cache trimmed to a size limit keep
rebuilds fast. A start is refused when the disk is nearly full, after one
cleanup attempt. Build and run logs stream to the Apps tab (`app.log`).

For `dev` apps the runner pushes changed files (`app.sync`) instead of a new
tarball, so a dev server's own hot reload does the rest.

## Sleeping and waking

Every minute the hoster reads each app container's network byte counters.
After `HOSTER_IDLE_MINUTES` (default 20) with no traffic it stops the
container and keeps its volumes; the API marks the instance `sleeping`.
A sleeping app has no route, so its host falls through to a catch-all route
on the hoster's wake gateway. The gateway asks the API to start the app
(debounced per subdomain), and answers "Starting…" with a refresh. When the
org is at its cap of running previews, the API stops the one used least
recently. Databases never sleep.

## Databases and volumes

`database` apps (Postgres, MySQL/MariaDB, Redis, MongoDB, SQLite as a file
in a volume) get a volume per environment. The API generates their
credentials once, keeps them sealed, and sends them with every start; the
hoster never stores them. The apps that use a database get its URL in the
variable they name. Volumes survive a project closing and are deleted with
the project. A read-only data browser for preview databases (tables, rows,
Redis keys) can come later over `app.db.query`.

## Who can open an app

`team` apps sit behind forward-auth: the proxy asks the hoster, the hoster
asks the API over its link. A visitor without a ticket is sent to Yard,
signs in if needed, and comes back with a short-lived ticket for that one
host; the hoster turns it into a cookie on that host only. Yard's own
session cookie never reaches an app domain. `link` apps check a share token
(and an optional passphrase) the same way. `public` is opt-in per app and
shown as such in the UI.

As built: a visitor without the host's cookie is sent to the web app's
`/open-app?url=…`, which signs them in if needed and asks
`POST /v1/hosted/auth/ticket`. The API answers only for someone who can see
the project that runs the app at that host, with a ticket (HMAC-signed, five
minutes, for that host only) and a redirect to `<host>/__yard/auth`. The
hoster checks it with the API (`auth.check` over the link) and sets a
host-only cookie. A script sends the ticket as the `x-yard-ticket` header
instead (`yard app ticket <url>`; `yard-shot` does it by itself for the
box's own project), and the proxy strips that header before the app sees it.
`public` is per port (`ports[].visibility`).

## Generated with AI

Writing app settings by hand is the slow part, so Yard drafts them:

1. Select one or more repository blocks on the canvas, then **Set up
   apps**. Pick a prompt template: the built-in "App configuration", or one
   the organization wrote.
2. Yard posts one message to the workspace chat naming the repositories;
   the agent reads each one (the workspace box has read-only clones under
   `repos/`) and answers with one fenced `yard-apps` block per repository.
3. The chat shows one card per repository: the apps found, their kinds,
   ports and commands, warnings ("compose start must name a file"), and a
   diff against the current settings.
4. **Apply** saves it as that repository's overrides (org admins), or
   **Add to repo** starts a project that commits `yard.app.json` on a
   branch for review. The API re-reads the block from the stored message
   rather than trusting the browser, and validates it against the schema.

The template tells the agent what the hoster offers (domain, database
engines, base image, port pool) and the rules: prefer an existing
Dockerfile or compose file, find env names in `.env.example` files, use
`{{secret:…}}` placeholders for credentials only a person can supply, bind
dev servers to `0.0.0.0:$PORT`, mark Expo/Metro as `dev`, write no files.

Prompt templates become a small feature of their own: built-in templates in
`packages/shared` and org templates in a `prompt_template` table (name,
body, version), offered wherever a "start with a template" choice makes
sense (this, Create spec, review). The same mechanism serves both.

## Data model and names

| Kind | Name | Notes |
| --- | --- | --- |
| Tables | `hoster` | mirrors `runner`: scope, org, name, token hash, domain, TLS mode, capabilities, device pin, last seen |
| | `app_config` | id `app_…`; `scope` org / workspace / container, the owner ids, repo, name, `spec` (an `AppSpec`), `disabled` |
| | `app_env` | id `aen_…`; scope workspace / container, optional repo and app, name, value (null when secret), `secret` |
| | `hosted_instance` | id `hin_…`; project, repo, app name, hoster, subdomain, state, source sha, `urls` (one per public port), error, started by, last activity |
| | `hosted_db_credential` | id `hdc_…`; per project, repo and database app; the credentials are sealed in `secret` (`app-db:<id>`) |
| | `workspace.apps_hoster_id` | the hoster a workspace's apps run on; null: an org hoster, else an official one |
| | `prompt_template` | org, name, body, version (later) |
| WebSocket | `/ws/hoster` | the runner link's framing: hello, challenge, proof, welcome, ping, and `rpc.req` / `rpc.res` / `event` (protocol 2) |
| Routes | `/v1/containers/{id}/apps` (list; `{repo}/{name}/{start,stop,restart,reset,logs}`, `{repo}/{name}/db/{tables,rows,query}`, `{start,stop,reset}` for all, `config/{repo}/{name}[/promote]`, `env`), `/v1/workspaces/{ws}/apps` (`{repo}/{name}`, `{repo}/save-as-default`, `env`, `settings`), `/v1/orgs/{org}/repos/{repo}/apps[/{name}]`, `POST /v1/hosted/auth/ticket` | |
| Methods (API → hoster) | `app.start`, `app.restart`, `app.stop`, `app.reset`, `app.network.remove`, `app.status`, `app.logs`, `app.preflight`, `app.db.tables`, `app.db.rows`, `app.db.query` | `hosterMethods` |
| Methods (hoster → API) | `auth.check` | a visitor's ticket for one host |
| Methods (API → runner) | `container.sourceArchive`, `container.pathsExist` | runner 0.10.0 |
| Events | `app.status`, `app.log` | `app.slept`, `app.wake` later |
| Browser events | `app.status`, `app.log` on `ctr:<id>`; `app.config` on `ws:<id>` | |
| Docker names | `yard-app-<instance>`, `yard-net-<project>`, `yard-vol-<project>-<repo>-<app>` | `hostedNames`; an app is `<app>-<repo>` on its project's network |
| UI | an **Apps** tab on the project view, after Git; **Apps** in workspace settings; org default apps under Settings → Repositories; `/open-app` (team app sign-in) | |
| Id prefixes | `hst`, `app`, `aen`, `hin`, `hdc` | |
| Env (hoster) | `HOSTER_DATA_DIR`, `HOSTER_DOMAIN`, `HOSTER_TLS`, `HOSTER_IDLE_MINUTES`, `HOSTER_PORT_POOL`, `HOSTER_DISK_MIN_FREE_GIB` | |

## Order of work

Item 1 is built (todo step 140): enrolment and the `/ws/hoster` link with
device pinning, `yard hoster up | start | status | doctor`, the Hosters page
and `/admin/hosters`, and the hoster serving its own domain by `Host`
(`yard.<domain>`, a built-in `hello.<domain>`, "no app here" for the rest)
with `--tls off` (behind an https proxy) or `--tls manual`. Not yet:
`dns01` / `http01`, the Traefik proxy (it comes with app containers),
`yard hoster service`, and an approval queue for a hoster on a new machine
(today it is refused until an admin presses Reset device). Items 2–7 are
"Hosters, the rest" in the [roadmap](roadmap.md).

Item 2 and the database part of item 5 are built: the runner packs a
worktree's current state (`container.sourceArchive`), the hoster runs
`service`, `static`, `dockerfile` and `database` apps in Docker behind
Traefik with one host per public port, logs (a ring plus the last run's file),
the read-only data browser, reset with or without data, the config layers and
env above, the Apps tab, and the `yard app` commands for agents. Without a
storage bucket the source cannot travel yet (the streamed fallback is not
built), and `compose` is not built.

1. Hoster enrolment, link, `yard hoster up/doctor/start`, Hosters page,
   wildcard routing with one hard-coded static app (proves DNS, TLS and the
   proxy).
2. Source tarballs from the runner, `service`/`static`/`dockerfile` kinds,
   preview per project, Apps tab with logs, `team` visibility.
3. Sockets, dev servers and file sync, Expo, raw TCP/UDP ports.
4. Sleeping and waking, org caps, disk care.
5. Databases and volumes, `compose`.
6. AI-generated settings with prompt templates.
7. Branch environments.

## Open questions

- Caddy instead of Traefik: on-demand TLS with an "ask" hook is built in
  and the config is smaller; Traefik is the one already proven for this.
- Org cap on running previews, and limits per plan.
- Whether `yard.app.json` or the database is the source of truth when they
  disagree on a branch that has not been pushed (current answer: the file on
  the branch, then overrides).
- Hosting from a runner with no bucket: the streamed fallback's size cap.
- Expo Go behind the proxy (see above), and whether native builds (EAS)
  belong here at all.
