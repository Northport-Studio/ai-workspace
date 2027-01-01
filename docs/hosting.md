# Hosting ("apps")

A project's worktree often holds something you can run: a web app, an API,
a socket server, a static site, a database. Hosting gives the team a URL for
that worktree's current state, so a change can be looked at (or tapped
through on a phone) without checking the branch out.

A server that merely runs in a project's box (an agent's `vite dev`) needs
none of this: it opens privately through the API as a port preview
([previews.md](previews.md)), without hosting.

Besides a project's preview, a workspace has **apps of its own**: the same
configs, run from the workspace's own copy of each repository as it is on the
base branch, under `<app>-<workspace>.<domain>`. They are on the workspace's
**Apps** page ([Apps of the workspace](#apps-of-the-workspace)). The same
apps can run again in **environments**, from a branch chosen per repository,
with no project behind them ([Environments](#environments)).

Hosting is a **feature of a runner**. It is turned on and configured in that
runner's settings in Yard (Settings → Runners → the runner → **Hosting**),
and the runner then sets up the routing on its own machine: Traefik, routes
and certificates. The only step outside Yard is pointing DNS at the server,
or nothing at all with a free name on the public edge.

Until this change hosting was a separate daemon (`yard hoster`) with its own
table, token, link and pages. How that was moved over is under
[Migration from hosters](#migration-from-hosters).

The design draws on the "apps runtime" of Eye of Horus, the product Yard grew
out of ([eye-of-horus.md](eye-of-horus.md)). Nothing depends on that
codebase.

What whoever runs a Yard instance needs beyond hosting (the admin feedback
inbox, instance admins, the API's `admin` scope, runners on
a self-hosted Yard) is under [Running a Yard instance](#running-a-yard-instance).

## Hosting as a runner feature

| Part | Where it lives |
| --- | --- |
| Settings: on/off, domain, TLS mode, max apps, free subdomain, "Use for workspaces" | the `runner` row; edited in Yard, pushed to the runner (`hosting.configure`) on every welcome and after every change. The database is the source of truth. |
| Machine-local settings: where the proxy listens, certificate files, ACME email, the Cloudflare token file, the sign-in URL, the tunnel port | the runner's `config.json` → `hosting` (or `RUNNER_HOSTING_*` env), changed with `yard runner hosting set`. They never leave the machine. See [runner.md](runner.md#hosting). |
| Live state: proxy up or down, ports, certificate, Docker, tunnel, last error | reported by the runner (`hosting.state`), shown in the runner's Hosting section and by `yard runner hosting status` |

The runner part is `apps/runner/src/hosting/`:
`index.ts` (the `Hosting` module on the runner's RPC registry, started and
stopped by `hosting.configure`, which answers within about 20 seconds and
reports the rest through `hosting.state`), `proxy.ts` (Traefik), `apps.ts`,
`auth.ts` (forward-auth), `db.ts` (data browser), `logs.ts`, `preflight.ts`
(sources), `tunnel.ts` (the customer's end of an edge tunnel; its body helpers
are `packages/shared/src/protocol/tunnel-mux.ts`), `edge.ts` (the edge server) and `migrate.ts` (old `hoster.json`).
The API part is `apps/api/src/lib/hosting.ts`
(settings, live state, edge labels, tunnel tickets, usage),
`apps/api/src/lib/hosting-domains.ts` (domain
ownership) and `apps/api/src/lib/apps/` (config, lifecycle,
URLs).

**What turning it on does.** With Docker on the machine, the runner pulls
`traefik:v3.4`, starts the `yard-proxy-<id>` container on `listen` (default
`0.0.0.0:443`, plus `:80` for http-01), writes its configuration and serves
its own pages on the `yard-proxy-<id>` network's gateway address only. Turning it
off stops the app containers and removes the proxy; volumes stay until the
apps are reset.

**When it cannot start.** Two different things keep apps off, and each is
said as what it is (`needApps` in `index.ts`, `hostingProblem` in
`apps/api/src/lib/apps/lifecycle.ts`):

- **No Docker** (`no_docker`): `docker version` did not reach a daemon. The
  reason travels with it (`HostingState.dockerReason`, from runner 0.26.0):
  "docker is not on PATH", "no permission to use the Docker socket: …",
  "the Docker daemon is not running or not reachable: …" or "docker version
  timed out after 20 s".
- **The proxy did not start** (`proxy_down`): Docker answers, and a later
  step failed. `lastError` says which: a port another container publishes
  ("port 443 is taken by coolify-proxy: set RUNNER_HOSTING_LISTEN to …",
  found with `docker ps` before the proxy is started), no gateway on the
  `yard-proxy-<id>` network, an image that did not pull, a runner container that
  cannot find its own id. The API refuses a start with "Hosting on the
  runner X could not start: <lastError>" before it reaches the runner.

Neither needs a restart to clear. A configure that ended either way is
tried again by itself, after 30 s and then twice as long each time up to
5 min, until the next `hosting.configure` or until hosting is turned off. A
start that finds no apps probes Docker again on the spot and, when it now
answers, sets hosting up before going on; a start that arrives while a
configure is still running waits for it (up to 30 s). The hello's probe
(`capabilities`) does the same when Docker went from missing to answering.

### Runner in a container

The runner may itself be a container next to the host's Docker
([compose.yml](../compose.yml)'s `runner` profile, or runner-compose.yml; `/.dockerenv`
present). The gateway address of `yard-proxy-<id>` is then the host's, not the
runner's, and the host's bridges are not reachable from it, so hosting does
three things differently:

- it connects its own container to `yard-proxy-<id>` (`docker network connect
  yard-proxy-<id> <own id>`; the id comes from `/proc/self/mountinfo`, else
  `HOSTNAME`), binds its own pages on `0.0.0.0` and tells Traefik to reach
  them at `http://<own container name>:<port>`. The edge server, on an edge
  runner, is reached the same way;
- when an app starts it connects its container to the app's
  `yard-net-<project>` too, so the health check reaches the app at its
  address there, and leaves that network before it is removed;
- it reaches the proxy by name (`yard-proxy-<id>:8001` for the tunnel entrypoint,
  `yard-proxy-<id>:8000` to read the origin certificate) instead of the host's
  `127.0.0.1`.

When it cannot find its own container, `lastError` says "the runner runs in
a container but cannot find its own id: …". The proxy's files are mounted
from the data directory, so that directory must be at the same path inside
and outside the container, as for boxes ([runner.md](runner.md)).

### Runner behind Coolify (or another proxy)

Coolify's own Traefik (`coolify-proxy`), nginx or Caddy may hold ports 80 and
443 of the machine, so `yard-proxy-<id>` cannot have them. The runner handles it:

- **Detection.** When `listenFrom` is `default` and the port the proxy wants
  (443, and 80 with `http01`) is held by someone else, `apply()` goes behind
  it (`detectBehind` in `apps/runner/src/hosting/index.ts`). `portOwner`
  names the holder: `docker ps` first (`portHolder`), then `ss -ltnp`
  (`hostProcessOn`). The runner listens on `127.0.0.1:8443` (the next free
  port when taken), TLS becomes `off`, no :80 is bound, and
  `HostingState.behindProxy` (`owner`, `ownerKind`, `upstream`,
  `bridgeUpstream`, `reason`) tells Yard. An address chosen by the machine
  (`env`, `machine`) or by Yard (`yard`) is kept and the old "port is taken"
  error stands. Detection never picks `0.0.0.0`.
- **Host check.** In this mode the catch-all routers take only the verified
  domains (`yard-catchall` in `hostingConfig`), so any other Host is
  refused by the proxy before routing.
- **Config for the other proxy.** `packages/shared/src/protocol/behind-proxy.ts`
  generates a Traefik file (low-priority `HostRegexp` router, wildcard
  `tls.domains`, service URL = listen address), an nginx block and a
  Caddyfile, after validating the domain (`HOST` rule) and the upstream
  (`host:port`, loopback or private only, never `0.0.0.0`). The API serves it
  from the saved settings and the reported state:
  `GET …/runners/{id}/hosting/proxy-config?flavor=traefik|nginx|caddy&upstream=loopback|bridge`.
  A containerised front proxy cannot reach the host's `127.0.0.1`: the
  settings offer the Docker bridge gateway (`bridgeUpstream`) too.
- **Checks.** `POST …/hosting/test-route` (the "Test route" button) requests
  `https://doctor-xxxxxx.<domain>/.well-known/yard-runner` from the API and
  `diagnoseRoute` (`route-check.ts`) names the cause: DNS, unreachable,
  certificate, no router, upstream, wrong target. `yard runner hosting
  doctor` adds the upstream test from inside the front proxy's container
  (`docker exec <proxy> wget|curl …`) and the same sample host.

- **Doctor.** `apps/runner/src/hosting/doctor.ts` is pure over an injected
  environment and read-only: it states the mode (`host-direct`, `container`,
  `coolify`, `host-proxy`, `standalone`), runs the checks (holder, proxy
  networks and gateways from one `docker inspect`, reachability, exec probe,
  dynamic directory, firewall when readable) and builds a proposal.
  `hosting.doctor.apply` applies only the proposal whose id it is given and
  refuses a stale one. The same report serves `yard hosting doctor`, the API
  (`POST …/hosting/doctor`, `…/doctor/apply`) and the web Hosting doctor.

The product page is
[docs/public/install/behind-proxy.md](public/install/behind-proxy.md); the
setup pages are [coolify](public/install/coolify.md),
[nginx](public/install/behind-nginx.md), [Caddy](public/install/behind-caddy.md),
[Traefik](public/install/behind-traefik.md) and
[by hand](public/install/behind-manual.md).
The choices remain:

- **The public edge (the simple way).** Free subdomain in tunnel mode: apps
  get names on the edge and come in through the runner's outbound tunnel; no
  inbound port, no DNS and no certificate. Not suggested when a custom domain
  is set.
- **A domain of your own, with the other proxy in front.** The automatic mode
  above, and the generated config. The wildcard certificate (DNS-01) stays on
  the front proxy.
- **A free port, without another proxy.** `0.0.0.0:8443` with TLS `manual`
  or `dns01` serves https on that port, but app URLs are written without a
  port, so this only works with a port forward from 443 in front.

Not tried on a real Coolify host from this repository's build environment
(it has no Docker); the fake Docker in `hosting.test.ts`, the generated-config
snapshots and `hosting-behind.test.ts` cover detection, the config, the
doctor's causes and the retries.

**Which runner runs a workspace's apps** (`hostingRunnerFor` in
`apps/api/src/lib/apps/lifecycle.ts`):

1. the runner chosen under "Hosted on" on the workspace's Apps page
   (`PUT /v1/workspaces/{ws}/apps/settings` `{ runnerId }`), if it may host
   for that workspace;
2. else the workspace's own runner, if hosting is on there;
3. else an org runner with hosting on (one whose proxy is up first, then
   one that is online with Docker);
4. else an official runner with hosting on that the org's plan includes
   (**official hosting**, below), only one that can run apps right now.

The edge is **never** chosen. Personal runners serve only workspaces on them
or workspaces their owner created. With none, a start is refused with "No
runner of this organization runs apps. Turn on hosting on one of your
runners (Settings → Runners → Hosting)."

### Official hosting

Instance admins can turn hosting on for an official runner that is not the
edge (Admin → Runners → Hosting, `PUT /v1/admin/runners/{id}/hosting`). It
then runs apps of every organization (`mayHost` in
`apps/api/src/lib/apps/lifecycle.ts`; `standard` and `pro` are labels only):
workspaces that run on it, workspaces that pick it under "Hosted on" (the picker shows it as
official), and, as the last fallback above, workspaces of an org with no
hosting runner of its own. Its domains belong to the instance (`ownerOf` →
`official`): apps get `<app>-<workspace>.<domain>` as on any runner, and
instance admins add, verify or vouch for them.

An official runner is the edge **or** hosts apps, never both: turning
**Public edge** on while it runs apps answers `409 edge_has_apps`.
`maxApps` caps the machine; `maxAppsPerOrg` (official runners only) caps
how many app instances one organization runs there, and a start beyond it
answers `409 official_hosting_full`. The cap is checked by the API at start:
the runner's own quota ledger is one per machine. Apps of different
organizations share the machine as projects of one org already do: each on
its project network (`yard-net-<project>`), team apps behind the per-host
ticket check (security.md).
An org or personal runner with hosting becomes an official hosting runner
when an instance admin promotes it ([runner.md, Promoting a
runner](runner.md#promoting-a-runner)).

### The trade-off, and hosting-only runners

Hosting puts an internet-facing proxy on a machine that may also hold
workspace files and, for the length of a turn, agent credentials. That is
the reason hosters used to be separate. What keeps the two apart on one
machine:

- App containers join only their project's network (`yard-net-<project>`)
  and `yard-proxy-<id>`, never a box network, and never get the host's Docker
  socket. The proxy has no Docker socket either: routes are files.
- Apps never see workspace files. They get a packed copy of the worktree.
- The runner's own HTTP server for forward-auth and its pages listens only
  on the `yard-proxy-<id>` gateway address, not on the public port.

For an organization that wants the old separation, **Use for workspaces**
off (`acceptsWorkspaces = false`) makes a **hosting-only** runner: it is
never picked for a new workspace (`409 runner_hosting_only` when asked by
name) and takes no agent sign-ins. Every former hoster became such a runner.
The edge is one too.

### Apps on the same runner as their workspace

When an app runs on the runner that holds its workspace, the runner packs
the source straight into its hosting directory (`local:<sha>`): no storage
bucket is needed. On another runner the source travels through the org's
bucket as before (signed PUT from the workspace's runner, signed GET from
the hosting one).

### Published ports

Besides apps, a runner with hosting serves ports of its own boxes that a
person published ([previews.md](previews.md#publishing-a-port)): one route
file each (`dynamic/port-<id>.yml`, left alone by the apps' reconcile), to
the runner's own server, which relays into the box. They count with the
apps on the runner's line in the publish dialog. An edge name of a
published port is a `public_host` label like an app's (see [Names on the
edge](#names-on-the-edge)).

## Domains

A runner's hosting serves apps under domains of its own, say
`apps.example.com`, once Yard has seen proof that the runner's admins
control each. Code: `apps/api/src/lib/hosting-domains.ts`.

**Several domains.** A runner can have more than one: every `hosting_domain`
row of the runner that is verified (or in its grace period) serves apps
(`Hosting.usableDomains`), and `runner.hosting_domain` names the **default**,
the one used when a workspace chose nothing. Without a default the runner
serves no domain of its own. `POST …/hosting/domains` `{ domain }` adds one
(pending until verified; the first becomes the default),
`DELETE …/hosting/domains/{domain}` gives one up (the default's place goes to
the next verified one), and `POST …/hosting/verify` checks every one that is
not verified yet. The runner is told all of them
(`HostingSettings.domains`, the default first) and routes a host under any,
with that domain's own wildcard certificate under `dns01`. A runner older than
0.24.0 routes its default only: the API refuses a second domain for it with
`409 runner_update_required`. A domain a runner had before and replaced is
still a row of that runner, so it is served again until it is removed.

**Which domain a workspace's apps are under** (`Apps.addressing`):
`workspace.apps_domain` when it is still on offer, that domain alone. With no
choice, the hosting runner's default, and a name on the edge as well when the
runner gives those out. What is on offer
(`GET /v1/workspaces/{ws}/apps/settings` → `domains[]`): each usable domain of
the runner that hosts (`reach: "direct"`, `proxiedBy: null`), and the edge's
domain when that runner has free subdomains on (`reach` `tunnel` or `direct`
by its public mode, `proxiedBy` the edge runner: the domain belongs to another
runner than the one hosting, which passes every request on). Two customer
runners do not proxy for each other: only the edge forwards.

**Records** shown in the Hosting section, to create at the DNS provider:

| Record | Value | Why |
| --- | --- | --- |
| `_yard-verify.<domain>` `TXT` | `"yard-verify=<token>"` | proves control; the token is issued for this runner |
| `<domain>` `A`/`AAAA` (or `CNAME`) | the server | the runner's own names (`yard.<domain>`, `hello.<domain>`) |
| `*.<domain>` `A`/`AAAA` (or `CNAME`) | the server | every app gets `<name>.<domain>` without a DNS change |

**Verify** (`POST …/runners/{id}/hosting/verify`) looks the TXT record up
now. Until a domain is verified it produces no app URLs.

**Which domains can be claimed** (`validateDomain`, `claim`):

- Not Yard's own domain or a parent of it, not the session cookie's
  domain, and not the edge domain or anything under it.
- Not a domain that is equal to, a parent of, or a child of one **verified**
  for a runner of another organization (or another person, for personal
  runners): `409 domain_taken`. A pending claim blocks nobody.
- Only one runner holds a verified domain (`hosting_domain_verified_uniq`
  on `lower(domain)`). Verifying a domain voids other runners' pending
  claims on it; it never takes one that is verified.

**Rechecks** run on the API's periodic task:

| State | Rechecked | Then |
| --- | --- | --- |
| `pending` | every 5 minutes for 7 days | `failed` |
| `verified` | every 24 hours | after 3 failed checks in a row: `pending` with `graceUntil` = now + 7 days. Routes stay until then and the org's admins are notified; after it, the apps lose those URLs. |

**Admin vouch.** Instance admins can mark an official runner's domain
verified without DNS (`POST /v1/admin/runners/{id}/hosting/domain/vouch`,
method `admin`, audited). It is meant for the edge.

App URLs, one per public port (`hostsOf` / `plannedHosts`), only under a
verified domain or one still in its grace period:
`<app>[-<port>]-<project>-<repo>.<domain>` for a project's preview, and
`<app>[-<port>]-<workspace>.<domain>` for an app of the workspace itself
(`<app>-<repo>-<workspace>` when two repositories of the workspace have an app
of that name), and `<app>[-<port>]-<environment>-<workspace>.<domain>` for an
app of one of its environments (`<app>-<repo>-<environment>-<workspace>` for
twins).

The domain should be a different registrable domain from Yard's own (or at
least not a parent of the Yard cookie domain), so app code served from it can
never read or set Yard's session cookie.

## TLS

Set per runner in Yard (`hostingTls`); the files and tokens it needs stay on
the machine.

| Mode | How | Needs on the machine |
| --- | --- | --- |
| `off` | something in front (a proxy or tunnel) serves https; `listen` is plain http. The settings show it as **Behind another proxy** when a port holder was detected or the listen address is private | nothing |
| `manual` | your certificate and key files, which you renew | `yard runner hosting set --cert … --key …` |
| `http01` | Let's Encrypt, one certificate per router, asked for when the router appears; `:80` serves the challenge and redirects to https | port 80 free; `--acme-email` recommended |
| `dns01` | one wildcard certificate for `<domain>` and `*.<domain>` by DNS-01, Cloudflare only | `--dns-token-file <file>` (0600, a token that may edit the zone), mounted read-only into the proxy as `CF_DNS_API_TOKEN_FILE` |

With `dns01` the wildcard is pinned on the entrypoint (`tls.domains`);
without that Traefik asks for a certificate per router and runs into Let's
Encrypt's 50-per-week limit (Eye of Horus learned this). Certificates are
only ever asked for hosts that have a router, and routers exist only for
hosts under the verified domain or single labels under the edge domain, so
nobody can make the proxy request certificates for random names.

## The proxy

`yard-proxy-<id>` is Traefik v3 in a container (decision 20). The runner writes
its configuration for the file provider:

- **Entrypoints:** `web` on `listen` (read, write and idle timeouts off, so
  WebSockets and dev servers are not cut; every app shares that); `http` on
  `:80` only for http-01, redirecting to https; `tunnel` on
  `127.0.0.1:<tunnelPort>` (default 7481) for the edge tunnel.
- **ACME resolver** `yard-acme`: http-01, or dns-01 with Cloudflare.
- **Routers:** the runner's own names, a catch-all (lowest priority) to a
  "no app here" page, and one file per running instance with one router per
  host, written only once the instance passed its health check.
- **Middlewares:** `yard-team-auth` (forward-auth for `team` hosts),
  `yard-edge-auth` (proxy mode, below), `yard-strip-headers` (drops the
  ticket and signature headers before an app sees them).

Lessons from Eye of Horus kept: Traefik v3's catch-all is
`HostRegexp(`^.+$`)` (the v2 form silently matches nothing); Traefik's own
config files do not expand environment variables; forward-auth does not
forward bodies (`forwardBody` off).

## The public edge

The **edge** gives an app a free name, `https://<label>.yrd.sh`, without a
domain of its own. It is the instance admin's official runner with
**Public edge** on (`hostingEdge`, `PUT /v1/admin/runners/{id}/hosting/edge`),
holding the edge domain (`yrd.sh` on the hosted Yard) verified, usually by
admin vouch, with a `dns01` wildcard certificate.

The edge **forwards only**. It runs no app, holds no source and no database,
and keeps no response bodies. Its work is TLS for `*.<edge domain>`, the
label lookup, rate limits and forwarding. It takes no workspaces, has no
free subdomain of its own, and refuses `app.start` even if one arrived.
Apps always run on the customer's own runner.

A customer runner turns it on with **Free subdomain on yrd.sh**
(`hostingPublicSubdomains`), shown while an edge is online, and picks how the
edge reaches it (`hostingPublicMode`):

### Tunnel (default, no open port)

1. The runner asks the API for a ticket (`hosting.edgeTicket`): signed with
   the API's direct-ticket Ed25519 key, naming the runner, valid one minute.
2. It opens a WebSocket to `wss://edge.<edge domain>/__yard/tunnel` (or the
   API's `EDGE_TUNNEL_URL`) with the ticket in the subprotocol
   `yard-tunnel.<ticket>`, never in the URL.
3. The edge checks the signature with the API keys it got in `welcome`, then
   asks the API once (`tunnel.authorize`), which marks the ticket used and
   returns the labels this runner may serve now.
4. Requests travel as multiplexed streams (frames in
   `packages/shared/src/protocol/tunnel.ts`): 256
   streams per tunnel, 64 KiB frames, a 1 MiB window per stream, request
   bodies up to 50 MB, WebSocket messages up to 1 MiB. The runner sends each
   to its proxy's `tunnel` entrypoint over plain http, with the original
   `Host` and `X-Forwarded-Proto: https`.
5. It reconnects with backoff. No inbound port and no domain are needed.

### Proxy (the runner has a public address)

- The runner's `web` entrypoint is reachable at `hostingPublicOrigin` (a
  host or IP with port). The API checks it like a direct address: it fetches
  `/.well-known/yard-runner` there and checks the answer is signed by the
  runner's pinned device key.
- The proxy's certificate for edge names is self-signed. The runner reports
  it in `hosting.state`; the API sends it to the edge with the labels, and
  the edge pins it.
- The edge signs every forwarded request with `x-yard-edge`: HMAC-SHA256
  over `"<t>\n<host>\n<method>\n<path>"` with a key the API makes anew on
  every `hosting.configure`, accepted within ±300 s. The origin's
  `yard-edge-auth` middleware refuses an edge name without a valid
  signature, so nobody can skip the edge's limits by calling the origin
  directly.

### Trust model

- The edge trusts the API for which labels exist, which runner serves them,
  the limits and suspensions (`edge.labels`, pushed on every app start, stop
  and suspension, so a change applies within seconds). Unknown, stopped and
  suspended labels get the same neutral 404.
- A customer runner trusts the edge only with traffic for its own labels: a
  ticket for runner A cannot open a tunnel that serves runner B's labels.
- The edge never sees a Yard session: it strips `x-yard-ticket` and Yard's
  session cookie (`yard_session`) from requests and responses, and adds
  `X-Robots-Tag: noindex`.
- `team` is the default visibility on edge names too: forward-auth runs on
  the customer's runner, unchanged, with its host-only `__yard_app` cookie.
  `public` is opt-in per port and shown as such.

## Names on the edge

Each public port of an app gets a `public_host` label once, at its first
start with free subdomains on:

- `<app>-<8 random characters from [a-z2-9]>` by default;
- `<app>-<repo>-<org>` when the org opted into readable names
  (Organization settings → General → Readable free subdomains,
  `org.public_readable_names`);
- one DNS label of at most 63 characters, so the single `*.<edge domain>`
  wildcard covers it; reserved words (`www`, `api`, `admin`, `login`, `auth`,
  `status`, …) and brand names as any dash-separated part are refused
  (`RESERVED_EDGE_LABELS`, `RESERVED_EDGE_BRANDS` in
  `packages/shared/src/protocol/hosting.ts`);
- unique, and stable for (project, repository, app, port), so a restart
  keeps the URL; removed when the app is reset without keeping its data.

A port published from a box with a free name gets a `public_host` row too,
with `published_port_id` set and no repository or app: by default
`<project slug>-<port>-<8 characters>` (stable for the project and port), or
`<project slug>-<port>-<org>` with readable names, or a name the person typed
that passes the same checks. It is live on the edge only while the port is
published, and kept until the project is deleted.

The app gets both URLs when the runner also has a verified domain; the Apps
tab marks each as own domain or yrd.sh.

## Names and lookalike labels

`hostLabel` (`apps/api/src/lib/apps/resolve.ts`) never lets a name spell a
domain: dots and a TLD-like tail (`useyard.app`, `useyard-app`) are dropped
and a six-character stable id (`shortId`, `packages/shared/src/slug.ts`) keeps
two names apart, so browsers do not flag `api-useyard-app.<domain>`. Names
without such a tail keep their labels. An app that runs under a label the
rules would now change keeps it (`hostsOf` compares with `hostLabelLegacy`
and the instance's stored `urls`); `ResolvedApp.hostRename` lists the new one
and `renameHost` on start/restart switches, so an address never changes
silently.

## Rate limits and abuse controls

Limits are token buckets on the edge, the same in tunnel and proxy mode.
Defaults (`EdgeLimits`), changed on **Admin → Public hosting**
(`PUT /v1/admin/public-hosting/limits`, instance setting `edge.limits`,
audited):

| Limit | Default | Over it |
| --- | --- | --- |
| Requests per client IP | 300 / min | `429` with `Retry-After` |
| Requests per label | 1200 / min | `429` with `Retry-After` |
| Streams per tunnel | 256 | refused |
| New tunnels per runner | 10 / min | refused |
| Bytes per org per month (UTC) | 10 GB | `429` until the next month |
| Labels per org | 10 | a start is refused, `409 public_name_limit` |
| Request body | 50 MB | `413` |

The edge reports bytes and requests every minute (`edge.usage`); they go
into `edge_usage` and show in the org's Usage (`GET /v1/orgs/{org}/usage` →
`publicHosting`: month, bytes, requests, limits, label count).

**Abuse.** **Admin → Public hosting** (`GET /v1/admin/public-hosting`) lists
every label with its org, app, state and runner, and each org's traffic.
An instance admin can suspend or unsuspend a label
(`POST /v1/admin/public-hosting/labels/{label}/suspend|unsuspend`) or a
whole org (`…/orgs/{org}/suspend|unsuspend`, which also blocks new names),
with a reason. Every action is audited. The edge answers a neutral 404 for
it within seconds.

## What an app is

An **app** is one runnable thing in one repository. A repository can have
several (a web front end, an API, a worker, a database). `AppSpec` in
`packages/shared/src/protocol/hosting.ts`:

| Field | Meaning |
| --- | --- |
| `name`, `repo`, `workdir` | which app, where in the repository |
| `kind` | `service` (a long-running process in a base image), `static` (build, then serve a directory), `dockerfile`, `database`; `compose` is not built |
| `setup`, `build`, `start` | commands |
| `release` | `service`/`dockerfile`: a command run before every start (migrations), in the app's image on the project network with its full env, after the apps it depends on run; a non-zero exit fails the start and the apps that depend on it. Needs a hosting runner with `capabilities.hosting.release` (`409 runner_too_old` otherwise) |
| `baseImage` | for `service`/`static`; default a Bun + Node image |
| `ports[]` | `{ name, port, protocol, public, visibility }`; the first public `http` port is the app's URL |
| `env` | values, `{{secret:NAME}}` references, and references to other apps: `{{app.api.url}}` in the same repository, `{{app.<repo>/<name>.url}}` in another repository of the workspace, `\|urlencode` to encode the address (`{{app.metro.url\|urlencode}}`) |
| `dependsOn`, `databases` | start order, also across repositories (`"backend/api"`): the runner waits until each dependency runs (`HostedAppRequest.after`) before the release step and the start; a `database` app of the same repository binds its connection URL into the apps that use it |
| `deviceLinks` | up to 4 `{ label, url }` a phone opens (a development build's `exp+<scheme>://expo-development-client/?url={{app.metro.url\|urlencode}}`), filled in like `env` while the app and the apps they name run, and shown as QR codes (**Open on a device**, `yard app links --qr`). `javascript:`, `data:` and `file:` links and secrets are refused |
| `healthcheck` | HTTP path or TCP probe; the route goes live only when healthy |
| `restart`, `resources`, `volumes` | on-failure policy; CPU and memory caps; named volumes kept across restarts |
| `visibility` | `team` (behind a Yard sign-in, the default), `public`, or `link` per port. `link` is public at `<app>-<10 random characters>` (under the domain and on the edge), kept in `public_host` across restarts and a closed project, new after **New link** (`POST …/rotate-link`) or a reset without data. Runners are sent it as `public`. Under an `http01` domain the name is in Certificate Transparency logs, and the app's row and `yard app list` say so |

**Web** (`http`) and **sockets** (`ws`) are routed by host name; `PORT`,
`HOST=0.0.0.0` and `PUBLIC_URL` are set, upgrades pass through, and no
timeouts cut them, so Metro's hot reload works through an app's address. Raw TCP/UDP ports are not built (see
[What is not built](#what-is-not-built)).

## Where settings live

In the database, never in the repository, in three layers. A lower layer
replaces an app **as a whole** (no field-by-field merge, so what runs is easy
to read):

| Layer | Scope | Who edits | Purpose |
| --- | --- | --- | --- |
| Org default | org + repository | org admins | "Save as org default": every workspace that has the repository inherits these apps |
| Workspace | workspace + repository | workspace members | **The source of truth.** Every project in the workspace sees the same apps |
| Project | project + repository | project members (the agent proposes apps as chat cards a person confirms; `yard app config set` when asked) | Try a new app, or change one, on one branch. **Promote to workspace** when it is ready |

All projects read the workspace layer, so an app added from project A shows
up in project B at once (an `app.config` event on the workspace channel makes
open Apps tabs reload). When B's worktree lacks the app's `workdir` (or its
`Dockerfile`), the app is **Not on this branch** and Start is refused
(`not_on_branch`): the API asks the workspace's runner
(`container.pathsExist`) when it lists apps, and the hosting runner checks
the source again (`app.preflight`) when it starts. An app inherited from a
higher layer is hidden in a lower one by a row with `disabled: true`. The org
default is inherited live: editing an app in a workspace writes a workspace
row over it, and never changes the org default or another workspace.

Any workspace member may edit the workspace layer. Its commands run only in
app containers on the hosting runner, never in a box or on the API.

**Env** resolves per instance, the later winning: what the API injects
(`PORT`, `HOST`, `PUBLIC_URL`, `PUBLIC_URL_<PORT>`, `YARD_HOSTING_DOMAIN`, `YARD_HOSTING_DOMAINS`, `YARD_APP_<NAME>_URL` /
`_HOST` for sibling apps, and each bound database's URL), the app's `env`
defaults, workspace env, project env (`app_env`; a row may be for every
repository, one repository, or one app). No value is personal, so whoever
starts an app gets the same env. Secret values are sealed in `secret`
(`app-env:<row id>`), never returned by the API (`{ secret: true, set: true }`;
`set: false` for a secret row that has no sealed value yet, which an app
proposal makes for a key only a person has)
and redacted from logs by the runner. `{{secret:NAME}}` resolves to a secret
env value called `NAME` in the workspace or project layer, else to the org
secret `app:NAME`; `{{app.<name>.url}}` to a sibling app's URL
(`{{app.<name>.host}}` to its name on the project's network). Links reach
apps of the same repository.

**Dev servers and host allowlists.** Vite, SvelteKit, Next.js, Webpack and
Angular dev servers accept only `localhost` unless told otherwise, so an app
whose `start` runs one answers "Blocked request. This host is not allowed" at
its hosted address. `YARD_HOSTING_DOMAIN` is injected into every app that has
a host: the domain its address sits under (`apps.example.com`, or the edge's
`yrd.sh`), without a leading dot. It is the runner's domain when one is in
use, else the edge's. `YARD_HOSTING_DOMAINS` lists, comma-separated, every
domain the workspace's apps may be served under: the one in use first, then the
hosting runner's other usable domains (Domains, above) and the edge's. It
follows the domain system: a domain added to the runner, or the workspace
switched to another one, is in it at the app's next start, with no change to
the repository. An env row or `spec.env` entry of the same name wins.
The repository's own config reads it; a leading dot allows the domain and every
subdomain:

```js
// vite.config.js (SvelteKit: the same, in its vite.config)
import { defineConfig } from "vite";

const domains = (process.env.YARD_HOSTING_DOMAINS ?? process.env.YARD_HOSTING_DOMAIN ?? "").split(",").filter(Boolean);

export default defineConfig({
  server: {
    // a leading dot allows the domain and every subdomain of it
    allowedHosts: domains.map((d) => `.${d}`),
  },
});
```

Yard's own web app does this in `apps/web/vite.config.ts`, for `vite dev` and
`vite preview`.

- Next.js: `allowedDevOrigins: process.env.YARD_HOSTING_DOMAIN ? [`*.${process.env.YARD_HOSTING_DOMAIN}`] : []` in `next.config.js`.
- Webpack: `devServer: { allowedHosts: [".yourdomain"] }`, built from the variable the same way.
- Angular: `ng serve --allowed-hosts ".$YARD_HOSTING_DOMAIN"` (`start` runs through `sh -c` with the app's env, so the variable expands) or `allowedHosts` under `serve` options in `angular.json`.

`vite preview` has its own `preview.allowedHosts`. The app-setup generator
mentions the allowlist in the card's `why` and never edits the repository.

**Env seen from the app.** `renderEnv` (`apps/api/src/lib/apps/resolve.ts`)
also returns, for every variable, where its value comes from and whether
something is missing, so nothing else re-derives it:

| Source | What it is |
| --- | --- |
| `injected` | `PORT`, `HOST`, `PUBLIC_URL*`, `YARD_HOSTING_DOMAIN(S)`, `YARD_APP_*` |
| `database` | a bound database's URL (secret; made at the database's first start) |
| `link` | the app's own default that points at a sibling app |
| `spec` | another default of the app's config |
| `row` | an `app_env` value, with its layer (workspace, project) and scope (all apps, the repository, this app) |

Status is `ok`, `needs-value` (a secret row nobody typed a value for, or a
`{{secret:NAME}}` with no value) or `broken-link` (a placeholder or a
database binding that names an app that is not there, or `{{app.x.url}}` of
an app with no URL). It is used in four places:

- `GET /v1/workspaces/{ws}/apps/{repo}/{name}/env` and
  `GET /v1/containers/{id}/apps/{repo}/{name}/env` answer the list
  (`AppResolvedEnv`), what needs attention first, a secret's value left out
  and a link's template in `raw`. The app's config dialog on the Apps page (`ConfigDialog`) shows it as
  **Environment**, grouped by source.
- `PUT …/apps/{repo}/{name}/env/{var}` `{ value, secret }` sets one variable
  as a row of that app's own in that layer (the workspace's, or the
  project's, which wins), and `DELETE` takes it away again, so the app gets
  what it inherits. Editing an inherited value or one of the app's defaults
  in the dialog does this; nothing is merged into the app's config.
- Each app in a list carries `envIssues` (`ResolvedApp`), shown on its row as
  "2 need a value"; counting unseals nothing (which secret rows hold a value
  is read from the store's names).
- A start is **not** refused for it. The API sends the line with the start
  (`HostedAppRequest.notices`, runner 0.26.0) and the runner writes it at the
  top of the app's log: `missing: STRIPE_SECRET_KEY (needs a value),
  PUBLIC_API_URL ({{app.api.url}}: no app named api)`.

`yard app env <repo>/<app>` in a box prints the same list (`apps.env`). The
flat **Environment** list (the workspace's Apps page, a project's Env panel)
stays for values of all apps and of a repository; it is grouped by what a
value applies to, each app's group opens that app's own Environment, and a
secret without a value reads **Needs a value**.

## Browser to sibling app

A web front end runs in two places: its server (build, SSR) and the person's
browser. Only the first is on the project network. Sibling apps reach each other
there by alias (`<app>-<repo>`), a name a browser cannot resolve.

| Caller | Placeholder | Resolves to |
| --- | --- | --- |
| Browser code (`PUBLIC_*`, `VITE_*`, `NEXT_PUBLIC_*`) | `{{app.api.url}}` | the hosted URL, `https://…` |
| Server-side code (SSR, workers, jobs) | `{{app.api.host}}` plus the port | the internal alias, only inside the project network |

Never use `localhost` or a container name for another app. The framework bakes
a browser variable in at build time or reads it from a runtime config; set the
variable name it expects. A relative path such as `/api/...` only works when the
web app proxies it.

```json
{ "web": { "env": { "PUBLIC_API_URL": "{{app.api.url}}/api/v1" } },
  "api": { "env": { "CORS_ORIGIN": "{{app.web.url}}" } } }
```

The API must allow the web app's hosted origin (CORS); the `CORS_ORIGIN` line
passes it through the API's `env`. Yard marks a `PUBLIC_*`-style variable that
links to a `host` in the app's environment list.

### 502 checklist

1. `yard app env <repo>/web`: does the browser variable hold the hosted URL, not a `host` or `http://api:3000`?
2. Open the browser's network tab and read the URL of the failing call: is it the API's hosted URL, or a relative path on the web app?
3. `yard app logs <repo>/api`: is the API up and healthy? A route goes live only after the health check passes.
4. A CORS error instead of a 502: the API's allowed origin must be `{{app.web.url}}`.

## Previews

One environment per project worktree, started from the project's **Apps**
tab or by the agent, stopped when the project closes, deleted (with its
volumes) when the project is deleted. The workspace's Apps page lists the
ones that are not stopped.

### Port previews of a box

A server the agent starts in a project's box opens through a domain of its
own, set as `PREVIEW_URL` on the API (for example
`https://preview.example.com`), with `*.preview.example.com` pointing at the
API and a wildcard certificate. A local Yard uses `preview.localhost` by
itself. Without it the Ports view lists the ports and says previews are not
set up. See [Open a server running in a project](public/features/ports.md).

## Apps of the workspace

An instance with no project: `hosted_instance.container_id` null and
`workspace_id` set, one per workspace, repository and app. It reads the
workspace layer over the org defaults (never a project's own layer) and is
keyed by the workspace's id where a preview is keyed by its project's: the
network `yard-net-<workspace>`, the volumes, the database credentials
(`hosted_db_credential.workspace_id`) and its names on the edge
(`public_host.workspace_id`, asking for `<app>-<workspace>` first).

- **Source.** The workspace's runner packs `repos/<repo>`, the workspace's own
  copy, which is read-only and sits on the base branch
  (`container.sourceArchive` and `container.pathsExist` with `slug: null`,
  runner 0.24.0). An older runner cannot: the list says so in `blocked` and a
  start answers `409 runner_update_required`. An app whose folder is not on
  the base branch yet is "not on this branch", as in a project.
- **Follows the base branch.** When a fetch moves the workspace's copy to a
  new head (GitHub's push webhook, a fetch someone asks for, or a pull request
  merged through Yard, which fetches the base branch at once), every app of
  that repository that is not stopped restarts with the new source, in
  dependency order (`Apps.followHead`, hooked on `Repos.headChanged`).
  Databases keep running; a stopped app stays stopped.
- **Routes** mirror a project's: `GET /v1/workspaces/{ws}/apps/view` (the
  apps with their instances, and `previews`), `POST …/apps/{repo}/{name}/start|stop|restart|reset`,
  `POST …/apps/start|stop|reset`, `GET …/apps/{repo}/{name}/logs`, and
  `GET …/apps/running` (the sidebar's count).
- **Events.** `app.status` goes to the workspace's channel with
  `containerId: null`. A project's instance is announced there too (with its
  `containerId`), so the page's list of previews follows. Log lines of a
  workspace app are not broadcast: the page reads `…/logs?since=` while the
  log is open.
- **Who can open it.** A `team` app of the workspace opens for whoever can
  open the workspace (`mintTicket` / `checkTicket` find the workspace through
  the instance).
- **Who can open a preview.** `workspace.apps_preview_visibility` (`team` or
  `public`, "Who can open them" on the page) is the default for the hosts of
  a preview at its next start: a port's own `visibility` wins, then an app
  that says `public`, then this.

## Hosted app objects and their page

A hosted app made from the **Apps** page (`/:org/:scope/apps`) is an object:
a `.app` bundle in the project with an `app.yaml` (`yard/app@1`, `AppBundle`
in `packages/shared/src/objects/app.ts`) and a row in `app`
(`apps/api/src/v1/hosted-apps.ts`). The list's name links to the app's own
page, `/:org/:scope/apps/<id>` (A71), with five tabs kept in `?tab=`:

- **Overview**: status, project, runner, access, saves, idle stop, address,
  uptime and the latest starts. Restart, Start and Stop are in the header,
  and ⌘K has "Restart" and "Open its logs" while the page is open.
- **Logs**: the app's own lines, the proxy's requests and the starts, as in
  the list's panel (`AppLogs`).
- **Config**: `app.yaml` as text, saved through
  `PUT /v1/objects/{id}/file?path=app.yaml` with its `mtimeMs` as the base,
  so a newer copy is a conflict and not overwritten. A file that does not read
  as `yard/app@1` is refused with the schema's errors. A save takes effect at
  the next deploy. A password is never in the file. ConfigDialog stays the
  editor for the repository-layer `AppSpec` in the workspace apps above.
- **Ports**: each port of `app.yaml` with its address (the first one on the
  app's URL, the others on `<subdomain>-<name>`), who may open it and its
  forwards.
- **Data**: what the app keeps (`persistence`), its volumes, the seed folder
  of a `reset_daily` app and the bundle's deploy records. The volumes' live
  contents need a runner method that does not exist yet.

The tabs read `GET /v1/apps/{id}/config` (`HostedAppConfig`, `ws.view`): the
API reads `app.yaml` on the project's runner (`objects.read`) and parses it,
filling in port defaults. With the runner away it answers `online: false`
and nothing else.

On a phone (under 640 px) the list is one column. Picking a row opens its
panel in a bottom sheet with **Open page**. The app page's tabs scroll
sideways, and Stop moves off the header. The `apps` e2e journey
(`e2e/apps.test.ts`) covers both widths.

App hosting is part of Yard: the old **App hosting** mod is folded into Apps
(O59, `FOLDED_MODS.hosting` in `packages/shared/src/mod/fold.ts`, plan step
DM41), and its old addresses redirect to the Apps page. Its API routes
(environments, env values, previews) are core routes in `apps/api/src/v1`.

## Environments

Named sets of instances of the workspace's apps with no project behind them
(roadmap (149), Hosting 7), for a staging copy or a branch pushed outside
Yard. Made, changed and deleted on the Apps page or through
`/v1/workspaces/{ws}/app-environments` (`apps/api/src/v1/app-environments.ts`,
`apps/api/src/lib/apps/environments.ts`). The routes are not under
`…/apps/environments`: the config routes `…/apps/{repo}/{name}` would match
that too.

```schema
## app_environment | A named set of instances of a workspace's apps (apps/api/src/db/schema/apps.ts)
id | text | pk | `apenv_…`
org_id | text | not null, → org
workspace_id | text | not null, → workspace | cascade
name | text | not null | "Staging"
slug | text | not null | `[a-z0-9-]{1,20}`, unique per workspace; goes in the addresses
created_by | text | → user | set null
created_at | timestamptz | not null, default now()
updated_at | timestamptz | not null, default now()

## app_environment_source | The branch an environment runs of one repository
environment_id | text | pk, → app_environment | cascade
repo_id | text | pk, → repo | cascade
branch | text | | Never the base branch: no row means the base
head_sha | text | | The commit its apps were last packed from
gone_at | timestamptz | | Since when the branch is not on the remote
```

`hosted_instance`, `hosted_db_credential`, `public_host` and `app_env` have an
`environment_id` (cascade). An environment's rows have it with `workspace_id`
and no project; the workspace's own rows have neither, and their partial
unique indexes say `environment_id is null`.

- **Owner.** `AppsOwner` is a project, `{ workspace }` or
  `{ workspace, environment }`. With an environment, `ProjectContext.key` (and
  so the network `yard-net-<env>`, the volumes, the source's bucket key) is
  the environment's id, `owned()` selects its rows, and the instance upsert
  targets `hosted_instance_environment_app_uniq`.
- **Config and env.** The workspace layer over the org defaults, as for the
  workspace's own apps; it has no config layer of its own. Its env rows
  (`app_env.scope` `environment`) are the layer over the workspace's, shown as
  `layer: "environment"`.
- **Source.** `container.sourceArchive` and `container.pathsExist` with
  `slug: null` and a `branch` (runner 0.50.0, `ENVIRONMENTS_RUNNER_VERSION`)
  use the tree of `refs/remotes/origin/<branch>` in the workspace's copy as it
  was last fetched; the working copy is never staged or checked out. The name
  is checked twice: by the contract (`GitBranchName`, `isGitBranchName`, a 400
  before any runner call) and by the runner (`git check-ref-format
  --branch`). No such branch: `branch_not_found`, which the API answers as
  `409 branch_gone` and records in `gone_at`. An older runner blocks an
  environment on another branch (`runner_update_required`); one on the base
  branch runs as the workspace's own apps do.
- **Follows its branch.** On the base branch it restarts with the
  workspace's own apps (`Apps.followHead`, one environment at a time). On
  another branch: after every successful fetch of the repository
  (`Repos.synced`), `Apps.followBranches` asks the workspace's runner for the
  heads as last fetched (`repo.branches` without auth) and restarts the
  running apps of each environment whose branch moved from `head_sha`.
  Stopped apps stay stopped, databases keep running. A branch that is gone
  sets `gone_at` and restarts nothing. A start records `head_sha`.
- **Changing a branch** (`PATCH …/{env}` with `sources`) restarts that
  repository's running apps on the new branch.
- **Delete** resets every instance without keeping data (containers,
  volumes, database credentials, edge labels), removes the network, the
  sealed secrets of its env rows and then the row, whose cascade takes the
  rest. A runner that is offline refuses it while instances are left.
- **Events.** `app.status` on the workspace's channel carries
  `environmentId`; `app.environments` says the list changed. The sidebar's
  running count includes environments.
- **Limits.** 10 per workspace (`409 too_many_environments`); a slug in use
  is `409 slug_taken`.

## Source and builds

The API never builds anything. The **workspace's runner** makes the source:
`git stash create` gives a commit of the worktree's current state, including
uncommitted changes, without touching it; `git archive` of that commit (minus
`.git` and `node_modules`) goes either straight into the hosting directory
(`local:<sha>`, same runner) or to the org bucket through a signed PUT, which
the hosting runner fetches through a signed GET. `sourceSha` lets the hosting
runner skip a rebuild when nothing changed.

Builds run on the hosting runner with `docker build`: the repository's
`Dockerfile` for `dockerfile` apps, a generated one from the base image and
the commands for `service` and `static`. Build and run logs stream to the
Apps tab (`app.log`).

## Databases and volumes

`database` apps (Postgres, MySQL, Redis) get a named volume per
project. The API generates their credentials once, keeps them sealed
(`hosted_db_credential`), and sends them with every start; the runner never
stores them. The apps that use a database get its URL in the variable they
name. Volumes survive a project closing and a restart, and are deleted with
the project or by a reset without **Keep data**.

**Data browser.** The Apps tab's **Browse data** lists a database's tables,
pages through rows and runs read-only queries (`app.db.tables`,
`app.db.rows`, `app.db.query`); a query that writes is refused.

## Logs

Each instance keeps a ring of recent lines and the last run's log file on the
hosting runner (`logs.ts`); the Apps tab and `yard app logs` read them
(`app.logs`) and follow new lines (`app.log` events).

## Who can open an app

`team` apps sit behind forward-auth: the proxy asks the runner, the runner
asks the API over its link. A visitor without the host's cookie is sent to
the web app's `/open-app?url=…`, which signs them in if needed and asks
`POST /v1/hosted/auth/ticket`. The API answers only for someone who can see
the project that runs the app at that host, with a ticket (HMAC-signed, five
minutes, for that host only) and a redirect to `<host>/__yard/auth`. The
runner checks it with the API (`auth.check`) and sets a host-only
`__yard_app` cookie, so a sibling app's cookie grants nothing. A script sends
the ticket as the `x-yard-ticket` header instead (`yard app ticket <url>`;
`yard-shot` does it by itself for the box's own project), and the proxy
strips that header before the app sees it. Yard's own session cookie never
reaches an app domain. `public` is per port (`ports[].visibility`).

## Generated with AI

**Set up apps** (the workspace's Apps page, or a project's empty Apps tab)
starts a workspace chat of its own: the agent reads the repositories and
proposes the apps, which the chat shows as one card. **Configure apps** on it
opens a dialog where a person edits and confirms each app and picks **This
project** or **Whole workspace**; apps kept in a project show an "Only in this
project · Promote to workspace" badge until promoted. Drafting several repositories at once with
prompt templates is open work in the [roadmap](roadmap.md).

A proposal comes with its env (`APPS_ACTION` in
`apps/api/src/lib/chat/prompt.ts` tells the agent how to sort every variable
the app reads):

- **Links and plain values** are in `spec.env`: a sibling app's URL as
  `{{app.<name>.url}}` plus the path the code expects (a web app's
  `PUBLIC_API_URL` is `{{app.api.url}}/api/v1`, an API's `APP_URL` is
  `{{app.web.url}}`), `{{app.<name>.host}}` for traffic inside the project,
  and plain values that differ from the code's default. Databases and Redis
  are bound with `databases`, never written as a connection string.
- **Secrets** are in the action's `secrets` (`AppSecretProposal`), by name
  only. One with `generate: { bytes, encoding, prefix? }` is made when the
  card is confirmed (`saveProposedSecrets` in `apps/api/src/lib/apps/env.ts`):
  random bytes (16 to 64), `base64`, `hex` or `base64url`, after the prefix,
  sealed under `app-env:<row id>` and returned to nobody. One without
  `generate` becomes a secret row with no sealed value, shown as **Needs a
  value** until a person types it. Both are `app_env` rows of that one app
  in the layer the card saves to. A name that already has a row applying to
  the app (in that layer, or for a project in the workspace's too) is left
  alone, so confirming again never replaces a key.
- **Optional integrations** (keys the code runs without) are left out and
  named in the reply.

The card lists the env values (a link reads "→ api URL"; one that names no
proposed app is marked) and the secrets ("Generated on save" or "You set this
after saving"); a generated one can be switched to **I'll paste my own**,
which saves it without a value. A malformed secret entry is dropped from the
proposal, not the app with it (`parseChatActions`).

## Web calls api

A `team` app's cookie (`__yard_app`) is host-only, so code in a browser on
`web-….` that calls `api-….` carries no cookie for the api host and is sent
to sign-in; the browser reports it as a CORS error. Server-to-server calls
over the project network (`http://{{app.api.host}}:<port>`) are not affected.
Three patterns work:

1. **Same-origin path (default for generated setups).** Set `forward` on the
   web app's port: `{ "name": "web", "port": 5173, "forward": [{ "path": "/api",
   "app": "api" }] }`. The runner's proxy then sends `<web host>/api/…` to the
   `api` app over the project network (the path prefix is stripped, `port`
   picks one of the api's ports, else its first public one), behind the web
   host's own sign-in. The browser calls `/api` (`PUBLIC_API_URL=/api`); nothing
   is written in the web app, whatever its framework, language or static
   build, and the api stays `team`. A WebSocket upgrade goes through the same
   route. The path is matched before the web app sees the request, so the web
   app cannot use that path itself. A Vite or SvelteKit dev server still needs
   `server.allowedHosts` for the hosted domain.
2. **App-level proxy.** The web app's server forwards the path itself
   (`API_PROXY_TARGET=http://{{app.api.host}}:3000`: Vite `server.proxy`, a
   SvelteKit hook, Next `rewrites`). Use it when the api needs a different path
   than the one the browser sends, or the web app must add to the request.
3. **Server-side calls.** Load data in `+page.server.ts`, route handlers or
   server actions, which reach the api by `{{app.api.host}}`.
4. **Public api with its own auth.** Set the api port's `visibility` to
   `public` and use `{{app.api.url}}` in the browser variable. Anyone can
   reach it: it needs its own authentication and CORS for the web origin.

Yard's own repository hosted this way (`apps/web` with `dependsOn: ["api"]`)
uses pattern 2 with no setup: when Yard injects `YARD_APP_API_HOST`, the web's
Vite dev server forwards `/api` to `http://<api host>:8787` (`API_PROXY_TARGET`
or `API_PROXY_PORT` override it) and the app calls `/api` unless
`VITE_PUBLIC_API_URL` is set; the API, given `YARD_APP_WEB_URL`, takes the web's
address for `PUBLIC_WEB_URL` and `WEB_ORIGINS` and `<web>/api` for
`PUBLIC_API_URL`, unless they are set.

The setup generator (`APPS_ACTION` in `apps/api/src/lib/chat/prompt.ts`)
proposes pattern 1 for a web app with a `dependsOn` api. On every start,
`browserLinkNotes` (`apps/api/src/lib/apps/resolve.ts`) writes a note at the
top of the app's log when a `PUBLIC_*`, `VITE_*` or `NEXT_PUBLIC_*` variable
holds `{{app.<name>.url}}` of a sibling: for a `team` app that the browser will
be sent to sign-in, for a `public` one that it needs its own auth and CORS.

## Data model and names

| Kind | Name | Notes |
| --- | --- | --- |
| Tables | `runner` hosting columns | `hosting_enabled`, `hosting_domain`, `hosting_tls` (`off`/`manual`/`http01`/`dns01`), `hosting_max_apps`, `hosting_public_subdomains`, `hosting_public_mode` (`proxy`/`tunnel`, default `tunnel`), `hosting_public_origin` (+ `_status`, `_checked_at`, `_error`), `hosting_edge`, `accepts_workspaces`, `hosting_capabilities` (docker, maxApps, last error) |
| | `hosting_domain` | id `hdm_…`; runner, domain (lower case), token, status `pending`/`verified`/`failed`, method `txt`/`admin`/`migrated`, verified at, last checked, last error, `failed_checks`, `grace_until`; unique `lower(domain)` where verified |
| | `public_host` | id `phn_…`; label (unique, one DNS label), org, project, repo, app, port, `suspended_at`, `suspended_reason` |
| | `edge_usage` | org, month (`YYYY-MM`), bytes, requests |
| | `org` | `public_readable_names`, `public_suspended_at`, `public_suspended_reason` |
| | `app_config` | id `app_…`; scope org / workspace / container, the owner ids, repo, name, `spec` (an `AppSpec`), `disabled` |
| | `app_env` | id `aen_…`; scope workspace / container / environment, optional repo and app, name, value (null when secret), `secret` |
| | `hosted_instance` | id `hin_…`; project (or `workspace_id` with no project: an app of the workspace itself), repo, app name, `runner_id`, subdomain, state, source sha, `urls` (one per public port), error, started by, last activity |
| | `hosted_db_credential` | id `hdc_…`; per project (or workspace, or environment), repo and database app; sealed in `secret` (`app-db:<id>`) |
| | `app_environment`, `app_environment_source` | id `apenv_…`; an environment of a workspace and the branch it runs per repository ([Environments](#environments)); `environment_id` on `hosted_instance`, `hosted_db_credential`, `public_host` and `app_env` |
| | `workspace.apps_runner_id` | the runner a workspace's apps run on; null: chosen as above |
| | `workspace.apps_domain`, `workspace.apps_preview_visibility` | the domain its apps are under (null: the runner's default), and who can open a preview started from now on |
| Routes | `GET\|PUT /v1/orgs/{org}/runners/{id}/hosting`, `POST …/hosting/verify` | org admins; the same under `/v1/me/runners/{id}/…` (owner) and `/v1/admin/runners/{id}/…` (instance admins, official runners) |
| | `PUT /v1/admin/runners/{id}/hosting/edge`, `POST /v1/admin/runners/{id}/hosting/domain/vouch` | instance admins |
| | `GET /v1/admin/public-hosting`, `PUT …/limits`, `POST …/labels/{label}/suspend\|unsuspend`, `POST …/orgs/{org}/suspend\|unsuspend` | instance admins, audited (`apps/api/src/v1/public-hosting.ts`) |
| | `POST …/hosting/domains`, `DELETE …/hosting/domains/{domain}` | another domain for a runner, and giving one up; under the same three prefixes |
| | `/v1/containers/{id}/apps…`, `/v1/workspaces/{ws}/apps…` (incl. `settings`, `view`, `running` and the lifecycle of the workspace's own apps), `/v1/workspaces/{ws}/app-environments…`, `/v1/orgs/{org}/repos/{repo}/apps…`, `POST /v1/hosted/auth/ticket` | |
| Methods (API → runner) | `hosting.configure`, `edge.labels`, `app.start`, `app.restart`, `app.stop`, `app.reset`, `app.network.remove`, `app.status`, `app.logs`, `app.preflight`, `app.db.tables`, `app.db.rows`, `app.db.query` | `hostingMethods`, merged into the runner link's methods; also `container.sourceArchive`, `container.pathsExist` |
| Methods (runner → API) | `auth.check`, `hosting.edgeTicket`, `tunnel.authorize` | `hostingApiMethods` |
| Events (runner → API) | `app.status`, `app.log`, `hosting.state`, `edge.usage` | `hostingEvents` |
| Link | `/ws/runner`, protocol 3 | `RunnerCapabilities.hosting = { docker, maxApps }`; an older runner has no hosting |
| Tunnel | `wss://edge.<edge domain>/__yard/tunnel`, subprotocol `yard-tunnel.<ticket>` | frames in `protocol/tunnel.ts` |
| Docker names | `yard-proxy-<id>` (container and network), `yard-app-<instance>`, `yard-net-<project>`, `yard-vol-<project>-<repo>-<app>`; for boxes `yard-box-<workspace>` and, with Docker inside containers, `yard-ws-<workspace>` | `hostedNames`; every network gets a subnet of `RUNNER_NETWORK_POOL` (`apps/runner/src/net-pool.ts`, 10.213.0.0/16 in /24s by default). A project's network goes when its last app stops, on reset, and in the runner's sweep (start and health check) of its networks no app is on; a box network goes with the workspace's last box |
| Files on the runner | `<data>/hosting/` (proxy config, sources, logs, `hosting.json`: the last settings minus the edge key, and state, for the CLI) | |
| UI | runner settings → **Hosting** (with "More domains"); admin runner settings → **Public edge**; **Admin → Public hosting**; the project's **Apps** tab ("Runs on"); the workspace's **Apps** page (its own apps under "Base branch", "Hosted on", Environments, Domain, Project previews, Environment); `/open-app` | the Hosters pages are gone; their old URLs redirect to Runners. The Apps tab of workspace settings moved to the Apps page |
| Id prefixes | `hdm`, `phn`, `app`, `aen`, `hin`, `hdc`, `apenv` | |

## Migration from hosters

Migration `0047` in `apps/api/drizzle/` moved the
database over; nothing has to be done by hand:

- Every `hoster` row became a `runner` row with the **same id**, scope, org,
  name, token hash, device pin and last seen, with hosting on, its domain and
  TLS mode, and `acceptsWorkspaces = false`. Old `yhs_` tokens keep working,
  now on `/ws/runner`; `hosted_instance.hoster_id` became `runner_id` and
  `workspace.apps_hoster_id` became `apps_runner_id`, so existing instances
  still point at it.
- Each hoster domain became a `hosting_domain` row, `verified` with method
  `migrated`: it was already serving apps. The daily recheck applies from
  then on, so its TXT record has to be added within the grace period. Of two
  overlapping domains in different orgs the older keeps `verified` and the
  newer goes `pending`; the migration logs each case
  (`RAISE NOTICE hosting_domain_overlap`).
- Official hosters became official runners with hosting on and
  `acceptsWorkspaces = false`. Under the new rule they serve no customer
  apps: their running instances keep running until the next stop or
  restart, after which the workspace needs a runner of its own (the Apps tab
  says so). A start on another runner resets the old instance there, with
  its data kept. The admin can turn such a runner into the edge.
- The `hoster` table is dropped.

On the machine (`apps/runner/src/hosting/migrate.ts`), on
the first start after `yard update`:

- `<data>/hoster/hoster.json` is read: `listen`, `cert`, `key` and `webUrl`
  go into the runner's `config.json` → `hosting`; the API URL and token too
  if the machine had no runner of its own, so it reconnects as the same
  (hosting-only) runner.
- The file becomes `hoster.json.migrated` and `<data>/hoster` moves to
  `<data>/hosting`.
- `yard hoster up|start|status|doctor` stay for one release as an alias
  that prints the new command. `start` (what a hoster's service ran) runs
  `yard runner start`; if the machine also has a runner of its own with a
  different token, it says that runner hosts now and exits 0, and the former
  hoster shows as a separate hosting-only runner to remove once its apps
  have moved.

## Running a Yard instance

What whoever runs a Yard instance needs and the people using it do not. The
product docs (`docs/public`) are written for people using Yard; setting up
and administering an instance is here and in [deploy.md](deploy.md).

### In-app feedback and the admin inbox

What people send with the Feedback button, an agent's suggestion card or
`yard feedback` goes to the instance's admin inbox, **Admin → Feedback**
(`apps/web/src/routes/(app)/admin/feedback`). Instance admins see
everything sent, with who sent it and from which page, and mark each item
as seen or done. Reports about the environment are labelled
**environment** and show the runner's details; those an agent sent itself
are labelled **sent by an agent**.

An instance admin can have it arrive in a workspace as well, and work on it
there next to the feedback from that workspace's own form and API:

1. Open **Admin**, then **Feedback**.
2. Under **Also send to a workspace**, choose the workspace it should go
   to. The list has the workspaces you have edit access to.
3. Choose **Connect** and confirm.

Only instance admins see this setting. A workspace's own Feedback page
does not show or change it.

From then on every new item also arrives in that workspace, labelled
**Yard app**, with the sender's name and email address, the page, and the
runner's details when it has them. What is in the admin inbox at that
moment is brought along; what is archived there stays there.

In the admin inbox, each item then has **Open in workspace**, which opens
the workspace's Feedback page at that entry. Projects and prototypes are
made there, with the buttons on the entry; the admin inbox lists what was
made from an item as links, so you see it is being worked on.

An item has one state: marking or archiving it in the workspace does the
same in the admin inbox, and the other way round. Deleting the entry in
the workspace leaves the item in the admin inbox.

Everyone who can open the workspace can read these entries, so choose a
workspace whose members may see who sent what. Only one workspace is
connected at a time: choosing another and **Move here** moves it.
**Disconnect** stops new items arriving; the entries already there stay.

### Instance admins in the app

- **Shared runners.** On a runner shared by every organization, chat turns
  start in order. The queue's **Start now** and **Change limit** links show
  only to instance admins (on an organization's runner they show to the
  people who manage it).
- **Runner load settings.** Instance admins can change a runner's **Load**
  settings and retry its failed queue, as organization admins and the owner
  of a personal runner can.
- **Names on yrd.sh.** Instance admins can suspend a name or an organization
  used for abuse; it then answers "not found". See
  [Rate limits and abuse controls](#rate-limits-and-abuse-controls).

### API address and the `admin` scope

A self-hosted Yard's API lives under `/v1` on its own `PUBLIC_API_URL`
instead of `https://api.useyard.app`.

API keys have one scope beyond `read`, `write` and `runners`: `admin`, for
instance administration (`/v1/admin`). It is only on an instance admin's
personal key.

### Runners on a self-hosted Yard

A runner connects to `https://api.useyard.app` unless told otherwise. For a
self-hosted Yard:

- `yard runner up --token <token> --server <url>`: with `--token`, the API to
  connect to.
- `yard runner config set api <url>`: point an existing runner at another
  API. The token is checked against it first.

The install script's own `--server <url>` option, and downloading the script
from the instance's API, do the same at install time.

## Operations tasks (not code)

For the hosted Yard's edge on `yrd.sh`:

- **Public Suffix List.** Submit `yrd.sh` to the PSL. Until it is listed,
  browsers treat all `*.yrd.sh` names as one site: an app could set a cookie
  for `.yrd.sh` that every other app's visitors send. Yard's own cookies are
  safe either way (another domain; host-only `__yard_app`), but customer
  apps' cookies are not isolated from each other until then. See
  [security.md](security.md#hosting-and-the-public-edge).
- **DNS for `yrd.sh`:** `yrd.sh`, `*.yrd.sh` and `edge.yrd.sh` → the edge
  runner's machine, and the `_yard-verify` record (or an admin vouch).
- **Wildcard certificate:** the edge runner on `dns01` with a Cloudflare
  token file for the `yrd.sh` zone (`yard runner hosting set
  --dns-token-file …`), then **Public edge** on in its admin settings.

## What is not built

Open work is in the [roadmap](roadmap.md); out of scope for this design:

- A port setting that routes `<web host>/api/*` to a sibling api, authenticated by the web host's cookie ([Web calls api](#web-calls-api)).
- More than one edge, edges by region, or choosing among edges.
- Custom domains on the edge (a customer's own domain CNAME'd to `yrd.sh`).
- DNS providers other than Cloudflare for `dns01`.
- Raw TCP/UDP through the edge (it carries HTTP and WebSocket only), and raw
  ports in general.
- A per-org quota for official hosting enforced on the machine itself.
- The rest of the old plan: sleeping and waking, `compose`, dev servers with
  file sync (Metro gets a project's changes at a restart, not live), building
  Expo development builds (EAS), AI-drafted settings for several repositories
  with prompt templates. Branch environments are built ([Environments](#environments));
  their config layer of their own, pinning one to a commit or tag, promoting
  a build from one to another and copying data between them are not.
- Moving the runner's direct address behind the same Traefik. A direct
  address and hosting cannot share `:443`; `yard runner doctor` and
  `yard runner hosting doctor` report the clash.

Which address the runner listens on behind an existing proxy, and how to read a 502: [Behind an existing proxy](public/install/behind-proxy.md#existing).
