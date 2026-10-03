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

### Next

- **Organization-wide agent keys** — the same key account, owned by the
  organization and used by members who have none of their own (needs a
  policy for who may spend it).
- **Resuming an agent's own session** — turns are self-contained today (the
  prompt carries the conversation). Keeping the CLI's session files per
  chat and account would give agents their full tool history back.
- **Spec review** — approve or reject each AI change to the spec.
- **Chat** — multiple chat tabs, dictation.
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
  files); both commands say "not available yet" today.
- **Conflict review for edits made while the runner was away** — they are
  held, applied after a history commit, and can be undone as a whole; a view
  of what they changed, block by block, would let a person keep some.
- **Integrations** (Luma and the like) — agents can say one is missing and
  offer to suggest it; there is no integration settings page yet.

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
- **Hosted apps ("hoster")** — preview environments for project worktrees.
  A separate enrolled instance with its own domain and TLS, not part of the
  runner. Contract stubs live in `packages/shared/src/protocol/hoster.ts`;
  design in `docs/hoster.md`. Needs a host with a wildcard domain.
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
