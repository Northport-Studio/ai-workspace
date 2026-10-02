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
7. **Agents** — CLI sign-in, agent adapters, chat, containers, spec draft, Start working, Done flow.
8. **Display and GPU** — virtual display, screenshots, GPU passthrough.
9. **Hardening** — full-stack e2e, design parity sweep, security pass, retention, docs.

## Later

- **Hosted apps ("hoster")** — preview environments for container worktrees.
  A separate enrolled instance with its own domain and TLS, not part of the
  runner. Contract stubs live in `packages/shared/src/protocol/hoster.ts`;
  design in `docs/hoster.md`.
- **Agent accounts by API key** — today an agent account is a CLI sign-in;
  an Anthropic or OpenAI key per person or per organization would be a
  second way in.
- **Resuming an agent's own session** — turns are self-contained today (the
  prompt carries the conversation). Keeping the CLI's session files per
  chat and account would give agents their full tool history back.
- **Runner writes as the workspace user** — drop privileges for canvas file
  writes instead of checking paths as root (see security.md).
- **Link previews** — titles and images for link blocks, fetched inside the
  workspace's box.
- **Email delivery** — a real transport for verification codes, invites and
  notifications.
- **Integrations** — Luma (image/video generation), Figma frames as context, Linear issues.
- **Spec review** — approve or reject each AI change to the spec.
- **Chat** — multiple chat tabs, dictation.
- **Comments** on blocks and spec lines.
- **Live view** — stream a container's display (noVNC) into the app.
- **Billing** — plans, metered official GPU runners.
- **Scale-out API** — the runner link registry, document rooms and login
  state are in-process today; moving them to Postgres `LISTEN/NOTIFY` or
  Redis allows more than one API instance.
- **Per-member agent uid** — run each turn under its own POSIX uid inside the
  box so one member's agent credentials are never readable by another member
  with a terminal in the same container.
- **Email delivery** — a real transport behind `sendEmail`.
