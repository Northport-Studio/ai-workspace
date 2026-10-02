# Architecture

```
 browser ──HTTPS + WS──▶  API  ◀──one outbound WS per runner──  runner ──docker──▶ boxes
    │                      │                                     │
    │                      ├─ Postgres (rows only)               ├─ workspace homes (files, git)
    └── signed PUT ───────▶└─ signs URLs ─▶  R2 / S3 / GCS  ◀────┘ signed PUT/GET
```

## Components

**Web** (`apps/web`) — a static SvelteKit SPA. It calls the API origin
directly with a session cookie; there is no server-side proxy.

**API** (`apps/api`) — connects things and stores rows: auth, orgs,
workspaces, containers, chats, GitHub, signed upload URLs. It relays realtime
frames between browsers and runners. It runs no files, no git, no containers.

**Runner** (`apps/runner`) — a daemon you start on any machine with Docker.
It dials out to the API, so it needs no inbound port. It owns:

- one **POSIX user per workspace** (in a POSIX group per org) whose home
  directory is the workspace;
- one **box** (Docker container) per workspace and one per task container;
- git clones, worktrees, terminals, agent CLIs, the virtual display;
- continuous sync of workspace files to the org's bucket.

If a runner is offline its workspaces are read-only, served from the bucket.

**Box** (`docker/box`) — the image boxes run: git, gh, ripgrep, node, bun,
chromium, Xvfb, and the agent CLIs. A box runs as the workspace uid with the
workspace home mounted at the same absolute path.

## Filesystem on a runner

```
<dataDir>/home/hws-<id>/            ~  (workspace home, a git repo for history)
  canvas/                           block files: notes (.md), link (.json)
  uploads/                          uploaded files and images
  contexts/<id>/                    reusable context groups
  .horus/                           block metadata, Yjs state, attachments
  repos/<repo>/                     primary clones (reference only)
  <container-slug>/                 one per task container, its own git repo
    spec.md
    canvas/  .horus/
    <repo>/                         git worktree on branch ctr/<container-slug>
<dataDir>/run/<boxId>/              per-box runtime dir, mounted at /run/horus
<dataDir>/state/                    uid/gid allocations, runner state
<dataDir>/archive/  trash/          archived workspaces, deleted containers
```

The home's git history tracks only `canvas/`, `uploads/`, `contexts/` and
`.horus/`. Edits are committed in batches: 20 seconds after the last change,
or on Save.

## Protocols

- **Runner link** (`packages/shared/src/protocol/link.ts`): JSON frames over
  `GET /ws/runner` with a bearer token. `hello` → `welcome`, bidirectional
  `rpc.req` / `rpc.res`, `stream.data` / `stream.end` for terminals, agent
  turns and logins, `event`, `ping` / `pong`. Runners reconnect with backoff
  (1 s → 30 s) and a 60 s silence watchdog.
- **Browser hub** (`packages/shared/src/protocol/ws.ts`): one socket per tab
  on `GET /ws`. JSON frames for subscriptions, presence and events; binary
  frames for Yjs sync, tagged with the document id.
- **HTTP**: `/v1/*`, described by `/v1/openapi.json`; types and client are
  generated into `packages/shared/src/generated/openapi.ts`.

## Collaboration

Canvas, notes and specs are Yjs documents. The API keeps an in-memory replica
per open document and relays updates; the runner holds the authoritative copy,
writes it to plain files, and commits. When an agent edits one of those files,
the runner diffs the change back into the document so open editors follow.

## Storage

Each org sets its own R2, S3 or GCS bucket (or uses the platform default).
The API only signs URLs. Browsers upload straight to the bucket, then the
runner pulls the file into the workspace. Runners push changed files, git
bundles and a manifest. Archived workspaces and deleted containers lose their
runtime immediately; their files stay in the bucket for the org's retention
period.

## Security boundaries

| Boundary | Enforced by |
| --- | --- |
| Tenant (org / workspace) | every handler resolves scope from the row (`apps/api/src/lib/scope.ts`) |
| Browser → API | session cookie, CORS allowlist, origin guard on writes and WS upgrades |
| API → runner | runner token (stored hashed); each RPC checks the workspace lives on that runner |
| Workspace → workspace | distinct POSIX uid per workspace, home mode 0700 |
| Code → host | boxes: non-root uid, all capabilities dropped, no `docker.sock`, no privileged mode |
| Paths | symlink-aware jail on every wire path |
| Secrets | sealed at rest (AES-256-GCM), passed per call, redacted from logs |
