# Roadmap

The build is tracked step by step in [todo.md](todo.md). This page is the
shape of it and what comes after.

## Build phases

1. **Foundations** — monorepo, design intake, contracts, API/web/runner skeletons, CI.
2. **Design system** — tokens, stateless components, `/design-system`, screenshot capture.
3. **Accounts** — email + password, orgs, roles, invites, home and auth pages, org setup wizard.
4. **Runner core** — enrolment and link, POSIX users, boxes, files, git, terminals, bucket sync.
5. **Workspaces and canvas** — provisioning, realtime hub, Yjs documents, canvas, blocks, uploads, history, sharing, read-only mode.
6. **GitHub and code** — GitHub App, per-user connections, repo import, explorer and highlights, Files and Git tabs.
7. **Agents** — CLI sign-in, agent adapters, chat, projects, spec draft, Start working, Done flow.
8. **Display and GPU** — virtual display, screenshots, GPU passthrough.
9. **Hardening** — full-stack e2e, design parity sweep, security pass, retention, docs.
10. **Runners everywhere** — compiled runner per platform, one-line and compose installs, self-update, Docker or direct mode, moving a workspace between runners.
11. **The canvas as a workplace** — block editor for notes and specs, references, groups, files beside the canvas, projects that close and reopen.

## After the build

Each item says where it stands. "Verify elsewhere" means the code and its
tests are in the repository, and the last step — the one that needs a real
account, a real machine or root — could not be done in the development
environment. Those checks are written out under "Needs a manual check" in
[todo.md](todo.md).

### Done

- **Email delivery** — `EMAIL_TRANSPORT=smtp` or `resend` behind the one
  `Mailer`; a failed delivery is logged with its text and never fails the
  sign-up or invite. *Verify elsewhere: send through a real SMTP server and
  a real Resend account.*
- **Agent accounts by API key** — a person can add an Anthropic, OpenAI or
  Cursor key instead of signing a CLI in; it is sealed like a sign-in and
  reaches the CLI through its environment for one turn. Per person for now.
  *Verify elsewhere: one turn with a real key for each provider.*
- **Link previews** — title, description and image for link blocks, fetched
  inside the workspace's box (`link.preview`), so the request has the box's
  network position and no more.

### Next: delivery, keys, admin and the fleet

Asked for by the product owner on 2026-10-03. Each entry says what it is,
why, a design sketch, what it needs first, and what is still open. Ideas
taken from Eye of Horus are described in [eye-of-horus.md](eye-of-horus.md).

#### Email through Postmark

- **What:** a fourth transport, `EMAIL_TRANSPORT=postmark`, behind the same
  `Mailer` (`apps/api/src/lib/email.ts`).
- **Why:** Postmark is the provider the product owner wants for transactional
  mail; its delivery and bounce handling are better than a plain SMTP relay.
  (Eye of Horus has no Postmark sender to copy: its main app sends no email
  and its license server uses Resend. Postmark only appears there as an
  option in a blueprint, with the advice "use a transactional stream, never
  a broadcast one".)
- **Design:** `POST https://api.postmarkapp.com/email` with headers
  `X-Postmark-Server-Token` and `Accept: application/json`, body `From`
  (`EMAIL_FROM`, a verified sender signature or domain), `To`, `Subject`,
  `TextBody`, `MessageStream` (`POSTMARK_MESSAGE_STREAM`, default
  `outbound`, a transactional stream), `Tag` (the message kind),
  `TrackOpens: false`, `TrackLinks: "None"`. Tracking stays off because the
  mail holds codes and invite links that link tracking would rewrite. A
  refusal (`ErrorCode` 300 invalid address, 406 inactive recipient, …) is
  recorded on the outbox entry and logged as `email_failed`, as for Resend;
  one retry on a 5xx or a timeout. Boot fails without
  `POSTMARK_SERVER_TOKEN` and `EMAIL_FROM`. A test with a stand-in `fetch`
  next to the Resend one; a row in the Email table of deploy.md.
- **Later:** HTML bodies for all transports (one template per kind, text
  stays the fallback); a bounce webhook (`POST /webhooks/postmark`, basic
  auth) that marks an address so invites to it say "this address bounced".
- **Open:** whether to switch the default production transport to Postmark
  in the compose file.

#### API keys

- **What:** keys a person or an organization creates to call the API without
  a browser session: scripts, CI, and the `yard` CLI.
- **Why:** `yard login` and `yard workspace` need a credential; today only a
  session cookie exists.
- **Data:** `api_key` (id prefix `key`): `ownerKind` `user | org`, `userId`,
  `orgId`, `name`, `prefix` (the first characters, shown in lists),
  `tokenHash` (sha256; the key is 32 random bytes, so a fast hash is
  enough, as for sessions), `scopes`, `role` (org keys: the org role it acts
  with, at most the creator's), `expiresAt`, `lastUsedAt`, `lastUsedIp`,
  `createdBy`, `revokedAt`. Format `yard_pk_…` (personal) and `yard_ok_…`
  (org), with a checksum suffix so secret scanners can recognise them.
  Shown once.
- **Scopes:** coarse to start: `read`, `write`, `runners` (register and
  manage runners), `admin` (instance admin routes, only for an admin's
  personal key). A call needs the scope *and* the role the owner has now; a
  key never gains what its owner lost.
- **Never with a key:** creating or listing keys, sessions, password,
  passkeys and two-step settings, agent account sign-in, and the admin claim.
  One deny-list in the auth middleware, tested like the authz table.
- **Routes:** `GET/POST /v1/me/api-keys`, `DELETE /v1/me/api-keys/{id}`,
  `POST /v1/me/api-keys/{id}/rotate`; the same under
  `/v1/orgs/{org}/api-keys` for org admins. Every one in `authz.test.ts`.
- **Auth:** `Authorization: Bearer yard_…` in `middleware/auth.ts`, next to
  the cookie. A bearer request carries no cookie, so the origin guard does
  not apply to it; CORS stays as it is (keys are for non-browser clients).
  Rate limit per key. `lastUsedAt` is written at most once a minute.
- **Rotation:** rotate issues a new secret; the old one keeps working for a
  grace period (24 h by default, 0 allowed), then stops.
- **CLI:** `yard login [--api <url>]` opens the browser on
  `/cli/login?code=XXXX-XXXX`; the person confirms the code and the
  scopes; the API mints a personal key named "yard CLI on <hostname>" and
  the CLI, polling `POST /v1/cli/login/poll`, receives it once.
  `yard login --with-key` reads a key from stdin or `YARD_API_KEY`.
  `yard logout` revokes it. Account → API keys lists keys with their last
  use.
- **Open:** where the CLI keeps the key. The OS keychain where there is one
  (macOS Keychain, libsecret), else a 0600 file like the runner's saved
  token. AGENTS.md says never to write a token to a file; the runner
  already does for its own token, so this needs a written decision.
  Also: a short-lived token injected into terminals so agents and skills
  can call the API (Eye of Horus does this with a session of kind `cli`,
  with a fixed deny-list).

#### Direct runner domains

- **What:** a runner can be given its own name, such as
  `runner-1.domain.com`. Browsers then open terminals and other heavy
  streams straight to the runner instead of through the API relay.
- **Why:** every byte of a terminal, a file download or the live view
  crosses the API twice today; a runner on a LAN or near its users is
  faster direct, and the API carries less.
- **What goes direct:** terminals, file reads and writes, downloads and
  uploads of large files, the live view, screenshots. Documents (Yjs),
  presence and chat stay on the API, because the API is their authority.
- **No API credential on the runner.** The browser asks the API for a
  ticket: `POST /v1/workspaces/{ws}/direct` `{ purpose }` →
  `{ url, ticket, expiresAt }`. The ticket is signed by the API (Ed25519)
  with audience = that runner, and names the user, the workspace, the
  container, the role and the purpose; it is valid for 60 s to *open* a
  connection. The runner checks the signature with the API's public key
  (sent in `welcome`, rotatable) and then asks the API over the link
  (`direct.authorize`, the ticket id) once per connection, so a revoked
  session or a removed member is refused at once and a ticket cannot be
  replayed. The session cookie and API keys never reach the runner; the
  runner never holds anything it could use against the API.
- **Runner credential for the domain:** registering a domain mints a
  runner-scoped key pair on the runner; the API stores the public half and
  verifies the domain by fetching `https://<domain>/.well-known/yard-runner`
  and checking a signed challenge it sent over the link. Re-checked every
  hour and on reconnect; status `unverified | ok | unreachable` on the
  Runners page.
- **TLS:** required (the web app is on https). Version one: behind your own
  reverse proxy or tunnel (`--listen 127.0.0.1:7443`), or certificate files
  (`--cert`, `--key`). Built-in ACME later.
- **Browser side:** the ticket goes in the `Authorization` header for HTTP
  and in the WebSocket subprotocol for sockets (never in a query string, so
  it is not logged). The runner allows only the web origins the API lists
  in `welcome`. The web app uses direct when the runner's status is `ok`
  and a probe (`/.well-known/yard-runner`, 1.5 s timeout) answers from this
  browser; otherwise it uses the relay and probes again after five minutes.
  A dropped direct socket falls back to the relay and reattaches the same
  terminal session. The footer shows "direct" or "relayed".
  `deploy/Caddyfile.web` needs `wss:` (or the runner domains) in
  `connect-src`.
- **CLI:** `yard runner direct set <url> [--listen …] [--cert … --key …]`,
  `yard runner direct off`; `yard runner doctor` checks the name resolves
  and the certificate is valid.
- **Routes:** `PUT/DELETE /v1/orgs/{org}/runners/{id}/direct`,
  `POST /v1/orgs/{org}/runners/{id}/direct/verify`,
  `POST /v1/workspaces/{ws}/direct`. **Data:** `runner.directUrl`,
  `directStatus`, `directCheckedAt`, `directPublicKey`.
- **Trust change:** a runner with a domain has an inbound port. It is opt-in,
  serves nothing without a ticket except the well-known check, and is
  rate-limited. runner.md's trust model gets a paragraph.
- **Needs:** device pinning (below), so a direct domain belongs to a known
  machine.
- **Open:** whether hosted dev servers on a runner (before hosters exist)
  should use the same domain; how a runner behind NAT with a dynamic IP
  keeps its record current (out of scope: the operator's DNS).

#### Runner device pinning

- **What:** the API remembers which machine a runner first connected from.
  When a runner later connects from a different machine, it is held until an
  admin confirms the change on the Runners page.
- **Why:** a runner token alone lets anyone run a runner and receive
  workspace files and agent turns. Pinning makes a leaked token useless
  without an admin's click.
- **Fingerprint:** at enrolment the runner makes an Ed25519 **device key**
  (in its data directory, 0600) and sends the public half. Each hello also
  carries `machineIdHash` (sha256 of the OS machine id — `/etc/machine-id`,
  macOS `IOPlatformUUID`, Windows `MachineGuid` — salted with the runner id,
  so the raw id never leaves the machine), `hostname`, `os`, `arch`. The API
  answers the hello with a nonce; the runner signs it; only then `welcome`.
  The key proves possession; the machine id catches a copied data
  directory (same key, different machine). Hostname, OS and the source IP
  are shown to the admin but do not decide anything.
- **Mismatch:** the API keeps the connection but in a `pending` state: no
  RPCs, no workspaces placed, nothing sent. It records a
  `runner_device_change` row (old and new fingerprint, IP, first seen),
  notifies org admins (instance admins for official runners), and the
  Runners page shows "This runner connected from another machine" with
  **Approve** and **Reject**. Approve pins the new device and the runner
  goes live without reconnecting. Reject closes the link (new close code)
  and offers to rotate the token. The runner logs
  `link_pending_approval` and waits.
- **Token rotation (step 111):** the pin belongs to the runner, not to the
  token. A rotation over the link happens on a device-verified connection,
  so the pin stays. A runner started with a fresh token from
  `yard runner up` on a new machine is a new runner with its own first pin.
  An admin can **Reset device** from the runner's menu: the next connection
  is pinned on trust, like the first.
- **One runner per token:** today a second machine with the same token waits
  (close code 4011) and takes over when the first is gone. With pinning the
  second machine is a device change: it waits for approval instead of
  taking over silently.
- **Existing runners** are pinned on their next connection.
- **Protocol:** `LinkHello` gains `device`; a `challenge`/`proof` pair before
  `welcome`; the link protocol version goes up, with older runners accepted
  unpinned for one release and shown as "update to pin this runner".
- **Open:** compose installs see the container's machine id, which changes
  with the container: mount the host's `/etc/machine-id` read-only in the
  compose file, or rely on the device key alone there.

#### Admin panel and claiming the first admin

- **Today:** `user.isAdmin`, set at sign-up when the email is in
  `ADMIN_EMAILS`; `requireInstanceAdmin` accepts either the flag or the
  list. Admin routes: `POST /v1/admin/runners` (official runners) and
  `GET /v1/admin/feedback`. The feedback list checks only the flag, so an
  `ADMIN_EMAILS` account that signed up before being listed passes one and
  not the other: both should use `requireInstanceAdmin`. There is no admin
  page; the org slug `admin` is already reserved.
- **Claim:** `/admin` for a signed-in person when no admin exists (no user
  with the flag and no signed-up user in `ADMIN_EMAILS`) shows **Request
  admin access**. The API prints a one-time code to its console —
  `admin claim code for alex@northport.dev: 4821-0937 (expires in 10 minutes)`
  — and the person types it in. Only someone who can read the server's
  console can finish, as with a runner's setup PIN. The code is bound to
  that user, single use, kept hashed in memory, five tries. This is the one
  deliberate exception to "never log a token": it is how console access is
  proven. Claiming sets `isAdmin` in a statement that only succeeds while no
  admin exists, so two people racing cannot both win.
- **`IGNORE_INITIAL_ADMIN=1`:** skip the code; the first signed-in person to
  press the button becomes admin. The API prints a warning at boot while it
  is set and no admin exists. Meant for development and trusted networks.
- **After the claim:** the claim is closed. Admins promote and demote others
  in /admin → Users (the last admin cannot be demoted). `ADMIN_EMAILS` keeps
  working as an override for operators.
- **Routes:** `GET /v1/admin/claim` (open or not, which method),
  `POST /v1/admin/claim/request`, `POST /v1/admin/claim`; then
  `GET /v1/admin/overview`, `/orgs`, `/users`, `PATCH /users/{id}`,
  `GET /runners`, `/hosters`, `/usage/ai`, `/feedback` (exists),
  `PATCH /feedback/{id}`, `GET /email`, `POST /email/test`. All but the
  claim routes use the `instance.admin` policy in `authz.test.ts`.
- **Panels:**
  - **Overview** — users, orgs, workspaces, runners online / total,
    hosters, agent turns in the last day, open feedback, failed emails.
  - **Orgs** — members, workspaces, runners, storage, created; metadata only.
  - **Users** — search, admin flag, sessions (revoke), disable.
  - **Runner fleet** — every official and org runner: version, online, last
    seen, capabilities, load, device pin state and pending changes, update
    available; register an official runner (moves here from the API-only
    route).
  - **Hoster fleet** — the same for hosters, once they exist.
  - **AI usage** — needs recording first: the agent adapters already emit
    `usage` events (input and output tokens, cost) that the API drops
    today. An `agent_usage` row per turn (org, workspace, user, provider,
    model, sign-in or key, tokens, cost, duration) gives totals by org,
    person, provider, model and day.
  - **Feedback** — the existing list, with a status (new, seen, done), the
    page it came from, and a link into the workspace when the admin is a
    member.
  - **Email** — transport, recent sends and failures from the outbox, a
    "send a test email" button.
  - **System** — version, migrations, which settings are configured
    (email, storage, GitHub App, master key source), the one-API-process
    reminder.
- **Privacy:** admins see counts and metadata, never workspace content.
  Admin actions go to an `audit_event` table (new; Eye of Horus has one with
  redacted payloads), shown in the panel.
- **Open:** whether to refuse `IGNORE_INITIAL_ADMIN` when
  `PUBLIC_WEB_URL` is not localhost; whether an admin may open any org's
  workspaces (current answer: no).

#### Storage buckets: a registry, pinned workspaces, and migration

- **Today:** the platform bucket comes from `S3_*` in the environment, and
  an org can replace it with one bucket of its own (`org_storage`). Every
  workspace follows whatever its org points at right now
  (`Storage.bucketFor(orgId)`), so changing the org's bucket silently
  points existing workspaces at a bucket that does not hold their files.
- **Registry:** a `storage_bucket` table (scope `instance` or `org`;
  provider R2, S3, GCS or S3-compatible; endpoint, region, bucket, key id,
  a display location such as "EU (Frankfurt)", a default flag, and
  "accepts new workspaces"). Instance admins manage the host's buckets in
  /admin → Storage; org admins manage their own in Settings → Storage and
  choose a default for new workspaces. Secrets are sealed per bucket
  (`bucket:<id>`).
- **Pinned workspaces:** `workspace.storage_bucket_id` is set at creation
  (a picker in the create dialog, defaulting to the org's default and then
  the host's) and never changes on its own. Adding or changing an org's
  buckets leaves existing workspaces where they are. Every sign, list and
  delete resolves the workspace's own bucket, including the runner's
  `storage.sign`, uploads, offline reads, snapshots and retention.
- **Carrying existing data over:** an idempotent boot step imports the env
  bucket and each `org_storage` row and pins every existing workspace to
  the bucket that already holds its files. Secrets are AAD-bound to
  scope/owner/name (`secretbox.ts`), so they are re-sealed in code, not
  renamed in SQL.
- **Migration:** an org admin moves a workspace to another bucket from its
  settings. The API copies the objects from one bucket to the other through
  signed URLs (the runner never holds keys). It then refuses the runner's
  upload signs for a final catch-up copy, waits for already-issued upload
  URLs to expire (short lifetimes while a copy runs), switches the pin in
  one transaction, and calls `sync.now`. The runner's local manifest only
  advances after a full successful upload, so changes made during the
  switch go to the new bucket. A failure leaves the workspace on its old
  bucket. A restart resumes from the copy (copying again is harmless).
  Progress is shown in the workspace's settings.
- **Open:** delete the old copy right away or keep it for the org's
  retention period; whether orgs get several buckets or one; picking the
  bucket closest to the runner automatically; whether objects should pass
  through the API (bandwidth) or the runner should copy them.
- **Depends on:** the admin panel above (a minimal /admin → Storage page
  is enough to start).

#### A feedback button in the top bar

- **What:** a **Feedback** button in the org header and the workspace
  header. It opens the feedback form from anywhere: kind (idea, problem,
  other), title, details.
- **Why:** today feedback can only be sent from an agent's "suggest this"
  card in chat.
- **Design:** the existing `POST /v1/feedback` (rate limit, workspace check,
  `FEEDBACK_WEBHOOK_URL` forwarding) gains a `context` object: the page path
  without its query string, the org, workspace and project ids, the app
  version, the viewport. A stateless `FeedbackDialog` in
  `packages/shared/ui` (on /design-system), its state in a `*.svelte.ts`
  module. Admins read it in /admin → Feedback.
- **Open:** the request was cut off after "allows me to". The obvious
  version is above. Likely extras to ask about: attach a screenshot of the
  page, see my earlier feedback and its status, or talk to the team.

#### Hosters, separate from runners

Runners are the workspace environment; hosters run builds and preview
environments, under a wildcard domain (`yard.domain.com` points at the
hoster, `*.domain.com` at `yard.domain.com`). Apps cover web, sockets, raw
TCP/UDP and dev servers such as Expo, started with `yard hoster up`, with
settings drafted by an agent for several repositories at once from a
canvas selection and a prompt template. The full plan, with data model,
CLI, routing, TLS, environments, databases and the order of work, is in
[hoster.md](hoster.md). Needs a machine with a public IP and a wildcard
domain to prove.

### Next: the workspace, reworked

From the product owner's list of 2026-10-03. Each entry is a planned step in
[todo.md](todo.md) (Phases 36–40), which says what to build; here is why and
what is still open.

- **Block handling (116–120)** — the block action bar gets icons for the
  quick actions (Expand, Open in Files, Ask AI, Delete) and a "…" menu for
  the rest; any block's preview can be turned off so it shows only name,
  path and size; blocks are copied and pasted (also between workspaces); a
  dropped file shows its path, and one dragged from a repository's clone or
  a project's worktree becomes an extracted file linked to that repository;
  the toolbar shrinks to "Add" (Note, Link, Repo, Group) and Upload; Select
  and Hand get pointer-shaped icons. *Open:* how a paste into another
  workspace on another runner moves the files (through the bucket, or
  runner to runner as moving a workspace does).
- **A list view beside the canvas (121)** — the same document as grouped,
  filterable lists, for phones and for people who would rather pick than
  arrange; a per-person setting with a per-workspace override, Lists by
  default on small screens. Both views share the selection, so the chat and
  Create spec work the same from either. *Open:* whether Organize's "by
  type" sections and the list sections should be one definition.
- **Nested canvases (122)** — a group is a small canvas that can be panned
  inside its frame and opened full size (with a big centred header naming
  it); blocks move in and out by dragging. The model already has `parent`;
  what changes is the rendering and a second camera per group. *Open:* the
  depth limit (groups in groups stay refused, as today).
- **A hub at 0,0 (123)** — a fixed card at the centre with the workspace's
  projects and stages, hosted apps, runner health, quick actions and
  guides; not a block (not selectable, movable or deletable), and anything
  list-like opens as a menu or dialog, never as blocks. *Open:* what a new,
  empty workspace's guides say, and whether a person can hide it.
- **Getting back to the canvas (124)** — full-screen views get their own
  "← Canvas"; the project header's "← Workspace" stops being the way back,
  because pressing it closed the project when people meant to leave a file.
- **The project view (125)** — the canvas fills the page and a live status
  card in the top right carries the project's state and "Open spec",
  replacing today's split of canvas and spec.
- **Footer: health and history (126)** — the separate API and runner
  latencies become one health indicator with a popover of the details, and
  a History button lists the canvas's undo and redo steps (yours and
  others'), where any step can be undone or the canvas taken back to it as
  a new step. *Open:* how far back the history reaches beyond the session
  (the workspace's history commits are the natural limit).
- **Switching agent accounts (127)** — falling back to another signed-in
  account of the same agent is in step 110. Next: when the chat's account is
  signed out or out of usage, offer to continue under the other account (a
  new turn that re-reads the chat as text and loses the agent's own
  context, the same notice as writing into someone else's chat), or for a
  usage limit to wait and send when it resets. *Check first:* the dev API
  ran a build from before step 110 when this was reported.
- **Merging projects (128)** — two or more projects merged into a new one:
  their branches merged per repository, their canvases and files combined,
  and a chat seeded from theirs so its agent finishes the merge and writes
  one spec; what does not merge goes to the conflict review (step 115).
- **Agents that take turns (129)** — a per-file queue on the runner so
  agents working in one workspace apply their changes in order against the
  version they read, merge what does not overlap, and pause on a file with
  a conflict until it is settled, instead of overwriting each other. Aimed
  at 2–3 agents on one file; dozens on one file is out of scope. *Open:*
  how an agent CLI is told to pause and re-read (a tool result, or ending
  the turn with a "waiting" state that resumes), and whether the queue also
  covers repository worktrees or only workspace files.
- **Org contexts (130)** — the global, org-scoped contexts come back: a
  canvas of blocks and files kept by the organization, added to any number
  of workspaces as a nested canvas, kept in step everywhere (also across
  runners) with a few seconds' delay. *Open:* where the source of truth
  lives (the org's bucket, with each runner holding a copy, needs storage
  set up; without a bucket, the runner of the first workspace that uses it),
  and who may edit one.
- **Docs in the app (131)** — `/docs` rendered from `docs/public/*.md`:
  the product, the CLI and install, every feature, hotkeys, the API
  reference from the OpenAPI document, tutorials with mock demos, example
  uses and prompts, and tips. Pages carry `updated` and `covers` front
  matter so the docs check can flag pages older than the code they describe,
  and AGENTS.md asks agents to keep them current.

### Next: in the product

- **Organization-wide agent keys** — the same key account, owned by the
  organization and used by members who have none of their own (needs a
  policy for who may spend it).
- **Resuming an agent's own session** — turns are self-contained today (the
  prompt carries the conversation). Keeping the CLI's session files per
  chat and account would give agents their full tool history back.
- **Spec review** — approve or reject each AI change to the spec.
- **Chat** — dictation, and renaming and closing chats (one chat per person, with tabs, is step 114).
- **Comments** on blocks and spec lines.
- **A closed project's own chat and files, read-only** — today a closed
  project shows a closed state with Reopen; its chat and files are reachable
  again only after reopening.
- **File blocks that follow their file** — a block keeps pointing at a path
  after the file is moved or copied elsewhere; a `source` on file blocks
  would let moves carry the blocks with them and stop repeat copies.
- **`yard login` and `yard workspace`** — the runner is now one part of the
  `yard` CLI. Next comes signing the CLI in to an instance and working with a
  workspace from a terminal (list, open a shell in its box, pull and push
  files); both commands say "not available yet" today. `yard login` uses
  the API keys planned above.
- **Conflict review for edits made while the runner was away** — they are
  held, applied after a history commit, and can be undone as a whole; a view
  of what they changed, block by block, would let a person keep some.
- **Integrations** (Luma and the like) — agents can say one is missing and
  offer to suggest it; there is no integration settings page yet.
  See "Ideas: the canvas for the whole team" for Jira, Drive and Figma.

### Ideas: the canvas for the whole team

Ideas from the product owner on 2026-10-03, not yet planned in
[todo.md](todo.md). They follow from treating a workspace as the team's
board (engineering, design, leads) and not only as a place to start agents.

- **More block types** — a kanban board, a backlog of tasks, and similar
  structured blocks that live on the canvas next to notes and files, and
  that an agent can read and update like any other block. *Open:* whether
  a board's cards are blocks themselves (so they can be selected into a
  project) or rows inside one block.
- **Jira as live context** — connect a Jira project and show its issues on
  the canvas, kept live, without Yard becoming a tracker itself. An issue
  block can be selected into a project like a note. *Open:* read-only or
  two-way (moving a card in Yard moves it in Jira), and whether Linear
  (already listed under "Needs another environment") shares the same
  block.
- **Linked files from Google Drive and the like** — a pasted Drive (or
  Dropbox, OneDrive) link stays a link with a preview until someone or an
  agent needs the contents; then the file is fetched through the
  integration into the workspace. *Open:* whether a fetched copy stays in
  step with the original, and whose account the fetch runs as.
- **Figma the same way** — a Figma link shows a live preview of the frame
  and can be pulled in as images (and its text and structure) when an
  agent needs it. Extends the "Figma frames as context" item below.
  *Open:* what the Figma API allows on each plan.
- **Custom roles and what each can reach** — today a person is an org
  owner, admin or member and a workspace owner, editor or viewer
  (`packages/shared/src/roles.ts`). Custom roles would say what each kind
  of member can touch: engineering gets the repositories, terminals and
  agents; a creative role gets the canvas and the assets that come out of
  a repository (images, copy, design tokens) without code or GitHub
  access. *Open:* how "assets from a repository" are defined (a path
  allowlist per repository, or files someone has explicitly extracted
  onto the canvas), and how this combines with workspace sharing.

### Later: worth taking from Eye of Horus

Smaller things Eye of Horus has that Yard lacks, each described in
[eye-of-horus.md](eye-of-horus.md): an audit log with redacted payloads;
sessions a person can list and revoke; org webhooks signed with HMAC and
retried with backoff; Web Push notifications with a push-only service
worker; AI spending budgets per org with a soft warning and a hard stop; a
password breach check (k-anonymity, fails open); in-app changelog; and
skill packs installed per user, org or instance.

### Needs another environment to build or prove

These cannot be finished from a machine without root, Docker or the outside
service; they are listed so they are picked up where those exist.

- **Runner writes as the workspace user** — drop privileges for canvas file
  writes instead of checking paths as root (see security.md). Needs root on
  Linux.
- **Per-member agent uid** — run each turn under its own POSIX uid inside
  the box so one member's agent credentials are never readable by another
  member with a terminal in the same project. Needs root and Docker.
- **Live view** — stream a project's display (noVNC) into the app. Needs the
  Docker box image with its virtual display.
- **Hosted apps ("hoster")** — builds and preview environments, separate
  from runners. Planned under "Next" above; the design is in
  [hoster.md](hoster.md). Proving it needs a host with a public IP and a
  wildcard domain.
- **Integrations** — Luma (image/video generation), Figma frames as context,
  Linear issues. Each needs an account with the service.
- **Billing** — plans, metered official GPU runners. Needs a payment
  provider account.
- **Scale-out API** — the runner link registry, document rooms and login
  state are in-process today; moving them to Postgres `LISTEN/NOTIFY` or
  Redis allows more than one API instance. Until then a deployment must run
  exactly one API process: two would each see only some of the runners.
  Needs a multi-instance deployment to prove.

### Still to verify from earlier phases

Docker driver and box image, host POSIX mode, a real bucket, a real GitHub
App, real agent CLIs end to end, GPU and the virtual display, the compose
install, direct mode as root, self-update through a service manager, and the
terminal resize fix on macOS: all under "Needs a manual check" in
[todo.md](todo.md), each with the command to run.
