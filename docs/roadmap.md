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
- **Email through Postmark** — `EMAIL_TRANSPORT=postmark` posts to
  Postmark's email API on a transactional stream (`POSTMARK_MESSAGE_STREAM`,
  default `outbound`) with open and link tracking off, tags each message
  with its kind, records a refusal on the outbox entry and retries a 5xx or
  a timeout once. *Verify elsewhere: a real Postmark server token.* Later:
  HTML bodies for every transport, and a bounce webhook that marks an
  address so invites to it say it bounced.
- **API keys** — personal and organization keys (`yard_pk_…`,
  `yard_ok_…`) with scopes, a deny-list no key passes, rotation with a grace
  period, Account and Settings → API keys, and the device-code sign-in the
  `yard` CLI will use (`/cli/login`). Where the CLI keeps its key is
  decision 17. *Verify elsewhere: the pages in a browser.* Still open: a
  short-lived token injected into terminals so agents and skills can call
  the API.
- **Runner device pinning** — a runner proves its device key and machine
  on every connection; another machine is held, without work, until an admin
  approves or rejects it on the Runners page; Reset device pins the next one
  on trust. See runner.md → "The runner's machine". *Verify elsewhere:
  machine ids on macOS and Windows, and a compose runner recreated.*
- **Direct runner domains (first part)** — a pinned runner can answer
  browsers on its own https address; terminals and file downloads go
  straight to it with API-signed one-use tickets, and fall back to the relay
  when it does not answer. See runner.md → "A runner's own address".
  *Verify elsewhere: a real domain, certificate and proxy, in real
  browsers.* Next: uploads, screenshots and the live view direct; built-in
  ACME.
- **Admin panel** — `/admin`, claimed by the first admin with a code
  printed to the API's console (or `IGNORE_INITIAL_ADMIN` on a local
  instance): Overview, Organizations, People (make admin, disable, sign
  out), Runners (official registration, device decisions), AI usage
  (recorded per turn), Feedback with a status, Email (recent sends, a test
  mail), Audit log, System. Counts and metadata only. See deploy.md → The
  first admin. *Verify elsewhere: the pages in a browser.* The hoster fleet
  panel comes with hosters.
- **Storage buckets** — a registry of the host's and each organization's
  buckets, workspaces pinned to the one they were made in, existing ones
  pinned at boot, and moving a workspace by copy, catch-up and switch. See
  deploy.md → Several buckets. *Verify elsewhere: real R2, S3 and GCS
  buckets.* Open: deleting the old copy after a move (kept for now),
  choosing the bucket nearest the runner, and whether objects should be
  copied by the runner instead of through the API.
- **A feedback button** — in the organization's header (and sidebar) and
  the workspace header: Idea, Problem or Other, a title and details, sent
  with the page (no query string), the org and workspace when the sender
  belongs to them, the app version and the window size; admins read it on
  `/admin/feedback` and mark it seen or done. Open: the request was cut off
  after "allows me to" — attaching a screenshot and seeing one's own
  feedback and its status are the likely next asks.
- **`yard login`, `yard org`, `yard workspace`** — the CLI signs in with a
  device code confirmed in the browser and keeps a personal API key in the
  system keychain (or a 0600 file); then list workspaces, open a shell in
  one, and pull and push files. See runner.md → Working with workspaces from
  a terminal. *Verify elsewhere: real keychains and a real terminal.*
- **Comments** — threads on canvas blocks and on passages of a project's
  spec, live for everyone in the workspace, with `@` mentions and answers
  notified. Next: passages of notes, and margin markers that follow the
  text.
- **Agent accounts by API key** — a person can add an Anthropic, OpenAI or
  Cursor key instead of signing a CLI in; it is sealed like a sign-in and
  reaches the CLI through its environment for one turn. Per person for now.
  *Verify elsewhere: one turn with a real key for each provider.*
- **Legal pages from Markdown** — the Terms of Service and the Privacy
  Policy live in `docs/legal/` with front matter (title, effective date,
  version, summary) and are rendered into the same static pages at build
  time; any further document there gets `/legal/<slug>`. *Verify elsewhere:
  screenshots and the web image (no browser or Docker in the development
  environment).*
- **Docs in the app** — `/docs` rendered at build time from
  `docs/public/**.md`: what Yard is, getting started, installing the CLI and
  a runner, a page per feature, hotkeys, the CLI reference, the API
  reference generated from the OpenAPI document (`/docs/api`), tutorials
  with live demos on sample data, example uses and prompts, and tips. Pages
  carry `updated` and `covers` front matter; `bun run check:docs` warns when
  a page is older than the code it covers, and AGENTS.md asks agents to keep
  them current. *Verify elsewhere: screenshots, the demos in a browser and
  the web image (no browser or Docker in the development environment).*
- **Link previews** — title, description and image for link blocks, fetched
  inside the workspace's box (`link.preview`), so the request has the box's
  network position and no more.

### Next: delivery, keys, admin and the fleet

Asked for by the product owner on 2026-10-03. Each entry says what it is,
why, a design sketch, what it needs first, and what is still open. Ideas
taken from Eye of Horus are described in [eye-of-horus.md](eye-of-horus.md).

#### Hosters, separate from runners

Runners are the workspace environment; hosters run builds and preview
environments, under a wildcard domain (`yard.domain.com` points at the
hoster, `*.domain.com` at `yard.domain.com`). The first slice is built
(enrolment, link, `yard hoster`, the Hosters page, a built-in static app
proving DNS, TLS and routing); apps, builds, sockets, sleeping, databases,
AI-drafted settings and branch environments are steps 144–149. The full plan
is in [hoster.md](hoster.md). Needs a machine with a public IP and a
wildcard domain to prove.

### Next: the workspace, reworked

From the product owner's list of 2026-10-03. Each entry is a planned step in
[todo.md](todo.md) (Phases 36–40), which says what to build; here is why and
what is still open.

- **Block handling (116–120)** — *built: icons and the "…" menu, the
  preview switch, copy and paste (same workspace fully, notes, links and
  groups across workspaces), the Add menu and the mode icons; still to do:
  the extracted-file block from a repository drag, and copying files
  between workspaces.* The block action bar gets icons for the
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
- **Sheets (186)** — done: spreadsheet-style tabs under the workspace
  canvas, each sheet a document of its own (Creative, Dev, Leadership…). A
  block can be shown on other sheets as a mirror (same block, its own place,
  turned off per sheet), the chat and Create spec take their context from the
  sheet that is open, and a sheet can be restricted to some people. Sheets
  are the workspace canvas's only: a project keeps one canvas. They are meant
  to fit Nested canvases (122) and Org contexts (130): an org context could
  be a sheet shared by many workspaces. *Open:* keeping a restricted sheet's
  files from the workspace's own agent and terminals (separate box users per
  sheet), history and undo per sheet, comments anchored to a sheet.
- **Org contexts (130)** — the global, org-scoped contexts come back: a
  canvas of blocks and files kept by the organization, added to any number
  of workspaces as a nested canvas, kept in step everywhere (also across
  runners) with a few seconds' delay. *Open:* where the source of truth
  lives (the org's bucket, with each runner holding a copy, needs storage
  set up; without a bucket, the runner of the first workspace that uses it),
  and who may edit one.

### Next: in the product

- **Organization-wide agent keys** — the same key account, owned by the
  organization and used by members who have none of their own (needs a
  policy for who may spend it).
- **Resuming an agent's own session** — turns are self-contained today (the
  prompt carries the conversation). Keeping the CLI's session files per
  chat and account would give agents their full tool history back.
- **Spec review** — approve or reject each AI change to the spec.
- **Chat** — renaming chats and reopening closed ones (chats per person, with tabs, are step 114; dictation, `/` commands and `@` files are step 168; several chats of one's own, closing and clearing are step 175).
- **A closed project's own chat and files, read-only** — today a closed
  project shows a closed state with Reopen; its chat and files are reachable
  again only after reopening.
- **File blocks that follow their file** — a block keeps pointing at a path
  after the file is moved or copied elsewhere; a `source` on file blocks
  would let moves carry the blocks with them and stop repeat copies.
- **Conflict review for edits made while the runner was away** — they are
  held, applied after a history commit, and can be undone as a whole; a view
  of what they changed, block by block, would let a person keep some.
- **Integrations** — Account → Integrations and Settings → Integrations
  exist (step 169): a service connected with a person's or an
  organization's own key, sealed and checked with the service first, a
  person's key before the organization's. Mistral (dictation) is the first.
  Next on the same pages:
  - *More keyed services* — OpenAI, Deepgram or ElevenLabs as other
    speech-to-text engines; Luma for image and video generation; an
    instance-wide default key set by the instance admin.
  - *OAuth connections* — Linear, Jira, Slack, Google Drive, Figma, Notion,
    Sentry: a sign-in instead of a pasted key, per person or per
    organization, with the tokens refreshed and sealed like GitHub's.
  - *Agent tools* — MCP servers (a URL or a command run in the box, with
    secrets passed per turn), plugins and skills that an organization
    enables for its agents, and a person or a workspace narrows.
  - *Per workspace* — which of the organization's integrations a workspace
    may use, and who may spend a shared key (a monthly cap, usage on
    Settings → Usage).
  - *Webhooks out* — tell Slack or a URL when a project finishes or asks a
    question.
  Agents can already say an integration is missing and offer to suggest
  it. See "Ideas: the canvas for the whole team" for Jira, Drive and Figma.

### Ideas: the canvas for the whole team

Ideas from the product owner on 2026-10-03, not yet planned in
[todo.md](todo.md). They follow from treating a workspace as the team's
board (engineering, design, leads) and not only as a place to start agents.

- **More block types** — a kanban board, a backlog of tasks, and similar
  structured blocks that live on the canvas next to notes and files, and
  that an agent can read and update like any other block. More custom
  blocks follow the same pattern as the roadmap block below: a view over a
  file in the workspace (a changelog, a decision log, a table of open
  questions, a release checklist), which a person or an agent fills in and
  refreshes, and which can be selected into a project like a note. *Open:*
  whether a board's cards are blocks themselves (so they can be selected
  into a project) or rows inside one block, and whether every custom block
  is built into Yard or a workspace can describe its own (a file, a schema
  for what is parsed out of it, a layout).
- **Roadmap block** — a block that shows a roadmap (phases, items, their
  state) parsed out of a file that was extracted onto the canvas, such as
  a repository's `docs/roadmap.md`. A regular file is parsed by its
  headings and lists; one that has no such shape is read by an agent, which
  writes the structured form the block draws. **Refresh with AI** runs that
  agent again when the file or the work behind it has changed, and shows
  what moved since the last refresh. The file stays the source: the block
  is a view of it, and it can be pinned or selected into a project like any
  other block. *Open:* where the parsed form is kept (beside the file, or
  in the block), whether editing an item in the block writes back to the
  file, and whether a refresh is a normal chat turn (so it shows up in chat
  and costs what a turn costs) or a job of its own.
- **Jira as live context** — connect a Jira project and show its issues on
  the canvas, kept live, without Yard becoming a tracker itself. An issue
  block can be selected into a project like a note. As a custom block this
  is one of several: a single issue, a board or sprint, and the result of a
  saved filter (JQL), each with its status, assignee and a link back to
  Jira, so an agent gets the issue text and its comments as context and a
  finished project can be linked to the issue it came from. The connection
  itself is an organization integration (see "Integrations" above).
  *Open:* read-only or two-way (moving a card in Yard moves it in Jira, a
  project that finishes comments on its issue), and whether Linear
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

### Left open after checking against Eye of Horus

- Sessions a person can list and revoke (keys survive a password change
  today; an admin's "sign out everywhere" does revoke them).
- The CLI sign-in page showing where the request came from (address, time),
  against device-code phishing.
- Estimated cost for agents that report none (Codex), and AI budgets.
- A terminal opened on a runner's own address stays open after its person
  loses access (checked when it opens, as through the relay).
- Copying objects between buckets reads each one whole into memory (a
  presigned PUT needs its length); files deleted during a move are not
  deleted in the new bucket.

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
- **Scale-out API** — first part built (`CLUSTER=postgres`: a process
  registry, runner calls forwarded to the process holding the runner, hub
  events on every process through `LISTEN/NOTIFY`, periodic jobs under
  advisory locks; see deploy.md → One API process, or several). Still to
  do: forwarding streams (terminals, agent turns, sign-ins, live documents),
  presence across processes, and moving one-time values and pending
  uploads into tables. Needs a multi-instance deployment with a real
  Postgres to prove.

### Still to verify from earlier phases

Docker driver and box image, host POSIX mode, a real bucket, a real GitHub
App, real agent CLIs end to end, GPU and the virtual display, the compose
install, direct mode as root, self-update through a service manager, and the
terminal resize fix on macOS: all under "Needs a manual check" in
[todo.md](todo.md), each with the command to run.
