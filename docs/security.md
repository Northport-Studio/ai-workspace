# Security

What Yard protects, where the boundaries are, and what is knowingly left
open. For the runner's own trust model see [runner.md](runner.md#trust-model).

## What is at stake

- **Tenant data**: canvases, uploads, specs, chats, and the source code of
  mounted repositories.
- **Credentials**: people's GitHub tokens and agent-account sign-ins, an
  organization's bucket keys, runner tokens, sessions.
- **Machines**: runners execute agents and repository code.

## Boundaries

| Boundary | Enforced by |
| --- | --- |
| Browser ↔ API | Session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` over https; only its SHA-256 is stored). An allowlist of web origins for CORS, and an origin check on every state-changing request and every WebSocket upgrade. |
| Organization ↔ organization | Every org, workspace, container and chat route resolves the caller's membership first. Not being a member answers `404`, the same as "does not exist", so ids cannot be probed. |
| Roles inside an organization | Org `owner` / `admin` / `member`; workspace `owner` / `editor` / `viewer`. Insufficient role answers `403`. |
| Personal runner ↔ everyone else | A personal runner's owner owns the workspaces on it; everyone else, organization admins included, is capped to `viewer` (or `editor` if the owner allows it), in `effectiveWorkspaceRole`. Only the owner can place a workspace or an agent sign-in on it. |
| API ↔ runner | The runner dials out and authenticates with a token (stored hashed). The API only sends a runner work for workspaces placed on it; a runner's events and requests about a workspace it does not host are ignored or refused. |
| Runner ↔ box | One POSIX uid and one group per workspace, home mode `2770` (other workspaces cannot enter it); boxes run as that uid with all capabilities dropped, `no-new-privileges`, a process limit and no Docker socket. Paths from the API are resolved component by component so symlinks cannot leave the workspace. Each workspace's boxes are on a bridge network of their own (`yard-box-<workspaceId>`), never Docker's default one, so a box cannot reach another workspace's or organization's boxes; a `DOCKER-USER` rule the runner adds at start drops what those networks send to the cloud metadata address (`169.254.169.254`, `fd00:ec2::254`; `RUNNER_BLOCK_METADATA=0` turns it off). |
| Member ↔ member inside a box | Each person who works in a workspace has a member uid of their own there (`apps/runner/src/posix/accounts.ts`), with the workspace's group as its primary group. Their terminals and agent turns run as it (`docker exec -u`), with their own `$HOME` and a run directory (`/home/members/<member>/`, mode `0700`, outside the workspace and in a directory only the runner can change) for the turn's credentials and their `yard` requests. Another member's process gets `EACCES` on that directory and on `/proc/<pid>/environ` of their processes, which hold the box session and any agent API key. Workspace files stay shared: group-owned, setgid directories, every box process under umask `002`. Bun creates dependency directories `0755` whatever the umask, so the box's `bun` (`docker/box/yard-bun.sh`) gives the ones an install made `g+w`, and the runner gives the workspace group `g+rwx` on every directory under a worktree's `node_modules` roots after the deps cache restores them and before a turn or terminal (`shareNodeModules` in `apps/runner/src/container/deps-cache.ts`: directories only, opened without following links, owners and files untouched). `scripts/check-runner-isolation.ts` proves it on a Docker runner. |
| Runner ↔ workspace files | The runner itself (usually root) reads and writes files in homes the workspace user controls, who can swap any of them for a symlink at any moment. It does so only through `apps/runner/src/fs/safe.ts`: a file is opened once with `O_NOFOLLOW` (and `O_NONBLOCK`) and the inode it got is proven to be inside the root (`/proc/self/fd`); directories are opened once and listed, renamed into and removed from through that fd, so a parent swapped for a link after the check changes nothing; writes go to a fresh `O_EXCL | O_NOFOLLOW` file in the opened directory, renamed into place. Block ids and file paths in canvas documents are validated by the schema before they become file names. |
| Inside a workspace | Every member reads every board, tab, doc, chat and file of a workspace, with what their workspace role allows (viewers read, editors change); there is no list on a single board, tab or doc (removed in #435, migration `0109`). The workspace channel `ws:<id>` only carries text-free notices about chats; a chat's text goes on `chat:<id>` to people who may open its workspace (`chatAccess`). To keep material from someone, keep it in another workspace: the workspace is the boundary, in the app and in the box alike. |
| Live connections ↔ access | Access is checked when a socket subscribes and again whenever it changes: removing a member, changing a role or a grant, disabling an account, ending sessions, revoking an API key, deleting an organization, a personal runner's owner turning "others can edit" off publish `access.changed` (across API processes). Subscriptions that no longer pass end, sockets opened with an ended session close, a terminal whose opener can no longer edit the workspace (or whose API key is gone) ends with every process it started, on the relay and on a runner's own address alike, and a preview's cached access is forgotten and its open sockets close. Open terminals are also checked once a minute, for what runs out with no event (a key that expires). A disabled account has no access anywhere, box sessions included. |
| Browser ↔ a preview of a box port | The API answers `<port>-<project>-<id>.<PREVIEW_URL domain>` itself and relays to the box over the runner's link ([previews.md](previews.md)). A five-minute HMAC ticket for one host becomes a host-only `__yard_preview` cookie; every request checks it and the person's workspace access (cached 30 s, forgotten when their access changes, which also closes their open sockets). Yard's cookies never reach the box's server and it cannot set them. Nothing opens a port on the runner. |
| API ↔ bucket | An organization's bucket key is sealed to its vault: a runner holding it signs, the API builds every object key. Browsers only ever get short-lived signed URLs for one object. Yard's own account bucket keys stay in the API's environment. |

Accounts waiting for early access (`signup.requiresApproval`, see
[deploy.md](deploy.md#early-access)) are refused by `requireAuth` with
`403 pending_approval` on every route except their own account, whether the
request carries a session or an API key; the check reads the user row on each
request, so approval needs no new sign-in.

`apps/api/src/v1/authz.test.ts` checks the first three rows for **every**
route: each operation in the OpenAPI document must be listed with a policy,
and is called as an anonymous visitor, a member of another organization, a
viewer, a member and an admin. A new route without an entry fails the test.

## Secrets

Customer credentials are sealed so that **only the organization's runners can
open them** (decision 22). If the API, its database, a backup, its logs or its
`MASTER_KEY` leak, an attacker gets accounts, org names, titles and similar
metadata, and no database passwords, agent sign-ins, bucket keys, webhooks,
integration keys or app and monitor secrets.

- **The org vault.** Each organization has one X25519 keypair. The API keeps
  only the public half (`org_vault`). The private half lives in the memory of
  the org's runners, and at rest only wrapped for each runner's own X25519 key
  (`vault_grant`, `<dataDir>/vault.key`). The API stores a runner's encryption
  key only when the runner's pinned Ed25519 device key signed it. A runner
  other than the first gets the vault only after an org admin approves it on
  the Computers page, which shows its fingerprint; a holder runner wraps the key
  for it. Official runners get it when a workspace of the org is placed on one.
- **Sealed at the source.** The browser, the box `yard` command and runners
  seal a value (`packages/shared/src/vault`: ephemeral X25519, HKDF-SHA256,
  AES-256-GCM, all WebCrypto) before it reaches the API, bound to its row as
  additional data (`secret:<scope>:<owner>:<name>`). The API stores the
  `yv1.…` envelope (`sealed_secret`, `SealedStore`), which has no `open`.
- **Opened only on a runner, only for the call.** Agent turns, monitor runs,
  insight queries, app starts, bucket presigning, alert webhooks and Mistral
  transcription get the envelope and the runner opens it. A runner without
  the vault answers `vault_missing`; with no holder online, a call answers
  `vault_unavailable`. Incident evidence is masked from results the runner
  already masked (`vault.redact`), never by the API opening a secret.
- **Revoking and rotating.** Deleting a runner, refusing its new machine or
  "Revoke vault access" deletes its grant. A revoked machine still knows the
  key it had, so "Rotate vault" has a holder make a new keypair and seal every
  envelope again; the API swaps the rows in one transaction.
- **Resetting.** When no online runner opens the key (every holder lost it,
  or none could load it), "Reset vault" has an online runner make a new
  vault; the old vault's envelopes are deleted, since nothing can open them,
  and the runners approved for it are approved for the new one, for the same
  encryption key. The API refuses it (`vault_reachable`) while a holder that
  reported loading the key (`vault_grant.loaded_at`) is online.
- **Still under the master key** (AES-256-GCM, `MASTER_KEY`, the file at
  `MASTER_KEY_PATH`, or generated on first start in development, bound to
  owner and name): Yard's own secrets (two-step material, the ticket and
  CLI-login keys) and personal GitHub tokens, which the API uses for its own
  GitHub calls. Secrets saved before the vault are moved into it by
  `apps/api/src/lib/vault-migrate.ts` as soon as a holder is online; with
  `CUSTOMER_SECRETS_SEALED=1` the master-key store refuses every other name.
- **What it does not cover.** Code running as the API could hand browsers a
  false vault key or approve a runner of its own; comparing fingerprints shows
  it, nothing prevents it. Runners operated by Yard that hold an org's vault
  can open its secrets. Chats, comments, check output and insight results are
  content and stay readable to the API. If every holder runner loses its data
  directory, sealed secrets are gone and are entered again.
- Never returned by the API after they are saved (bucket secret keys and
  tokens are write-only).
- GitHub tokens reach a runner for one git command, through that command's
  environment. On a Docker runner that command runs as a job of its own (the
  box's user, files and network, its own process namespace, no run
  directory), so nothing in the box can read the token from `/proc`. Agent credentials reach a runner for one turn and are removed
  after it. Neither is written to the workspace.
- An agent turn gets an installation token that can only read the
  repositories mounted in the workspace (`contents: read`), or none; never a
  person's own token, since what a turn reads can steer it (decision 24).
  A terminal's shell gets the same read-only token, never its opener's own
  (decision 26): an agent steered by what it read runs in the same box, and
  what a workspace runs (a hook, a script) acts as whoever runs it. Pushing from a terminal is `yard git push`, which Yard does with
  the person's token; a turn's session cannot push. Only the opener types in
  a terminal or causes a token to be minted: other editors may watch a shared
  terminal, view-only. The token is in that process's environment only (`YARD_GIT_TOKEN` answered by
  `GIT_ASKPASS`; a shell also gets `GH_TOKEN` and `GITHUB_TOKEN`, an agent
  turn does not and its `gh` config directory is empty), never in a file or
  in git's config, scrubbed from the runner's log and from what the turn
  sends to the chat. A shell keeps the token it started with until it exits.
- `askpass.sh` hands the token only to `YARD_GIT_HOST` (the API's GitHub
  host, stamped on every token it sends) over https, and only when git's
  prompt names exactly `https://<host>` or `https://<user>@<host>`: a remote
  the box points elsewhere, a port, a path, another user or anything
  percent-encoded gets an empty answer.
- Pushes and fetches from Yard go to the repository's URL as the API stores
  it, never to `origin` (a fetch names the URL and writes
  `refs/remotes/origin/*` with an explicit refspec; the runner refuses a
  token sent without that URL, `remote_url_required`). Every git command
  that carries a token ignores the box user's `~/.gitconfig`
  (`GIT_CONFIG_GLOBAL=/dev/null`), runs no hooks and no fsmonitor, follows
  no redirect, allows only https (and file in tests), and starts through
  `yard-git-auth.py`, which reads the repository's config (includes
  followed, the whole of it) and execs git in the same process. It is
  refused with `git_config_redirect` when that config rewrites URLs
  (`insteadOf`), sets a `pushurl`, a proxy, a TLS override or a remote
  helper, or cannot be read. The box can still change its config in the
  moment between that check and git reading it: a rewritten URL then still
  meets `askpass.sh`, but a proxy with a TLS override set in that instant is
  not covered yet.
- What a box asks Yard to do on GitHub (`yard worktree fetch`, `yard worktree
  add`, `yard project create`) uses the
  organization's installation token, never the person's own: read-only to
  clone and fetch (`github_needs_person` without an installation).
- Installation tokens are minted for their use only: read-only contents of
  one repository to clone and fetch, of the mounted ones for a turn, and
  contents write on the one repository the history mirror pushes to.
- Linking a GitHub App installation needs the installing person's GitHub
  account to see it (`GET /user/installations`), else `github=not_yours`.
  Connecting a GitHub account is bound to the browser that started it by a
  ten-minute `HttpOnly` cookie holding a hash of the OAuth state.
- A mod's OAuth (`apps/api/src/lib/mods/oauth.ts`) is an authorization code
  flow with PKCE, bound to the starting browser the same way (a cookie with a
  hash of the state, checked on the callback). The workspace's computer swaps
  the code for the token and seals it for the org vault before it comes back,
  so the API stores `OAUTH_<PROVIDER>` like any mod secret without being able
  to read it; refreshing happens on the computer too.
- Box sessions, for the `yard` command inside a box, are put in an agent
  turn's or a terminal's environment, never in a file: a request file in
  `/run/yard/cli` carries a proof instead (the session's public half, a
  nonce, and an HMAC keyed with its signature over the nonce and the
  request's digest), which the API takes once, within ten minutes. Each
  session is signed, expires (6 h for a turn, 12 h for a terminal) and names
  one person, one workspace and one project; a terminal's holds only while
  its terminal is open. The API accepts one only as `box.call` from the
  runner hosting that workspace, for that workspace and project, and
  re-checks the person's access on every call. Only a fixed list of
  operations exists (`packages/shared/src/protocol/box-cli.ts`). Read off a
  box, a session is no use anywhere else. Inside the box it is in the
  environment of the person's own processes (their member uid) and in their
  own run directory, which no other member's process can read. A terminal's
  session acts as the person who opened it; nobody else gets one for it.
- Integration keys (Mistral, …) are called from a runner holding the vault,
  never from the API. A person's key serves only them; an organization's
  serves only its members, and only when the request names that organization.
- Agent output is scrubbed of token-shaped strings before it is stored.
- Sessions, invite tokens, runner tokens and verification codes are stored
  as hashes. Passwords are Argon2id.
- A sign-in code mailed to the verified address backs up a passkey or an
  authenticator app (it is never a second step on its own). It is stored as
  a hash on the half-done sign-in (in memory, 5 minutes) and shares its
  limit of five wrong tries. It is on by default; turning it off needs the
  password, turning it back on needs a mailed code.

## API keys

- `yard_pk_…` (personal) and `yard_ok_…` (organization): 32 random bytes and
  a CRC32 checksum, so secret scanners can recognise them and a mistyped key
  is refused before the database is asked. Only the sha256 is stored; the
  secret is shown once.
- Sent as `Authorization: Bearer`. A request that carries a session cookie is
  a browser and is authenticated by the cookie alone. A bearer request with
  no cookie skips the origin guard (it cannot be forged across sites) but not
  CORS, which still only allows the web app's origins.
- What a key may call is decided before any route runs (`keyRefusal`):
  scopes (`read` for GET, `write` otherwise, `runners` for runner routes,
  `admin` for `/v1/admin`, only on an instance admin's personal key), and a
  deny-list no key passes: managing keys, the session and password, passkeys
  and two-step settings, agent sign-ins, connecting GitHub, approving a CLI
  sign-in, claiming the instance, accepting invites; and no writes to who
  belongs to an org or a workspace (members, invites, sharing), to storage
  credentials and buckets, to people on `/v1/admin/users`, or
  deleting an org. A leaked key cannot make itself permanent, keep access
  through someone it invited, move files elsewhere, or take the account over.
- Keys the CLI signs in with expire after 90 days. A CLI sign-in nobody
  finished is swept: its row goes and a key that was approved but never
  picked up is revoked. An admin's "sign out everywhere" and disabling a
  person revoke their keys too. Creating, rotating and revoking keys, and
  approving a CLI sign-in, are in the audit log; audit payloads drop fields
  named like secrets and anything shaped like a token (Yard's own included).
- A key acts as its owner (an org key as the admin who made it) with the
  role that person has now, so it never keeps what its owner lost. An org
  key reaches only its organization (404 elsewhere) and none of the person's
  own settings, and acts with at most its own role.
- Rotation makes a new secret; the old one keeps working for the grace
  period chosen (0 to 30 days). Revoked and expired keys answer 401. Each key
  is rate-limited (600 requests a minute) and records when and from where it
  was last used.
- `yard login` is a device-code sign-in: the terminal shows a code, the
  person confirms it in a browser where they are signed in, and the CLI,
  polling with a device token, receives a personal key once. The key waits
  sealed until it is picked up, and the row is marked before the key is read,
  so two polls cannot both receive it.
- Yard for desktop's "Sign in with your browser" works the same way, for a
  session instead of a key: the window keeps a secret, the browser shows a
  code and confirms it (audited), and the window's next poll within a minute
  of that gets a session of its own, once. The browser's session is never
  copied, a disabled account is refused at redemption, only hashes of the
  code and the secret are stored, and API keys cannot use the routes. As
  with any device flow, a person talked into confirming a code someone else
  started gives that someone a session; the code on both screens and the
  warning beside it are what guards against that.

## Direct runner domains

- A runner with an address of its own accepts browsers only with a ticket the
  API signed (Ed25519) for that runner, one person, one workspace, one
  purpose, valid for a minute. It verifies the signature itself and then
  asks the API once (`direct.authorize`), which refuses a used or expired
  ticket and a person who lost access since. Session cookies and API keys
  never reach a runner.
- Tickets travel in a WebSocket subprotocol or an `Authorization` header,
  never in a URL, and are not logged. Only the web app's origins are
  answered; each address is limited to 120 requests a minute.
- The address is checked against the device key the runner is pinned to, so
  another machine (or another runner) cannot pose as it.

## Local direct

Yard for desktop's window reaches the runner on its own computer without the
relay. The runner of `yard desktop` (or one with `RUNNER_LOCAL_DIRECT=1`)
runs a second direct listener on `127.0.0.1` with a random port, reported to
the window over the control pipe, never written to a file. The ticket rules
are those of direct runner domains, plus:

- The listener binds loopback only and answers only a `Host` of
  `127.0.0.1`, `localhost` or `[::1]` with its own port (421 otherwise), so a
  page that rebinds its own name to 127.0.0.1 is refused. It ignores
  `X-Forwarded-For`.
- Every request but `/.well-known/yard-runner` needs an `Origin` that is one
  of the web app's origins: a local program without one gets 403, a ticket
  or not. Private network access preflights are answered for those origins
  only.
- The API issues a local ticket (`local: true`, no URL) only when the
  workspace's runner said in its hello that it listens, with the same role
  rules and the same 404 across organizations as any ticket, and returns
  the runner's pinned device key with it.
- The page sends the ticket only after the listener signed a fresh nonce
  with that key, so another program that took the port first never sees a
  ticket. Any failure sends the page to the relay for five minutes.
- Files use the same `file` tickets as direct runner domains (`GET /files`,
  read through the runner's own `fs.readStream` and its jail). Uploads are
  loopback only, with an `upload` ticket the API issues from
  `POST /v1/workspaces/{ws}/uploads` (`local: true`, editors, at most the
  relay's 50 MB). The ticket signs the upload's path and size, chosen by the
  API as for any upload: `PUT /files` refuses another path or another
  `Content-Length`, and writes through `fs.writeStream`, so the jail, the
  size check and the write beside the target apply as for a relayed upload.
  An upload ticket opens nothing else, and a file ticket cannot write.
  Completing the upload only reads the file back for the search index.
- App logs stream from the runner that hosts the app with a `logs` ticket
  (local only) that names one app instance; the API issues it to anyone who
  can read that app's log through the relay.
- Project previews are served on the listener at
  `<port>-<project id>.localhost:<listener port>`, the only hosts besides
  loopback it answers, and with no `Origin` check (a page loads its own
  scripts). A `preview` ticket names one project and one port; the API
  issues it to anyone who can see the workspace, as for the preview domain.
  It is the one ticket that travels in a URL (`/__yard/auth?ticket=…`),
  because a frame or a tab sends no header: it is good once, for a minute,
  for that host only, and the answer is a redirect with
  `Referrer-Policy: no-referrer` to a path on the same host. The listener
  then sets a random host-only cookie (`HttpOnly; Secure; SameSite=None;
  Partitioned`, twelve hours, kept in memory) and asks the API
  (`direct.recheck`) at most every 30 s whether the ticket's person still
  has the workspace on this runner. `__yard_local_preview`, `yard_session`
  and `__yard_preview` never reach the box, and the box cannot set them.
  All `*.localhost` previews on one computer are one site, the same
  exposure as previews sharing the preview domain. Only the sign-in counts
  against the 120 requests a minute.
- The shell does not grant WebView2's local network access prompt itself:
  where an engine blocks the loopback request, terminals and files use the
  relay. A failed local upload goes through the relay with the same upload.

## Hosting and the public edge

Hosting is a runner feature ([hosting.md](hosting.md)), so a runner with it
on runs an **internet-facing proxy** (Traefik) on a machine that may also hold
workspace files and, during a turn, agent credentials. What limits that:

- The proxy has no Docker socket: routes are files the runner writes, one
  router per host, only for hosts under the runner's **verified** domain or
  its single-label names on the edge. Certificates are only asked for those.
- App containers join only `yard-net-<project>` and `yard-proxy-<id>`, never a
  box network; they get a packed copy of the source, never the workspace.
- The runner's own server (forward-auth, its pages) listens on the
  `yard-proxy-<id>` gateway address only.
- An organization that does not want this on a workspace machine turns
  **Use for workspaces** off on a separate runner (hosting-only).
- Domains are proven by a DNS TXT record with a token issued for that
  runner. Nobody can claim a domain, a parent or a child of one another org
  (or person) verified (`409 domain_taken`); Yard's own domain, its cookie
  domain and the edge domain are refused.

- **Behind another proxy.** When another proxy holds 80/443 the runner
  listens on `127.0.0.1` (never `0.0.0.0` by detection), refuses any `Host`
  outside the verified domains in the proxy's catch-all, and the generated
  config for the front proxy is validated (a private upstream, plain names)
  and holds no token. Traefik's file provider is host-trusted: whoever can
  write its dynamic directory can route any host. Only the front proxy
  should reach the upstream port (firewall, Docker's `DOCKER-USER` chain):
  [behind-proxy.md](public/install/behind-proxy.md#security).

**Who can open an app.** `team` apps (the default, on the edge too) use
forward-auth: a five-minute HMAC ticket for one host, checked with the API,
turned into a host-only `__yard_app` cookie, so one app's cookie grants
nothing on another. The ticket header (`x-yard-ticket`) and the edge
signature are stripped before an app sees the request. Yard's session cookie
never reaches an app domain.

**The edge as a shared surface.** The edge on `yrd.sh` is one official runner
serving every organization's free names. It forwards only: no app, source,
database or response body is kept on it. It strips `x-yard-ticket` and
Yard's session cookie (`yard_session`) from requests and responses, adds
`X-Robots-Tag: noindex`, rate-limits per client IP, per label, per tunnel,
per runner and per org, and answers a neutral 404 for unknown, stopped and
suspended names. Instance admins can suspend a name or an org (audited).
The edge runs no apps.

**Official hosting as a shared surface.** An official runner with hosting on
(not the edge) runs apps of many organizations on one machine. They are kept
apart the way projects are: each app joins only its project's network
(`yard-net-<project>`) and the runner's proxy network, never a box network or
the host's Docker socket; a `team` app is reached only with a ticket the API
issues for that host to someone who may open that workspace
(`apps/runner/src/hosting/auth.ts`), so a member of another org is refused;
and the per-org cap (`maxAppsPerOrg`) keeps one org from filling the
machine. What one org's app can do to the machine itself (CPU, memory, disk)
is bounded by the container limits only.

**Cookie isolation on `yrd.sh`.** All free names share one registrable
domain. Until `yrd.sh` is on the Public Suffix List (an operations task),
browsers let an app set a cookie for `.yrd.sh` that is then sent to every
other app on it: customer apps are not isolated from each other's cookies.
Yard's own cookies are not affected (Yard runs on another domain, and
`__yard_app` is host-only). Apps that keep sessions should use their own
domain until then.

**Tunnel tickets.** A customer runner opens its tunnel with a ticket the API
signed (Ed25519, the direct-ticket key) that names the runner and lasts one
minute. It travels in the WebSocket subprotocol, never in a URL. The edge
checks the signature, then asks the API once (`tunnel.authorize`), which
refuses a used ticket and returns only that runner's labels: a ticket for one
runner cannot serve another's names.

**Proxy mode.** The edge connects to the runner's public address over https,
pinning the self-signed certificate the runner reported, and signs every
request with `x-yard-edge` (HMAC-SHA256 over time, host, method and path,
±300 s, a key the API rotates on every `hosting.configure`). The runner's
proxy refuses an edge name without a valid signature, so the edge's limits
cannot be skipped by calling the origin directly. The address itself is
checked like a direct address, against the runner's pinned device key.

## Rate limits

Sign-in (per account and per address), sign-up, verification codes, invites,
uploads, agent sign-ins, chat messages, container creation and screenshots.
Limits live in `apps/api/src/lib/rate-limit.ts` and are counted in the
database, so they hold across restarts and instances. Behind a proxy
(`TRUST_PROXY`), the address is the `X-Forwarded-For` entry the proxy added
(`TRUST_PROXY_HOPS` from the right, one by default), never one the client wrote.

## Response headers

The API sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, a `default-src 'none'` content security
policy, `Cache-Control: no-store`, and HSTS in production over https.
Workspace files are served with `sandbox` and, unless they are plain images,
as downloads, so an uploaded HTML or SVG file cannot run script on the API's
origin.

The web host sends `X-Frame-Options: SAMEORIGIN` and `frame-ancestors 'self'`
(`deploy/Caddyfile.web`). A pane shows doc, sheet, prototype and monitor
pages in a frame of the app itself, so the app must be able to frame its own
pages; no other site can, which keeps clickjacking out. The API, public doc
shares, status pages and the feedback form still refuse every frame.

## Untrusted content

- Uploads and repository files are treated as hostile: see above for
  serving; file names are sanitised; sizes are capped.
- Markdown in notes and chat is rendered without raw HTML.
- A link block can show its page live ("Show page"). The frame is sandboxed
  (`allow-scripts allow-same-origin allow-forms allow-popups
  allow-popups-to-escape-sandbox`, never top navigation), sends no referrer
  and loads lazily. Only http(s) pages of other origins are framed: never the
  web app's or the API's own origin, where script plus same-origin could lift
  the sandbox. The web host's CSP allows `frame-src https:` for this and
  nothing else changed; whether a site refuses frames (`X-Frame-Options`,
  `frame-ancestors`) is read from its headers by the link preview, in the box.
- A view's `frame` (a mod's custom element, or one the AI writes in a chat)
  loads `/view-frame.html` in an iframe sandboxed `allow-scripts` only, so it
  runs in an opaque origin: no cookies, no storage, no access to the app.
  The page is not a `srcdoc` (that would inherit the app's CSP, which rightly
  blocks inline code); it has a policy of its own, served with `sandbox
  allow-scripts` and `frame-ancestors 'self'`, so even opened on its own it
  has an opaque origin. It acts only inside a sandbox and only on its
  parent's message: it writes the frame document it is sent over itself, and
  that document's own CSP narrows scripts to the mod's files and network to
  the hosts the mod lists (none by default). The app's own CSP is unchanged.
- A mod action that writes, or reaches an `ask` step, runs only with a
  server-issued approval (`mod_approval`, `apps/api/src/lib/mods/approvals.ts`):
  5 minutes, single use (consumed by one conditional UPDATE), bound to the
  action, a hash of its canonical inputs, the place and the person, and only
  issued to someone who may run it (edit for a write action). A client's
  `approved: true` alone is refused with `needs_approval`. The approval
  proves a fresh yes by that person's session or key, not that a human
  clicked: a script holding their key can mint one.
- A mod's `script` step runs on the workspace's computer, in a fresh job of
  the workspace's box (`mods.script`, `apps/runner/src/mods-script.ts`):
  none of the workspace's files, its own `/tmp`, no network unless the mod
  lists hosts, a time limit and a 1 MB cap on input and output. With hosts,
  the job gets `HTTP(S)_PROXY`/`ALL_PROXY` pointing at an allowlisting
  CONNECT/forward proxy the runner starts for that step
  (`apps/runner/src/egress-proxy.ts`). The proxy resolves each name itself,
  refuses private, loopback and link-local answers unless the address is
  listed as itself (or the computer is self-hosted, never metadata),
  connects to the address it checked, answers 403 and logs
  `egress_blocked` otherwise. With Docker on Linux the job runs on a
  per-workspace `--internal` bridge (`yard-egress-<ws>`) whose only reachable
  address is the proxy on its gateway; Docker Desktop cannot bind that
  gateway, so such a step fails closed. Without Docker the variables are
  set but nothing stops a script from ignoring them. `http` steps
  (`mods.http`) use the same check and pin the address for each hop. The
  mod's
  secrets reach it sealed and are opened on the computer, filled in just
  before it starts and masked in what it prints. An `ai` step is one turn of
  the running person's agent with no tools; its prompt is bound from the
  run's scope, never its secrets.
- Prompt injection: text on the canvas and in repositories reaches agents.
  Every agent CLI runs without asking before it acts (Claude Code with
  `--permission-mode bypassPermissions`, Codex with
  `--dangerously-bypass-approvals-and-sandbox`, Cursor with `--force`, ACP
  agents with every request approved by `yard-acp.ts`): a turn runs with
  nobody at the keyboard, and a prompt it cannot answer would only stall it.
  The box is the boundary instead. An agent can only act inside its box, as
  the workspace user, on that workspace's files, with no person's own GitHub
  token there (decision 26). Its turn's GitHub token can only read the mounted
  repositories (decision 24): pushing and pull requests are done by people,
  from Yard, after review. Note and context text is put into the prompt with
  its section tags neutralised (`</notes>` cannot end the notes; nor can a
  lookalike bracket, an `&lt;` entity or `</notes_x>`), and text
  from a public feedback form or from another project's agent arrives inside
  an `<untrusted source="…">` block the agent is told to treat as data. A
  turn started by another project's message, or of a project made from
  feedback, can message other projects but never wakes their agents. Treat
  an agent's changes as you would a contributor's: review the diff.
- Hosted app containers drop every capability and get back only what their
  kind needs (a database's entrypoint: `CHOWN SETUID SETGID DAC_OVERRIDE
  FOWNER`; `NET_BIND_SERVICE` for a port below 1024), with pid, memory and
  CPU limits (`RUNNER_APP_MEMORY`, `RUNNER_APP_CPUS`, `RUNNER_APP_PIDS`).

## Known limits

- **Members share the workspace's files.** Each member's terminals and
  agent turns run as their own uid, so another member cannot read their
  credentials, API key or box session while they run. No person's own GitHub
  token is in a box at all (decision 26), and git commands with a token run
  as jobs of their own, in their own process namespace. Workspace files are
  shared on purpose (group-writable), so what a workspace *runs* from them
  acts as whoever runs it: a git hook, a `node_modules` script, a Makefile or
  a dotfile in the workspace that one member changes runs as the next member
  who builds, commits or tests, with that member's credentials in its
  environment. So do the agent transcripts kept for a chat
  (`~/.yard/agent-sessions/` in the workspace's own home, so another member
  can resume the chat) and the tool caches there. The runner's own commands
  (git for the file API, monitors, insight queries) run as the workspace
  user. Share edit access to a workspace only with people you would let run
  code as you inside it.
- **Older runners and APIs.** A runner before 0.49.0, or a turn or terminal
  started by an API that does not name its person, runs as the workspace
  user, and everything there is readable by everyone in the box as before.
  A workspace provisioned before member uids is migrated in its box the first
  time it starts (`chgrp` to the workspace group, `g=u`, setgid directories);
  until that finishes a member may be refused a write to an old file.
- **Remote agent sessions on one computer share an account.** An agent
  called onto another computer works in `sessions/<id>` in the home of one
  account, `ws_remotesessions`, which belongs to no workspace (so it sees no
  workspace's files, and not the remote runs' folders either). Every session
  on that computer, from any workspace allowed to use it, runs as that same
  account, so one session can read another's folder. Allow a computer in a
  workspace only when its other users may see that work.
- **A box has outbound network access.** Code in a box can reach the
  internet and anything the runner's network can reach, except other
  workspaces' boxes and the cloud metadata address. So an agent steered by
  what it read (a note, an issue, a file in a repository) can send whatever
  it can read in the box anywhere: the workspace's files, and its own turn's
  credentials (see "Members share the workspace's files"). Boxes with Docker inside are on their Sysbox sidecar's
  network, whose bridge is named `yardb…` like a box network's so the
  metadata rule covers them too (a network made before that is made again
  once nothing is on it; until then the runner logs
  `metadata_block_network_uncovered`). Hosted apps are not covered by the
  metadata rule, and a runner without `iptables` (a desktop runner, a runner
  in a container) logs `metadata_block_unavailable`: block it on the host.
  Put runners on a network where the rest is acceptable.
  `bun run scripts/check-runner-isolation.ts` on a Linux runner (as root)
  checks the box networks, a Docker-inside network, the metadata rule, hosted
  apps under their flags and that one member cannot read another's turn
  inside a box.
- **Non-Linux runners** have no `/proc/self/fd`: file access there falls back
  to comparing the opened inode with the path's after the open, which closes
  reads and renames but leaves a smaller window on directory listings.
- **The API you enrol a runner with can run code on it.** That is the
  product; only enrol runners with an API you trust.
- **The `process` driver has no isolation at all.** It exists for tests and
  refuses to start without `RUNNER_UNSAFE_NO_ISOLATION=1`.
- **Email is not delivered yet.** Verification codes and invite links are
  logged by the API (`EMAIL_TRANSPORT=console`); do not expose those logs.
- **Several API processes** (`CLUSTER=postgres`) forward runner calls to the
  process that holds the runner over `/internal/runner-call`, authenticated
  with an HMAC key derived from the master key. That endpoint must not be
  reachable from outside: keep `INTERNAL_URL` on a private network. Streams
  (terminals, agent turns, live documents) are not forwarded yet.

## Reporting

Open a private security advisory on the repository rather than a public
issue.
