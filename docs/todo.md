# Build tracker

One line per build step. `[x]` done and verified, `[~]` built but with a
manual check still open (listed at the bottom), `[ ]` not started.
`bun run check:docs` verifies every step number appears exactly once.

## Phase 1 — Foundations

- [x] 1. Extract the design and write the design inventory
- [x] 2. Scaffold the bun workspace root
- [x] 3. Write the development docs, roadmap and tracker
- [x] 4. Create `packages/shared` with the contract, protocols and ids
- [x] 5. Scaffold `apps/api` (Hono + OpenAPI + CORS + error mapping)
- [x] 6. Add drizzle with a Postgres/PGlite dual driver and migrations
- [x] 7. Generate OpenAPI types and the typed client into shared
- [x] 8. Scaffold `apps/web` (SvelteKit SPA, Tailwind 4, direct API calls)
- [x] 9. Scaffold `apps/runner` (CLI entry, config, logging)
- [x] 10. Add CI and the root check pipeline

## Phase 2 — Design system

- [x] 11. Design tokens and base CSS in shared
- [x] 12. Form and display primitives
- [x] 13. Overlay, navigation and layout primitives
- [x] 14. Stateless product components
- [x] 15. `/design-system` page and the catalog check
- [x] 16. Screenshot capture script; compare against the design

## Phase 3 — Accounts

- [x] 17. Email + password auth and sessions
- [x] 18. Placeholder email sender
- [x] 19. Organizations, members, roles and invites
- [x] 20. Secret sealing
- [x] 21. Auth state and the auth pages
- [x] 22. Home page
- [x] 23. Org shell, org settings and the setup wizard
- [x] 24. Auth and tenant-isolation integration tests

## Phase 4 — Runner core

- [x] 25. Runner registry
- [x] 26. API side of the runner link
- [x] 27. Runner link client and enrolment
- [x] 28. POSIX users and groups on the runner
- [~] 29. Box driver abstraction, Docker driver and the box image
- [x] 30. Workspace filesystem layout, path jail and file RPCs
- [x] 31. In-box git runner
- [x] 32. Terminals (PTY) end to end
- [~] 33. Object storage: presigning, org bucket config, uploads and runner sync
- [~] 34. Package the runner for servers and desktops
- [x] 35. Runner integration tests

## Phase 5 — Workspaces, canvas, collaboration

- [x] 36. Workspaces (API, provisioning, settings, archive)
- [x] 37. Browser realtime hub
- [x] 38. Yjs document sync with runner-side persistence
- [x] 39. Canvas data model
- [x] 40. Canvas engine
- [x] 41. Block types, the note editor and Expand
- [x] 42. Ingest: upload, drag-and-drop and paste
- [x] 43. Workspace shell
- [x] 44. History, revert and manual save
- [x] 45. Share (workspace roles, invites, link access)
- [~] 46. Read-only mode when the runner is offline

## Phase 6 — GitHub and code

- [~] 47. GitHub App (config, install, webhook, installation tokens)
- [~] 48. Per-user GitHub connections
- [x] 49. Repo import and attach to a workspace
- [x] 50. Repo explorer, highlights and file blocks
- [x] 51. Files tab (Monaco workbench per worktree)
- [x] 52. Git tab (commits, diffs, PRs)
- [x] 53. Footer Git panel

## Phase 7 — Agents and the spec flow

- [~] 54. Agent credential vault and the CLI login flow
- [x] 55. Agent adapters and the turn runner
- [x] 56. Chat API (messages, queue, cancel, streaming, prompts)
- [x] 57. Chat UI
- [x] 58. Workspace agent
- [x] 59. Containers and the Create spec dialog
- [x] 60. Container view and the spec draft
- [x] 61. Container linking and sync-back
- [x] 62. Start working, progress and stop
- [x] 63. Done flow (push, PRs, merge, delete)
- [x] 64. Agent and chat integration tests

## Phase 8 — Display and GPU

- [x] 65. Virtual display and screenshot capture
- [~] 66. GPU passthrough and the desktop runner profile

## Phase 9 — Hardening

- [x] 67. Full-stack e2e harness
- [x] 68. E2E journeys
- [x] 69. Design parity sweep
- [x] 70. Security hardening
- [x] 71. Org settings and retention
- [x] 72. Hoster preparation (contract stubs, docs)
- [x] 73. Close out docs and the tracker

## Phase 10 — Runners everywhere

- [~] 74. Compiled runner for macOS, Linux and Windows, served by the API with a one-line installer

## Phase 11 — Canvas handling

- [x] 75. Canvas handling: every block is grabbed anywhere (text, buttons, placeholders) and resized from corners and edges with a minimum per type; the Repo tool opens a searchable repository menu that places the repo block directly; a context is a solid card of previews and its blocks drag back out
- [x] 76. Notes as blocks: a handle beside every block of a note (drag to reorder, click for Turn into / Duplicate / Delete / Move, `/` on an empty line); images, files and link cards as blocks of a note, attached from the menu, by paste or by dropping files on it; blocks drag between a note and the canvas in both directions; double-click expands a note

## Phase 12 — Runners in the field

- [x] 77. Agent sign-in no longer reports "ended before it finished" on success: login events are handled in order and the end of the stream waits for the credentials to be saved
- [x] 78. The runner link stays up when idle: pings from both ends, sleep detection, a forced reconnect when a socket will not close; macOS runners hold a no-idle-sleep assertion
- [~] 79. Install modes: Docker (default, one container per workspace, home at `/home/yws-…` inside it) or direct on the machine (confirmed, not containerized; one POSIX user per workspace as root on Linux)
- [~] 80. The runner as a compose file (`/runner-compose.yml`, `deploy/runner-compose.yml`) configured by `RUNNER_TOKEN` and `RUNNER_API_URL`
- [x] 81. Self-update: `yard-runner update`, update notices in the log, `status` and the Runners page, optional `RUNNER_AUTO_UPDATE`
- [x] 82. Moving a workspace copies its home straight from one runner to the other; it switches only when the copy is complete
- [x] 83. "Delete container worktrees when done" acts when a pull request is merged or the container is marked done by a person, never on unpushed work; starting the container again restores the checkout

## Phase 13 — The spec as a document

- [x] 84. The spec is a block editor that points at the canvas: references (`[[kind:target]](label)` for an image, a file, a link, a block or a repository) as cards and as mentions inside text, resolved live from the container's canvas; a canvas block dragged into the spec is referenced, not moved; dropped files are uploaded and referenced; "Reference a block…", "Mention a repository…" and `@` open a picker that links a workspace block into the container when it is picked; the agent's prompt explains the form

## Phase 14 — The workspace frame at work

- [x] 85. The frame follows the work: each sidebar hides from a button in its own top row (a panel icon, not a header glyph) and comes back from the same icon at the top corner of the view, in room the view's top row keeps free; "Create spec" with nothing selected takes the whole canvas as context; the chat opens for the person who creates a container or presses Start (once, on a wide window; a phone shows activity on "Show chat"); file names in agent replies and tool steps that are real files of the chat's directory open in Files, at the line when one is given

## Phase 15 — Files and offline

- [x] 86. The Files tab lists what is really in a workspace's or container's directory (files an agent left at the root included), without a box round trip; boxes are not re-checked before every command
- [x] 87. Offline: images and files are served from the bucket copy while the runner is away; a workspace leaves a dead runner only when a synced copy exists (clones, worktrees and boxes are rebuilt), and the banner and settings say what a missing bucket means; a returning runner lets go of copies that moved away

## Feature parity with the product summary

| Feature | Step | Status |
| --- | --- | --- |
| Sign up / sign in with email + password, verification code logged | 17, 18, 21 | done |
| Organizations, roles, invite by email or link | 19, 23 | done |
| Org setup wizard | 23 | done |
| Register your own runner; official and org runners | 25–27, 34, 74 | done |
| Runner as one executable per platform, installed with one command from the app | 74 | done on macOS; Linux and Windows builds exist and need a manual check |
| POSIX user per workspace, group per org, `~` and `~/<container>` | 28, 30 | done (host mode needs a root check on Linux) |
| A Docker container per workspace and per task; agents only inside | 29, 55 | done (the Docker driver itself needs a manual check) |
| Files on the runner and in the org's R2/S3/GCS bucket via signed URLs | 33 | done (a real bucket needs a manual check) |
| Workspace per project on a chosen runner; move (runner to runner, no bucket needed), archive | 36, 71, 82 | done |
| Runner install modes (Docker / direct), compose install, self-update | 79–81 | done; the Docker box layout, direct mode as root and the compose file need a manual check |
| Live collaboration and presence | 37, 38 | done |
| Canvas: notes, images, links, repos, file blocks, contexts, containers | 39–41, 50, 75 | done |
| Notes as ordered blocks with attachments; blocks move between notes and the canvas | 76 | done |
| Select / Hand modes, box-select, middle-mouse pan, Expand | 40, 41 | done |
| Upload, drag-and-drop, paste images and text | 42 | done |
| History with revert, batched saves, manual Save | 44 | done |
| Share: roles, org-wide access, link | 45 | done |
| Read-only when the runner is down | 46 | done (the stored copy needs a bucket: manual check) |
| GitHub App; each user connects their own GitHub and commits as themselves | 47, 48 | done (a real GitHub App needs a manual check) |
| Repo import; highlights with notes; extract files as blocks | 49, 50 | done |
| Files tab with syntax highlighting and editing | 51 | done |
| Git tab: commits, diffs, PRs; footer Git panel | 52, 53 | done |
| Claude / Codex / Cursor sign-in with the paste-code flow | 54 | done against a scripted CLI; the real CLIs need a manual check |
| Workspace agent and per-container agent chat with context chips | 56–58 | done |
| Create spec → container with worktrees on `ctr/<slug>` | 59 | done |
| Spec draft, collaborative refinement, container canvas, sync back | 60, 61 | done |
| Start working: plan, progress, stop, asks when context is missing | 62 | done |
| Done: push, open PRs, merge, delete container; chat log stays | 63 | done |
| Terminals per container | 32 | done |
| Screenshots, virtual display, GPU | 65, 66 | page screenshots done; the virtual display and GPU need a manual check |
| Retention for archived workspaces and deleted containers | 71 | done |
| End-to-end tests and screenshot verification | 16, 67–69 | done: browser journeys in `e2e/`, every screen captured, parity recorded in `docs/design/parity.md` |
| Hosted apps for worktrees | 72 | later (stubs only) |
| Luma integration | — | out of scope |

## Needs a manual check

These could not be exercised in the development environment (no Docker, no
root, no real bucket). Each lists what was verified instead.

- **Box image and Docker driver (29).** `docker build -t yard-box docker/box`,
  then `docker run --rm yard-box sh -c 'claude --version; codex --version; cursor-agent --version; git --version; chromium --version'`.
  Verified instead: the exact `docker run` / `docker exec` arguments
  (`apps/runner/src/box/docker.test.ts`) and every runner feature through the
  process driver.
- **Host POSIX mode (28).** As root on Ubuntu: start a runner with
  `RUNNER_POSIX_MODE=host`, create a workspace, then `getent passwd | grep yws-`
  and `ls -ld /var/lib/yard/home/yws-*` (mode `drwx------`, owned by the
  workspace user). Verified instead: the `groupadd` / `useradd` commands
  issued and the allocation rules.
- **Real R2 / S3 / GCS bucket (33).** Settings → Storage → Test connection
  against a real bucket. Verified instead: the presigner against the AWS
  documentation's example signature, and uploads against an in-memory S3
  double, and browser uploads through the API relay.
- **Runner installers (34).** `sudo ./deploy/install-runner.sh --api … --token …`
  on a clean Ubuntu host, and `docker compose -f docker-compose.runner.yml up`.
- **Compiled runner on Linux and Windows (74).** `curl -fsSL <api>/install.sh | sh -s -- --token …`
  on an Ubuntu machine (as root: `host` mode and a system unit; as a user:
  `off` mode and a user unit), and `irm <api>/install.ps1 | iex` on Windows
  with Docker Desktop. Verified instead: the macOS build end to end against a
  local API (download, checksum, box image build, enrolment, a workspace
  with a box, launchd service), the Linux and Windows builds compile, and
  the API's download routes (`apps/api/src/lib/runner-dist.test.ts`).
- **Offline copy from storage (46).** With a bucket configured, stop the
  runner and reload the workspace: the canvas shows the last synced copy,
  read-only. Verified instead: the snapshot is written, uploaded and served
  (`apps/runner/src/workspace.test.ts`), and the read-only state in the
  browser with the runner stopped (without a bucket the page keeps the copy
  it already had).
- **Box layout on a real Docker (79).** After updating a runner, open a
  terminal in a workspace: `pwd` prints `/home/yws-…` and `git worktree
  list` in a repository with containers still resolves. Boxes made by an
  older runner are replaced on first use (label `yard.layout`). Verified
  instead: the `docker run` arguments, and every feature through the
  process driver.
- **Direct mode as root on Linux (79).** `yard-runner up --mode direct` as
  root: commands should run as the workspace's own user (`ps -o user= -p …`
  shows `yws-…`), and one workspace's terminal must not be able to read
  another's home. Verified instead: the mode choice and confirmation, the
  `setpriv` arguments, and direct mode as an ordinary user (everything runs
  as that user).
- **Compose install (80).** Deploy `deploy/runner-compose.yml` on a Linux
  host (Coolify or `docker compose`) with `RUNNER_TOKEN` and
  `RUNNER_API_URL`; the runner should come online and build the box image.
  The file parses and its boot script is syntax-checked, but no Docker
  daemon was available to run it. The pinned Docker CLI and buildx versions
  in it are the first thing to look at if it fails.
- **Self-update on macOS and Windows, and through a service (81).** Verified
  on Linux end to end against a local API (0.1.0 → 0.2.0, checksum, swap);
  the launchd/systemd restart after it and the Windows rename were not run.
- **Idle link on a sleeping Mac (78).** Leave a macOS runner idle for an
  hour with the lid open: it should stay online (`keep_awake` in the log).
  Close the lid and open it: `link_woke`, then either nothing or one
  reconnect. Verified instead: a link that stays up on the runner's own
  pings and one that is dropped and redialled when the API goes silent
  (`apps/runner/src/link.test.ts`).
- **A real GitHub App (47, 48).** Create the App as described in
  `docs/github-app.md`, set `GITHUB_APP_*`, install it from Settings →
  Repositories, connect an account, mount a private repository, push a
  branch from a container and open a pull request. Verified instead: the
  whole flow against a stand-in GitHub with real git remotes
  (`apps/runner/src/github.test.ts`), including token refresh, webhook
  signatures and one person not seeing another's repositories.
- **Real agent CLIs (54, 55, 77).** On a runner with the box image: Account →
  Agents → add Claude Code, open the URL, paste the code; the same for
  Codex (device code) and Cursor. Then send one chat message with each and
  check that text streams, tool steps are listed and a to-do list shows as a
  plan. Verified: the Claude Code and Codex sign-in drivers against the real
  CLIs up to the point a person has to act (the OAuth URL and the device
  code come out), and the whole flow, including the moment the credentials
  are saved, against a scripted CLI that speaks Claude Code's format.
  Finishing a real sign-in, and a real turn, were not possible here. If a
  CLI's output has changed, the parser to adjust is in
  `apps/runner/src/agent/adapters/`.
- **Virtual display and GPU (65, 66).** In a container terminal on a Docker
  runner: `yard-shot screen -o uploads/screen.png` after starting a window
  with `DISPLAY=$(yard-display)`. On an NVIDIA host with
  `nvidia-container-toolkit`: build `docker/box/Dockerfile.gpu`, switch
  "Use the runner's GPU" on in workspace settings, then `nvidia-smi` and
  `vglrun -d egl glxinfo -B` inside a container. Verified instead: page
  screenshots end to end with a real browser inside the (process) box,
  including the blank-page, overflow and console-error warnings; the exact
  `docker run` arguments for GPU and display sharing; and that the GPU
  setting is remembered per workspace and ignored on machines without one.
- **Deployment files (73).** `deploy/docker-compose.yml`, `apps/api/Dockerfile`,
  `apps/web/Dockerfile` and `deploy/Caddyfile.web` were written without a
  Docker daemon to try them on. Run the commands at the top of
  `docs/deploy.md` on a host with Docker and check that sign-up works
  through your TLS proxy.
- **History remote (71).** With a GitHub repository as the organization's
  "workspace history remote" and the App installed on its owner, save a
  canvas and look for the `yard/<workspace>` branch. Verified instead:
  the push to a local bare repository, and the URL rules.
- **Email.** Nothing is delivered: codes, invites and notifications are
  written to the API log. Wire a transport into `apps/api/src/lib/email.ts`
  before inviting people who cannot read that log.
- **One browser test hung twice (67, 68).** In about fifteen full runs of
  `bun run e2e` on a heavily loaded machine, `e2e/workspace.test.ts` twice
  stopped with the page no longer answering (once on Save to history, once
  on a reload). It did not happen in the last five runs and could not be
  reproduced on its own. If it happens again, the harness writes the stuck
  page's JavaScript stack to `test-results/e2e-failures/*.hung.txt`, which says
  whether the app or the browser stalled.
