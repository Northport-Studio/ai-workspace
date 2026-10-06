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
| Runner ↔ box | One POSIX uid per workspace, home mode `0700`; boxes run as that uid with all capabilities dropped, `no-new-privileges`, a process limit and no Docker socket. Paths from the API are resolved component by component so symlinks cannot leave the workspace. |
| Runner ↔ workspace files | The runner itself (usually root) reads and writes canvas files in homes the workspace user controls. It does so only through `apps/runner/src/fs/safe.ts`: jailed paths, writes to a fresh `O_EXCL | O_NOFOLLOW` file renamed into place, reads of regular files only. Block ids and file paths in canvas documents are validated by the schema before they become file names. |
| API ↔ bucket | The API holds the keys and builds every object key. Browsers and runners only ever get short-lived signed URLs for one object. |

`apps/api/src/v1/authz.test.ts` checks the first three rows for **every**
route: each operation in the OpenAPI document must be listed with a policy,
and is called as an anonymous visitor, a member of another organization, a
viewer, a member and an admin. A new route without an entry fails the test.

## Secrets

- Sealed with AES-256-GCM under a master key (`MASTER_KEY`, the file at
  `MASTER_KEY_PATH`, or generated on first start in development), bound to their owner and name as additional
  data, so a row copied to another owner does not decrypt.
- Never returned by the API after they are saved (bucket secret keys and
  tokens are write-only).
- GitHub tokens reach a runner for one git command, through that command's
  environment. Agent credentials reach a runner for one turn and are removed
  after it. Neither is written to the workspace. In a private org both are
  kept by the org's runner instead and never stored by the API (Private mode
  → Secrets).
- An agent turn and a terminal's shell also get a GitHub token, for
  `git fetch` and `gh` in the box: the token of the person who sent the
  message or opened the terminal, else the installation's. It is in that
  process's environment only (`GH_TOKEN`, `GITHUB_TOKEN`, and
  `YARD_GIT_TOKEN` answered by `GIT_ASKPASS`), never in a file or in git's
  config, scrubbed from the runner's log and from what the turn sends to
  the chat. A shell keeps the token it started with until it exits.
- Box sessions, for the `yard` command inside a box, are put in an agent
  turn's or a terminal's environment, never in a file. Each one is signed,
  expires (6 h for a turn, 12 h for a terminal) and names one person, one
  workspace and one project. The API accepts one only as `box.call` from the
  runner hosting that workspace, for that workspace and project, and re-checks
  the person's access on every call. Only a fixed list of operations exists
  (`packages/shared/src/protocol/box-cli.ts`). Read off a box, a session is no
  use anywhere else. Inside the workspace it is as visible as a running
  turn's credentials (see "One uid per workspace" below). A terminal's
  session acts as the person who opened that shared shell.
- Integration keys (Mistral, …) never leave the API: it calls the service
  itself. A person's key serves only them; an organization's serves only
  its members, and only when the request names that organization.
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
  credentials and buckets, to hosters, to people on `/v1/admin/users`, or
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

## Private mode

An org that runs its own runners can keep its content off Yard. The runner
enforces it, not the API: a boundary the API keeps is a promise, one the
runner keeps is a guarantee.

- **The switch is on the machine.** `yard runner private on` (or
  `RUNNER_PRIVATE=1`) makes the runner refuse every link call that carries
  content with `private_runner`: file contents, diffs, commit messages,
  document state, conflict versions, terminals, prompts, process command
  lines, link previews, workspace exports. Those are served only to browsers
  on the runner's own address, with a ticket. The list is
  `apps/runner/src/direct/policy.ts`; every link method and stream must be
  classified there (`control` or `content`), and a test fails on one that
  is not. A name the runner does not know counts as content.
- **The org setting** (Runners page → Private content, `PUT
  /v1/orgs/{org}/private`) is refused unless the org has a runner that
  reports private mode, is pinned to its machine and has a verified https
  address; its files do not go to the platform bucket; the Yard GitHub App is
  installed; and every active workspace is on such a runner. Once on, new
  workspaces go only on qualifying runners, and the API answers `409
  private_runner` on the routes that would relay content (`/fs/*`, the git
  diff, log and commit routes, conflict versions, `GET /workspaces/{ws}/file`).

### Where content goes

- **Files, diffs, history, conflicts, pictures, uploads, terminals.** The
  browser opens a direct session on the runner (`wss://<runner>/session`)
  with a one-minute `session` ticket, renewed over the same socket; a person
  removed from the workspace loses it within a minute. Uploads go to the
  org's bucket by signed URL, or without one straight to the session.
  There is no relay: when the address does not answer, the page says the
  runner can't be reached and shows no content.
- **Canvas, notes and the spec.** The runner hosts the live documents and
  browsers sync them over the session. The API keeps presence (who is here,
  where their cursor is) and no `Y.Doc`; `doc_pending` is not used.
- **Prompts.** The API sends an agent turn references (chat, messages,
  blocks, the project); the runner reads them and builds the prompt with the
  same code (`@yard/shared/prompt`, a test keeps both paths identical).
- **Chats.** Messages, the agent's steps and tool results are in
  `.yard/chats/<chat>.jsonl` in the workspace home. Postgres keeps rows with
  who, when, status and usage, and no text. Replies stream to browsers over
  the session; the API hears that a turn started, ended or needs input.
- **Comments.** The text and the quoted passage are in `.yard/comments/` in
  the workspace home. Postgres keeps the thread, its author, where it is and
  whether it is resolved. Notifications say who commented where, without an
  excerpt; the runner tells the API only the `@` names in a comment.
- **Pull requests.** The runner writes the description (`git.prBody`) and
  hands it to the browser, which sends it with the request to open the pull
  request. The API passes it to GitHub once and does not store or log it. A
  pull request opened with no browser present (automatically, when the agent
  finishes) gets a one-line description.

### Secrets

- **Agent sign-ins and keys stay on the runner.** A sign-in runs on the
  org's private runner, which seals what the CLI wrote in its own store
  (`<dataDir>/secrets/agents/<account>`, AES-256-GCM, files 0600, the key in
  the runner's 0600 config file) and tells the API only the digest. An API
  key goes from the browser to the runner over the session
  (`agent.storeKey`); the API checks the account is the person's and never
  sees the key. A turn names the account (`keptAccount`) and carries no
  `credentials` or `apiKey`. Tokens a CLI refreshes are stored on the runner;
  the API hears the new digest (`agent.credentialsRefreshed`). Removing the
  account deletes the runner's copy (`agent.forget`). Such an account runs
  only on that runner.
- **GitHub user tokens stay on the runner.** The OAuth callback still runs
  on the API, which holds the App's client secret: it hands the tokens to the
  runner (`github.storeToken`) and seals nothing. A refresh is asked of the
  API (`github.refreshToken`), which calls GitHub and passes the new tokens
  straight back. Clone, fetch, push and `gh` in a box name the person
  (`GitAuth.user`, `BoxGithub.user`) and the runner puts in its own copy.
- **What the API does on GitHub itself** (open, find and merge pull
  requests, list repositories) it does with the Yard GitHub App's
  installation token, its own short-lived credential. Pull requests are
  then opened by the App and say "Opened by @login from Yard".
- `yard runner doctor` lists the stored secrets by name, never their values.
  If the runner's data directory is lost, people sign in to their agents and
  connect GitHub again.

### What the API still sees, and the proof

- **Metadata:** people, orgs, workspace, project and chat names, repository
  and branch names, file paths (explorer listings, changed files, conflict
  rows, change counts), status, timing, token usage and signed tickets.
  Anything not on this list is content.
- **The canary test** (`apps/runner/src/private-canary.test.ts`) puts a
  unique string in a file, a note, the spec, a chat message, a tool result,
  a comment and its passage, a terminal command, an upload, a conflict, a
  screenshot's page, a commit, an agent key and a GitHub token, runs those
  flows and a pull request, then searches every table and the API's log
  output: none is there. `e2e/private.test.ts` checks the browser never asks
  the API for a file, and makes no relay request when the runner can't be
  reached.

### Caveats

1. **Yard still serves the web app's JavaScript.** Whoever controls it can
   read what the browser reads. The runner stops the API from pulling
   content; it cannot stop a compromised front end. Self-hosting the static
   web build is the full answer, and out of scope.
2. **The control plane still drives the runner.** The API decides when turns
   run, creates workspaces and starts agents. In private mode their prompts
   are references, but an agent can read the code, and the API still chooses
   what it is asked to do.
3. **Two gaps in secrets.** The OAuth code exchange and each refresh pass
   through the API's memory, and the API's installation tokens can read the
   org's repositories wherever the App is installed. An org that wants no
   Yard access to GitHub must not install the App (then pull requests are
   opened from a box with `gh`; not built).
4. **The agent provider sees the code** an agent reads, under the person's
   account.
5. **Metadata stays visible** (the list above).
6. **Reachability.** The browser must reach the runner's https address
   itself (VPN, corporate network, tunnel). No relay is the intended
   trade-off.
7. **GitHub** gets pull request titles and descriptions, and through the
   App's webhooks Yard sees pull request metadata.
8. **What degrades:** offline editing, notification previews, admin views
   that showed content. Hosters (preview apps) are separate and not covered.
9. **Limits of this version.** A person's secrets are kept on one runner:
   the org's first private runner that is online when they sign in or
   connect. Their agent accounts run only there, and their GitHub token is
   used only there (elsewhere reads fall back to the App). Someone in a
   private org gives agent keys to the runner, not to the API, also for
   their other orgs.

## Rate limits

Sign-in (per account and per address), sign-up, verification codes, invites,
uploads, agent sign-ins, chat messages, container creation and screenshots.
Limits live in `apps/api/src/lib/rate-limit.ts` and are counted in the
database, so they hold across restarts and instances.

## Response headers

The API sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: no-referrer`, a `default-src 'none'` content security
policy, `Cache-Control: no-store`, and HSTS in production over https.
Workspace files are served with `sandbox` and, unless they are plain images,
as downloads, so an uploaded HTML or SVG file cannot run script on the API's
origin.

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
- Prompt injection: text on the canvas and in repositories reaches agents.
  An agent can only act inside its box, as the workspace user, on that
  workspace's files. It is told not to push or open pull requests (people
  do, from Yard, after review), but its turn carries the GitHub token of
  the person who started it (decision 19), so what it can reach on GitHub
  is what that person can. Treat an agent's changes as you would a
  contributor's: review the diff.

## Known limits

- **One uid per workspace.** Everyone with edit access to a workspace can
  open a terminal in any of its containers, and so can read another
  member's agent credentials while that member's turn is running there
  (they sit in the box's run directory for the length of the turn). Share
  edit access to a workspace only with people you would share that with.
- **A narrow race remains on runner-side writes.** A path is checked and
  then opened; a process in the box that swaps a parent directory for a
  symlink in between could redirect one write. The window is microseconds
  and the file name is random, but it is not closed: doing these writes as
  the workspace uid would close it and is on the roadmap.
- **A box has outbound network access.** Code in a box can reach the
  internet and anything the runner's network can reach. Put runners on a
  network where that is acceptable.
- **The API you enrol a runner with can run code on it.** That is the
  product; only enrol runners with an API you trust. Private mode keeps
  content off the link but not control: the API still starts agents.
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
