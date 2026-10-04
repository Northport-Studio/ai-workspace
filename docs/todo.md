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

## Phase 16 — Projects

- [x] 88. A container is called a project in everything a person reads (code, routes and the API keep `container`). The bar under a finished spec always names the next step (`done-bar.ts`): without a repository or without commits it says so and offers "Take files into the workspace…" (`fs/transfer` into `~/uploads/<project>`, then onto the canvas) and "Close project"; with commits Push → Open PRs → Merge, each disabled button with its reason, and Close as the last step; Delete moved into a menu. Closing archives a project (confirm, "Close anyway" for unpushed work), lists it under "Closed · N" in the sidebar with Reopen and Delete forever, and its address shows a closed state. The chat log goes on the canvas when asked ("Add chat log to canvas"). "Create spec" works on a project's own canvas: linked blocks go by their workspace id, blocks made there are synced to the workspace first. Open: "Delete forever" on a closed project is refused by the API (`DELETE /v1/containers/{id}` answers `container_closed`)

## Phase 17 — Files beside the canvas

- [x] 89. Files beside the canvas: the sidebar has a Files section with the directory of the canvas on screen (the workspace home; on a project's page that project's directory with its worktrees to unfold), kept in step with the runner and read-only when it is away; a file from any tree (that section, the Files views, the repository explorer) goes onto a canvas from a button, a menu, the keyboard or by dragging its row there, as an image or file block that points at the file where it is, or at a copy in the canvas's `uploads/` when it lives elsewhere; files and folders are copied or moved between a project and the workspace from the same menu (`session.addFileToCanvas`, `fs/transfer`)

## Phase 18 — Groups, and projects on the canvas

- [x] 90. Groups and live project frames: a context is called a group in everything a person reads (the block type stays `context`); Ctrl/Cmd+G groups the selected blocks as one undo step, with the name typed on the spot, and Ctrl/Cmd+Shift+G ungroups where the group was (`groupBlocks`, `ungroupBlocks`); a group can sit in a group (never in itself or its own members) after a warning; dragging a block out of a group asks first. A project's frame on the workspace canvas shows that project's own canvas as live tiles (`ProjectPreview`, open only while the frame is on screen; the linked list while it loads or the runner is away); a tile dragged out is taken into the workspace (`sync-back`), a block dropped on the frame is linked. The repository placeholder of older canvases becomes the repo block as soon as the runner is asked to clone, and keeps the reason on the block when it cannot. The moment the runner is offline the canvas stops a drag or resize in progress, refuses edits with one message, shows "Runner offline" on its status chip, and reads its document again so nothing the server dropped stays on screen

## Phase 19 — A runner that stays up, and what the roadmap had next

- [x] 91. The runner no longer freezes on a terminal resize: the size is written to the relay from inside the box, never by the runner opening a named pipe (which blocked the whole daemon on macOS — `EINTR`, offline, no logs until interrupted). Liveness is checked every 10 s from both ends and a runner that stops answering a write is dropped at once, so the workspace turns read-only within seconds; uncaught errors are logged instead of ending the daemon
- [x] 92. A changed master key is survivable: `MASTER_KEY` for hosts without a persistent disk, a loud log when a key is created, unreadable secrets read as missing (sign in or connect again) instead of a 500, and a refused clone says what to connect
- [x] 93. Projects close and reopen (`~/.archived/<slug>`, `closed_at`), files copy and move between a project and the workspace (`fs.transfer`), the chat log becomes a block only on request, and blocks taken out of a project land on a free spot with their grouping
- [~] 94. Email delivery through SMTP or Resend (`EMAIL_TRANSPORT`), never failing the request that caused the mail
- [~] 95. Agent accounts by API key: a key instead of a CLI sign-in, sealed like one, handed to the CLI for the turn only
- [x] 96. Link previews: title, description and image of a link block, fetched inside the workspace's box

## Phase 20 — Roadmap: accounts by key, link previews

- [x] 97. The screens for both: Account → Agents offers "Sign in with …" and "Use an API key" side by side (`AgentAddPanel`; a password field, a hint per provider, never for the scripted agent), a key account carries an "API key" chip, has "Replace key" (add the new one, then remove the old) where a sign-in has "Sign in again", and says "The provider rejected this key." when it is; the key leaves the field when it is sent and is never in a toast, a URL or storage. A link block reads its page once when it is made (Link dialog, pasted or dropped address, a link card dragged out of a note) and on "Refresh preview" (`CanvasState.previewLink`, never on a read-only or offline canvas): site, title unless one was typed, two lines of description, and the picture as a cover where the block is wide or tall enough (`LinkBlock`); the preview joins the undo step that made the block; `img-src` allows `https:` for those pictures

## Phase 21 — Workspace settings

- [x] 98. Workspace settings are a tabbed dialog (880×620 with a tab rail; the whole window with a tab strip on a phone) whose tab is in the address (`?settings=resources`, `openSettings(tab)` in `apps/web/src/lib/settings/tabs.ts`), one component and one `*.svelte.ts` model per tab: General (name, default model, worktrees switch, archive), Runner (state, version, machine, move with its notes, GPU switch), Resources (usage of each container read every 5 s while the tab shows and the window is visible — tiles with sparklines, a meter row per container, GPU, storage as a stacked bar — and CPU / memory limits saved with `PATCH /v1/workspaces/{ws}` `limits`, owners only), Processes (per container, Kill behind a confirm), Projects (open ones with Stop agent / Close; closed ones with Reopen, Delete forever and, for owners behind a typed confirmation, Delete all) and Access (who can open it, with a way into Share). A runner in direct mode shows the disk only and says why; the sidebar's Closed section has "Manage…". Shared parts in `packages/shared/ui/settings/` (`TabRail`, `StatTile`, `Sparkline`, `Meter`, `UsageRow`, `StackedBar`, `LimitField`, `ProcessTable`, `SettingsListRow`, `SettingsSection`); `e2e/settings.test.ts`. Open: no "stop all containers" (the API has no route), a closed project's own size is shown only when the runner reports it per project (the total always is), and moving to another runner is not covered by a browser test (the test stack has one online runner)

## Phase 22 — Getting around the workspace frame

- [x] 99. The frame's quick ways. Header: the Yard mark at the far left goes to the organization's workspaces ("Yard home"; `/` is the public page also for someone signed in), and the two crumbs are menu buttons made of one stateless `NavSwitcher` (`packages/shared/ui/app/NavSwitcher.svelte`, on `/design-system`): the organization (every organization of the person, the open one checked, "Organization settings" for an admin) and the workspace (the organization's workspaces kept live over its channel and read again on opening, each with its runner's dot and a "working" marker, a search field past eight, "New workspace…" which opens the dialog in place, "All workspaces"); arrows, Home/End, Enter, Escape and type-ahead work, rows are links, and on a phone both crumbs stay, cut short, with the menu clamped to the window (`apps/web/src/lib/workspace/nav.svelte.ts`). Sidebar: "Show sidebar" carries the number of open projects, tinted and pulsing while an agent runs and amber while one waits for an answer; a project row shows quick actions on hover or focus (always on touch) — Stop agent while it runs, Start working / Resume when that is next, Close (one confirm, which says so when the agent is still at work; the API stops it), ⋯ for the rest — and its bar follows the agent's own task list as done/total with the percentage and the task it is on (`containerProgress` in `containers.svelte.ts`; the spec's criteria when the agent keeps no list, the stage bar before there is either), live for projects that are not open because `container.plan` arrives on the workspace channel; rows carry `data-project-drop` for blocks dragged off the canvas. Notifications: a "Clear" link empties the list (`POST /v1/notifications/clear`). Connection: the hub pings every 5 s while a workspace is open (`HubSocket.setPingEvery`, `{ type: "ping", t }` answered with the runner's round trip and silence), the footer shows "API 24 ms · runner 31 ms" toned by threshold and "last reply 8 s ago" once that is over 5 s, and `session.lagging` (no reply for 12 s, the runner silent for 20 s, or the socket reconnecting until its first answered ping) makes the canvases read-only until the next healthy reply (`apps/web/src/lib/realtime/health.svelte.ts`); fields an older API does not send are unknown, not lag, and a tab whose timers slept neither hangs up nor counts the nap. Terminal: Ctrl+Shift+C copies, Ctrl+C (⌘C) copies a selection and is the interrupt without one, Ctrl+V (⌘V) and Ctrl+Shift+V paste through `navigator.clipboard` as a bracketed paste (left to the browser's own paste event where reading is not granted), a right-click menu has Copy / Paste / Select all / Clear, and "Copied" shows for a moment. Journeys in `e2e/frame.test.ts`.

## Phase 23 — A canvas of blocks: no project frames, plain groups, the repo's branch, offline said on the canvas

- [x] 100. The workspace canvas holds blocks only. A project has no frame there (the sidebar lists projects): `container` blocks of older documents are read and never drawn, selected, counted or measured (`isOnCanvas`; the type stays in the schema), and `project-preview`, the frame's tiles and its drop target are gone. What a project links is `Container.links` on the API: the `IN N PROJECTS` badge is counted from the session's project list (`CanvasHost.projects`, `usageCounts`), and is a button listing those projects. A block goes into a project from "Link to project ▾" in its action bar or the selection bar (`POST /v1/containers/{id}/links`), or by dropping it on the project's row in the sidebar (`data-project-drop="<container id>"`, lit through `data-project-drop-over`); "Unlink from …" is in the same menu and behind the badge (`DELETE …/links/{block}`). On a project's own canvas "Take into workspace" (action bar and selection bar, after a confirm) sends blocks made there to the workspace (`POST …/sync-back`). Offline is said on the canvas: a red pill with a spinner, "Runner offline · read-only", top centre of the workspace and project canvases while `host.runnerOffline` or `host.lagging`, in place of the amber chip; the pointer is `not-allowed` over the surface and the blocks, panning and zooming still work, the page banner stays. The repo block's branch is a dropdown (`BranchPicker`, `RepoBranchState`): branches read on opening (`GET /v1/workspaces/{ws}/repos/{id}/branches`), a search field from nine up, choosing one checks it out on the runner (`PUT …/branch`) while the block says "checking out …", then the block's `branch` is written to the document and the block's file list, code blocks and the explorer read the repository again, on every tab; disabled while read-only or offline. Groups are only groups: the Group tool (and Ctrl/Cmd+G with nothing selected) makes an empty group in a free place, named on the spot; nothing lists or copies groups of other workspaces (`GET /v1/orgs/{org}/contexts` is no longer called), a block's `source` is ignored, and a group placeholder of an older document (`setup` of kind `context`) is read as an empty group (`upgradeBlock`). Journeys: `e2e/canvas.test.ts`, `e2e/groups.test.ts`, `e2e/spec-flow.test.ts`

## Phase 24 — What a workspace uses, and keeping it in bounds

- [~] 101. Limits and usage: CPU and memory ceilings per workspace (`--cpus`, `--memory` with swap capped, applied at a container's next start), live usage from `docker stats`, disk per part of the home, processes in a container with a way to end one, and "stop all containers"; none of it exists on a runner without containers, which says so
- [x] 102. Reference clones are read-only on disk (not only through the API) and can be put on another branch of the remote; projects created afterwards start from it and open their pull requests against it
- [x] 103. A project is no longer a block on the workspace canvas: what it links is kept on the project, old frames are removed the first time a project is read, closing a project stops its agent, and closed projects can be cleared out at once
- [x] 104. The connection is visible: each pong carries how the runner of the workspace is doing, and a terminal's prompt names the person and the workspace (`alex@asset-library`)

## Phase 25 — Settings the product owner asked for: per-workspace history, who may join, two-step sign-in, usage

- [x] 105. Settings round. A workspace's history remote is its own (Workspace settings → General, `PATCH /v1/workspaces/{ws}` `{ historyRemote }`, https only, checked before it is sent; gone from the org's Storage page and the setup wizard). Org → Members limits joining to email domains (`allowedEmailDomains`, `ChipListField`); an invite outside them is refused under the field and on the invite page (`domain_not_allowed`). Account → Security: an authenticator app (QR code drawn from `uqr`'s matrix by `QrCode`, the key shown beside it, recovery codes shown once with copy and download, turned off with a code) and passkeys through `@simplewebauthn/browser` (add, list, remove); sign-in asks for the code, a recovery code or a passkey after the password, and "Sign in with a passkey" needs no password. The runners page flips a runner online/offline from the org channel's `runner.status` (the poll stays as the fallback) and says when an offline one was last seen. Archived workspaces get View (read-only from the stored canvas, `ArchivedWorkspace`: banner, no terminal, chat or projects; "nothing to view" without storage) and Recover (`POST …/unarchive`, a runner picker when it is not obvious, the card follows the status to ready). Retention offers 3, 7, 14, 30, 90, 365 days and forever. Org → Usage: totals and every container of the organization, every 10 s (`ContainerUsageTable`). Account has the org settings' layout (`SettingsLayout`, `SettingsHeading`): Profile, Security, Agents, GitHub at `/account/*`; `/account#agents` and `#github` still land there. A GitHub connection the server can no longer read says "needs to be renewed" with Reconnect, in Account and in Repositories. Journeys: `e2e/org.test.ts`, `e2e/security.test.ts`

## Phase 26 — The canvas's own tools: organize, undo for every step, pins, notes written beside the canvas

- [x] 106. Canvas round. "Organize…" (toolbar, and the new canvas menu on a right-click) opens `OrganizeDialog`: by type (a grid section per kind, repos with their code excerpts beside them, from the top-left of the content) or by proximity (islands of blocks within 60/120/240 px of each other are tidied by type around their own centre and pushed apart if they would overlap; loose blocks are collected into one area beside them), with a before/after preview and a summary, applied as one undo step (`packages/shared/src/canvas/organize.ts`, unit-tested). Every canvas action is one named undo step on the canvas's `Y.UndoManager` (move, resize, add, upload — whose finished file is folded into the step that made the block —, delete, group, ungroup, rename, link preview, note drag-in/out, organize, pin); the toolbar has Undo / Redo with the step's name ("Undo move"), and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y; text typed in a note is the note editor's own Undo while the caret is in it. Blocks can be pinned (block and selection bar, `PINNED` marker; `pinned` on the block); the chat's Context line and Create spec name them. A note is no longer edited on the canvas: a click selects it, a double-click, Enter or "Edit" opens it in a resizable pane beside the live canvas (width remembered, the explorer has its own), full screen below 900 px. The selection bar is an overlay beside or above the tools and never moves them

## Phase 27 — Files on the canvas show what is in them; nothing typed before the runner went is lost

- [x] 107. Files round. A file block shows a preview sized to the block and whole in the expanded view (double-click or Enter opens it, Download is there): Markdown rendered by the chat's renderer (raw HTML escaped, no images fetched), plain text, code highlighted with line numbers (HTML, XML, SVG, Svelte and Vue are code, never rendered; more grammars in `highlight.ts`), images, `<video controls>`, `<audio controls>`, and PDFs in the browser's own viewer from a blob of the bytes (the API's `Content-Security-Policy: sandbox` keeps the viewer from running on the file URL itself), anything else the plain card (`FilePreviewBlock`, `FilePreview`; `apps/web/src/lib/files/preview*.ts`). Text is read when the block is near the screen, at most 64 KB ("… truncated"), binary bytes are told apart, a file is read again on `fs.changed`, and a preview that was read stays when the runner goes. "Take into workspace" on a project's canvas moves the files of blocks made there (image and file blocks, note attachments and references) into the same folder of the workspace with `fs/transfer`, skips those of linked blocks, points the blocks at where the files went and links the project's blocks back from the workspace; the dialog says what moves and what is skipped. Copying or moving into the workspace (the file menu, "Take files into the workspace…") also puts the files on the workspace canvas ("Add to the workspace canvas", on unless turned off). A sidebar row is dragged onto the canvas with pointer events (a chip follows the pointer, the canvas lights up, a long press starts it on touch, Escape cancels; the drop goes through `host.dropFile`). The canvas no longer throws its document away when the runner goes or comes back: edits it made stay and are offered to the server again (`DocProvider.resync`), a copy that is read again takes over unsent edits when the two share their history; Save says why it cannot while the runner is away and the footer counts "N changes waiting for the runner"; `doc.offline` shows "Applied N changes made while the runner was away" with Undo (the history revert to `restoreSha`). Journeys: `e2e/files.test.ts`, `e2e/offline-edits.test.ts`

## Phase 28 — Agents that say what they cannot do, and a workspace that goes on after Done

- [x] 108. Chat and project round. An agent reply can end with a ```` ```json chat-actions ```` block (`meta.actions`, `ChatMessage.actions`): a `feedback` action is a "Suggest this to the Yard team" form under the reply, title and details pre-filled and editable, sent to `POST /v1/feedback` with the message's id, then "Sent — thank you" (the message's `feedbackSent`, so after a reload too); a `connect` action leads to where it is set up (agents right in the chat, Account → GitHub, Org settings → Storage, Runners) and says "Connected ✓" once it is (an agent signed in, the GitHub connection usable, storage usable, the runner online); an `integration` Yard has no page for is "Not available yet" with "Suggest it". A message refused with `agent_not_connected` shows "Connect an agent to chat" in the feed: Claude Code, Codex, Cursor (the sign-in of Account → Agents in a dialog) and "Use an API key"; the message stays in the composer, the chat switches to the agent just connected and asks before sending it (`ChatActionCard`, `apps/web/src/lib/chat/chat-actions.svelte.ts`). A finished project still starts the next one: "Start a new project…" under its done bar (the Create spec dialog with the blocks it linked from the workspace), "Create spec →" on its canvas, and "+ New" beside Projects in the sidebar. The Close project confirm is two sentences (archived, reopenable from Closed; its files, canvas and chat are not in the workspace until then) and one line only when the agent is working, work is not on GitHub yet, or branches are there. Journeys: `e2e/chat.test.ts`, `e2e/spec-flow.test.ts`

## Phase 29 — The server side of that round: held edits, `~/workspace`, the `yard` CLI

- [x] 109. API and runner round. Canvas writes that reach the API while the runner is away, or that `doc.apply` refuses, are kept in `doc_pending` instead of dropped; when the runner is back the API saves a history commit ("Before changes made while the runner was away"), brings the replica up to date, applies what was held and sends `doc.offline { docId, applied, restoreSha }`. On load the runner no longer counts a note's cached title as a change to its metadata file, so a held move is not undone by a rewrite. Pinned blocks are in every chat's and every new project's context (`chat/context.ts`, `containers.ts`); a link to a block a project no longer has is pruned when its canvas changes. Two-step sign-in: `auth/totp.ts` (RFC 6238, tested against its vectors, hashed recovery codes), `v1/two-factor.ts` (authenticator, passkeys through `@simplewebauthn/server`, a challenge after the password). `POST /v1/feedback` records a suggestion, marks the message and forwards it to `FEEDBACK_WEBHOOK_URL`; `GET /v1/admin/feedback` lists them. `POST /v1/workspaces/{ws}/unarchive` moves the runner's newest local archive copy back, or restores from the bucket; `GET /v1/orgs/{org}/usage` adds up every workspace and container. A GitHub token the API can no longer decrypt is `usable: false` and a 412 `github_reconnect`. A box's `$HOME` is `~/.yard/userhome` on the host (dotfiles, caches; not synced, not listed) and the workspace is mounted at `~/workspace`, where shells and agents start (`BOX_LAYOUT` 4, so boxes are recreated). The runner executable is now the `yard` CLI: `yard runner up|setup|enroll|start|service|doctor|status`, `yard update`, `yard version`; `yard login` and `yard workspace` say they are not there yet; the archives are `yard-<os>-<arch>` with a `yard-runner` link, and the old top-level commands still work. Tests: `apps/api/src/v1/two-factor.test.ts`, `orgs.test.ts`, `apps/runner/src/workspace.test.ts` ("edits made while the runner is away", "recovering an archived workspace"), `agents.test.ts`, `box/docker.test.ts`

## Phase 30 — Agent sign-ins that hold up: dropped links, refreshed tokens, races

- [x] 110. Agent sign-in round. A sign-in survives a dropped link: the runner keeps the CLI waiting for 5 minutes after its stream went away (`LoginManager.attach` / `detach`, keyed by `loginId`), the API waits up to 4 minutes for the runner to come back and reattaches with `agent.login { resume: true }`; the runner repeats the URL and what it said meanwhile, a code pasted while it was away (or just before the drop) is typed in afterwards (the same code twice is ignored), and a runner that restarted says "Start again". Refreshed tokens are never lost: a turn looks at its credential directory every 2 s and hands a changed bundle to the API with the acknowledged `agent.credentials { accountId, turnId, from, bundle }` while it runs and before `done`; with the link down it waits in memory (`CredentialReturns`) until the link is back. The API stores it only while it still holds the bundle the turn started from (`from` = its SHA-256), one write at a time per account, and a turn starting within 8 s of another turn of the same account waits for that one's refresh and starts from it (`Agents.beginTurn`). An account is marked expired only when the provider refused the bundle that is still stored: not for a link drop, an empty balance (no longer an auth error for Claude), a race with another turn's refresh, or a bundle sealed under another master key (refused with its own message, not marked). The account in use gives way to a signed-in one of the same agent when it is signed out, and a fresh sign-in becomes the one in use unless another signed-in account is, so "Send it now" after connecting uses the account just connected; the chat card signs a signed-out account in again instead of adding one, and says why when the send is still refused (`ChatActionCard` error in every state). Tests: `apps/runner/src/agent/agent.test.ts` (an attempt outlives a dropped link; a result waits for the next stream; refreshed tokens go back mid-turn, and wait while the link is down), `apps/runner/src/agents.test.ts` ("agent sign-ins that hold up"); journey: `e2e/chat.test.ts` (a refused "Send it now" shows its reason)

## Phase 31 — Runners you can look after: service control, one per machine, token rotation

- [x] 111. Runner CLI round. `yard runner service status [--json]` puts together launchd's or systemd's view (`launchctl print`, `systemctl show`: loaded, running, pid, since, restarts, last exit code), what the running runner writes about itself in `<dataDir>/runner.status.json` (service or terminal, link connected, as which runner) and the last log lines; `service start | stop | restart` wait until it happened (launchd `stop` is `bootout`), `service logs [-f] [-n]` tails the log file or the journal; all through `HostExec` and a `ServiceTarget` (user LaunchAgent, root LaunchDaemon, user and system units), parsers tested against fixtures (`apps/runner/src/service.test.ts`, `__fixtures__/service/`). One runner per machine: `yard runner start` / `up` where one runs say so (pid, service or terminal, how to see its status and logs, how to stop it) and exit 0; `up --service` while the service runs moves it to the new settings (stops it when the token or API changed, enrols, reinstalls, starts it again on the old settings if that fails); started by launchd/systemd (`YARD_SERVICE`) while a terminal runner holds the lock, the service waits (`runner_waiting`) instead of exiting; a refused token or no enrolment exits 78, which the unit does not restart (`RestartPreventExitStatus`), or 0 under launchd (`KeepAlive` is `SuccessfulExit = false`). Runners → Settings → Rotate token (`POST /v1/orgs/{org}/runners/{id}/rotate-token`, `POST /v1/admin/runners/{id}/rotate-token`): an online runner gets the new token over the link (`runner.rotateToken`), saves it (and the sha256 of the one it replaced, so an old `RUNNER_TOKEN` resolves to the new token) and stays connected, then the old hash is replaced; offline or older runners are revoked anyway and the dialog shows the commands to reconnect. The Register runner dialog turns what is typed into a name the API accepts (`runnerName`, `RUNNER_NAME_PATTERN` shared with `CreateRunnerBody`) and says which. Tests: `apps/api/src/v1/runners.test.ts`, `apps/runner/src/link.test.ts` (rotation end to end), `instance-lock.test.ts` (the CLI refusing and the service waiting); journey: `e2e/org.test.ts`

## Phase 32 — Pages live in link blocks, documents dark like the rest, hidden files out of the way

- [x] 112. Canvas round. A link block can show its page ("Show page" / "Show card" in its action bar, stored on the block as `view: "web"`, default the card): the page live in an `<iframe>` the size of the block (opens at 420×300, brought into view, resizable), under a slim bar with the site, the address and Open ↗. The frame is sandboxed (`allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox`, never top navigation), sends no referrer and loads lazily; only http(s) addresses are framed and never the web app's or the API's own origin (`apps/web/src/lib/canvas/frame.ts`, tested), and a plain http page is not framed in an app served over https. Whether a site refuses frames is read with its preview inside the box: the fetch now reports `X-Frame-Options` and `Content-Security-Policy` and the runner decides (`frameableBy` in `apps/runner/src/preview.ts`: `frame-ancestors` wins, every policy counts, named hosts are a refusal), the result rides on `link.preview` / `LinkPreview` as `frameable` and is stored on the block; a refusing site shows "This site does not allow being shown inside other pages." with Open instead. A cover lies over the page until the block is selected on its own in Select mode and nothing is being dragged, resized, panned or lassoed, so the canvas keeps the pointer (`CanvasState.webInteractive`; `pressing` is set by the gestures for the whole press, so a press that selects the block still drags it); double-click and Expand show it larger beside the canvas under its address with Reload and Open. The web host's CSP gains `frame-src 'self' blob: https:` (`deploy/Caddyfile.web`; the page's own CSP meta lists `frame-src` too) and nothing else changed. Documents are dark: the paper tokens (`--paper`, `--ink*`, `--paper-line*`, status colours) take dark values, with `--paper-panel` (code blocks, plan card, action bar, diff lines), `--paper-accent` (links and the primary colour on paper) and `--paper-scroll` new; the design's light paper is the `.paper-light` scope (the QR code keeps it), Monaco's paper theme takes its dark base on a dark sheet, highlighting, to-do ticks, badges and selection follow (`docs/design/tokens.md`). Files trees (the sidebar's Files section and the Files view) leave dotfiles and dot-folders out until "Show hidden files" in their "…" menu, remembered on this browser (`apps/web/src/lib/files/view-options.svelte.ts`); only a view filter: a link to a hidden file still opens it. Tests: `apps/runner/src/preview.test.ts`, `apps/runner/src/runner.test.ts` (a page that refuses frames), `apps/web/src/lib/canvas/frame.test.ts`; journeys: `e2e/webview.test.ts` (fixture pages in `apps/web/scripts/preview-fixture.ts`, one with `X-Frame-Options: DENY`), `e2e/files.test.ts` (hidden files)

## Phase 33 — Browser tests that run anywhere, and only the ones a change can break

- [x] 113. E2E round. `bun run e2e:changed` runs only the journeys the changes since the merge-base with `origin/main` (or `main`; `--base <ref>`, `--base HEAD` for uncommitted work only) can break, uncommitted and new files included, and prints each file it runs with the changes that pulled it in; `--dry-run` prints only, `--list` shows the areas of every e2e file and any tracked file the map does not know, and it rebuilds the web app first when the build is older than its sources (`--no-build`). The map is `e2e/coverage.ts`: ordered path globs, first match wins, to e2e files, `all` (harness, test stack, API and runner core, contract and protocol, dependencies, tokens and primitives) or `none` (docs, unit tests, tooling); a changed e2e file runs itself, a file an e2e file imports runs that file, and an unmapped source file runs everything and is named (`scripts/e2e-changed.ts`, `scripts/lib/e2e-select.ts`, unit-tested in `scripts/lib/e2e-select.test.ts`, which `bun run test` now runs). CI runs `e2e:changed` against the base branch on a pull request and every file on `main` (full history checked out, job timeout 60 minutes: the full suite alone takes about 10 minutes on an 8-core machine). The harness uses Playwright's own Chromium unless `CHROMIUM_PATH` is set and says how to install it when there is none, so the screenshot journey runs in CI too; pages run in `en-US` and UTC and the stack in UTC on every machine; the stack's data directory is its real path (macOS's `/var` → `/private/var`). A failure leaves, in `test-results/e2e-failures/`, each page's picture and its console, uncaught errors, failed requests and failed API answers (`*.console.txt`) and the latest API and runner log lines (`*.stack.log`); a stack that does not come up leaves `<file>-startup.log`, and a canvas that does not open leaves its page. Setup for macOS and Linux: `docs/development.md` → Browser tests. The note journey waits for the editor (not only the page) to have the caret before a keyboard shortcut moves a line

## Phase 34 — One chat per person, and work that goes on with nobody watching

- [x] 114. Chat round. Chats belong to a person (`chat.user_id`, `forked_from_id`, `forked_seq`, migration 0010; the one-chat-per-place constraint is gone): `GET /v1/workspaces/{ws}/chat?container=` is the caller's own chat in the workspace or a project (made when they have none), `GET /v1/workspaces/{ws}/chats?container=` lists everyone's that have messages (and the caller's own), and sending into someone else's chat is refused with `not_your_chat`. `POST /v1/chats/{id}/fork` starts a chat of the caller's own in the same place that quotes the other one's messages to its agent as text (a system line says where it came from; no session is shared) and sends the message there. The spec is drafted in the creator's chat, "Start working" runs in the presser's chat, Stop stops the spec or implementation run in whoever's chat it is, a side conversation ending does not reset a project another chat is working in, and an answer in a chat started from one where the agent asked mid-work continues that work. Chats from before owners were given to the project's creator, or the workspace's creator for the workspace chat (at boot, `ChatEngine.recover`). The sidebar shows tabs (`ChatTabs`): "You" first, then everyone else's by name, kept live (`chat.created`, `chat.status`); the workspace opens on your own chat, a project on yours when it has messages and otherwise on the one active last. Writing (or answering the agent's questions) in someone else's chat shows `ChatForkConfirm` at the composer, Cancel / "Start my chat", then opens the new chat with the message sent; viewers read every chat and write in none. Background: queued messages wait for an offline runner instead of failing and run when it connects (also after an API restart, `ChatEngine.resume` from `links.onStatus`), a project whose setup a restart cut off is set up again by itself when its runner is back, archiving a workspace stops its agents first, and pull requests merged on GitHub are noticed by the `pull_request` webhook and a 10-minute sweep instead of only when someone opens the project. Tests: `apps/runner/src/agents.test.ts` ("one chat per person", "work goes on with nobody watching": a turn finishing after its socket closed, a queued message and an interrupted project setup carrying on after an API restart), `apps/api/src/v1/authz.test.ts`; journeys: `e2e/chat-people.test.ts` (the page closed mid-turn and reopened, two people with tabs, live streaming in another's chat, the fork confirmation, a viewer, Start working in someone else's project), `e2e/chat.test.ts`, `e2e/spec-flow.test.ts`

## Phase 35 — Two writers, one file: merged when it can be, a conflict to review when it cannot

- [x] 115. Conflicts round. Writes that could collide now start from a known base and merge instead of overwriting: a line-based three-way merge (`packages/shared/src/merge/`, `merge3`: edits of different lines merge, identical edits count once, an insertion where the other side changed something conflicts) decides with `decide()` in `apps/runner/src/conflicts/reconcile.ts`. Bases are kept per project in `<slug>/.yard/bases/` (outside history): a linked note's markdown and a linked image's or file's bytes when the project is created or a block is linked, and the content of a file copied in from the workspace (`origins.json`). "Take into workspace" / sync back merges a project's note or file with what the workspace did meanwhile, and the base moves to what was taken; a file copied back into the folder it came from goes back to its own name, merged, instead of a numbered copy; `PUT /fs/file` takes `base` (the Files editor sends what it loaded) and merges with an agent's or another person's change; the canvas merges an agent's edit of a note file with typing that was not written out yet (`DocStore.mergeFromDisk`, before it overwrote the agent's edit). What cannot be merged becomes a conflict: the file keeps its current version, both other versions are kept in `~/.yard/conflicts/<id>/` (`ConflictStore`), the runner emits `conflict.opened`, the API stores a `file_conflict` row (migration 0010), tells the workspace (`conflict.opened` / `conflict.resolved` events) and notifies the people named on either side. Review at `/:org/w/:workspace/conflicts` (footer chip "N conflicts", a red `CONFLICT` badge on the canvas block, `C` in the Files trees): text clash by clash with each side's removed and added lines against the base, Keep current / incoming / both / Edit result per clash or for the whole file, the merged parts shown; pictures Before and both versions side by side; other files to download; Keep both puts the incoming version under a second name. Settling writes the result, commits "Resolved conflict in …" as the person and closes the row. "Ask the agent" sends the conflict to the person's workspace chat, the agent writes `proposal`, and the review offers it. Routes: `GET /v1/workspaces/{ws}/conflicts`, `GET …/conflicts/{id}`, `GET …/conflicts/{id}/file?side=`, `POST …/conflicts/{id}/resolve`, `POST …/conflicts/{id}/ask-agent`. Components on /design-system: `ConflictList`, `ConflictHunk`, `ConflictContext`, `ConflictFilePick`. Tests: `packages/shared/src/merge/merge.test.ts`, `apps/runner/src/conflicts.test.ts` (two projects take one note back, a picture changed on both sides, a save over an agent's edit, an agent writing a note being typed in, a file copied back), `apps/runner/src/conflict-review.test.ts` (through the API: rows, events, notifications, who may settle); journey: `e2e/conflicts.test.ts` (a note settled per hunk from its canvas badge, a picture settled by looking at both)

## Phase 36 — Planned: handling blocks on the canvas

Planned from the product owner's list of 2026-10-03; see "Next: the workspace, reworked" in [roadmap.md](roadmap.md).

- [~] 116. Block action bar with icons and a menu. The quick actions are icons with a tooltip and an accessible name (`BlockAction.icon`): Expand, Open in Files (or Explore files on a repository), Ask AI (the spark) and Delete (the bin); everything else (Pin / Unpin, Link to project, Take into workspace, Unlink, Show page / card, Refresh preview, Rename, Ungroup, and the preview switch) is in a "…" menu (`BlockAction.overflow`, `CanvasState.blockMenu`, a `Menu` beside the canvas). A file or image block's preview can be turned off (`preview: false` on the block, "Hide preview" / "Show preview", one undo step): it then shows only its name, path, size and type and the file is not read. The browser journeys use `blockAction` / `blockActionNames` (`e2e/harness.ts`) for actions that moved into the menu
- [~] 117. Copy and paste blocks. Ctrl/Cmd+C and X put the selected blocks on the clipboard as `application/x-yard-blocks` (a group with what is in it, a note with its text) and as plain text (addresses, note text, titles); Ctrl/Cmd+V pastes them 24 px from the originals as one undo step, selected (`CanvasState.copyPayload` / `pasteBlocks`, `gestures.ts`). On the same canvas every kind comes along (a file block points at the same file); from another workspace's canvas only notes, links and groups do, and the rest are named in a toast. Plain text, addresses and image data paste as before. Not yet: copying the files themselves into another workspace
- [ ] 118. Where a dropped file lives. A file block shows its path (under the name, and in the action bar's tooltip). A file dragged from a repository's clone or a project's worktree becomes an extracted-file block linked to that repository, branch and path (as "Extract these lines" makes, with the whole file), not a plain workspace file. Part done: file and image blocks carry their path (the caption's tooltip, and a line under the name when the preview is off); the drag from a clone is still to do
- [~] 119. A smaller toolbar: "Add ▾" opens a menu (Note, Link, Repository, Group; `data-tool='add'`, the repository picker hangs from it) and Upload sits beside it, then Organize, Undo and Redo; the keyboard shortcuts stay. The journeys use `addOnCanvas` (`e2e/harness.ts`)
- [~] 120. Select and Hand in the top controls have their own icons (`pointer`, `hand` in `packages/shared/ui/icons.ts`) before their labels; V and H stay, and are in the tooltips

## Phase 37 — Planned: other ways to look at a workspace

- [ ] 121. A list view beside the canvas. An appearance setting (Account, per person, and per workspace to override) picks the main view: Canvas or Lists. Both exist at the same time and show the same document: the list view groups blocks by kind and by group (repositories, files and assets, notes, links, projects), each section filterable and collapsible; selecting items there is the same selection as on the canvas, and the chat, Create spec and Link to project work on it. Lists is the default under 900 px; the canvas stays one tap away
- [ ] 122. Groups as canvases of their own. A group on the workspace canvas shows its blocks as a small canvas (fit to its content) that can be panned and zoomed inside the frame; blocks can be dragged into and out of it from the main canvas. Opening it shows the group's canvas full size with a big centred header naming it ("Group · UI rules") and a way back; adding blocks happens there, not in the small view. The same for org contexts (step 130)
- [ ] 123. A hub at the centre of the canvas. A fixed card at 0,0 that cannot be selected, moved or deleted: the workspace's name, its projects and their stages, hosted apps, the runner's health and quick actions (Create spec, Add, Invite) and short guides for a new workspace. Lists open as menus, popovers or dialogs, never as blocks on the canvas. Organize leaves room around it
- [ ] 124. Leaving a full-screen view. The Files, Git and file views, and the expanded block, get a back button in their own header ("← Canvas") that returns to the canvas of the workspace or project they belong to. The header's "← Workspace" in a project goes, or becomes explicit ("Leave project"), so going back to a canvas never closes a project by surprise
- [ ] 125. The project view without the split. The project's canvas fills the page with a card in its top right: title, stage, criteria met, the agent's latest step and status, branches and pull requests, and "Open spec" (the spec as a panel or full page). The card updates live and collapses to a chip on a phone
- [ ] 126. One health indicator and an action history in the footer. "API … ms · runner … ms" becomes one dot with a word (Healthy / Slow / Runner offline) that opens a popover: round trips to the API and the runner, the runner's name, version and last seen, the socket's state and reconnects, storage sync. Next to it, "History" opens the canvas's undo and redo steps as a list (who, what, when; your steps and others' marked), where a step can be undone, or the canvas taken back to it, as one new step. The history is kept per canvas for the session, and from the workspace history commits beyond that

## Phase 38 — Planned: agents that share a workspace

- [ ] 127. Another account when one cannot go on. Already in step 110: an expired account in use falls back to another signed-in account of the same agent, and "Sign in again" signs the same account in again. Still to do: when the chat's own account is signed out or out of usage, the chat says so and offers (like writing into someone else's chat) "Continue with Claude 2": a new turn under the other account that re-reads the chat as text and loses the agent's own context; for usage limits also "Wait": the message is queued and sent when the limit resets (the reset time from the provider's error when it says one). Verify on the deployed API that an expired "Claude" with a signed-in "Claude 2" sends through "Claude 2"
- [ ] 128. Merge projects into a new one. Select two or more projects (sidebar or canvas) and "Merge into a new project…": a new project whose worktrees start from merges of their branches per repository (git merge in the box; clean merges done, conflicts left for the agent and the conflict review of step 115), whose canvas and files are the union of theirs (same-named files merged or both kept), with a chat seeded from their specs and chats as text, so its agent can finish the merge and write one spec
- [ ] 129. Agents that take turns instead of overwriting. Writes from agents in the same workspace go through a per-file queue on the runner: an agent's edit is a change against the version it read; changes that do not overlap are applied in order, an overlapping one is merged (step 115) or, when it cannot be, the agent is told and waits on that file (its turn pauses with "waiting for a conflict in X") until the conflict is settled, then re-reads and continues. Locks are per file and short; the canvas stays a CRDT. Sized for 2–3 agents on one file at a time, with a fair order and a timeout so none waits forever

## Phase 39 — Planned: contexts the whole organization shares

- [ ] 130. Org contexts. An org-wide context ("Branding") is a canvas of blocks and files stored with the organization (in the org's bucket, a copy on each runner that uses it). It can be added to any workspace's canvas, where it shows as a nested canvas (step 122). Dragging a block or file into it in one workspace adds it for every workspace that has it, also on other runners; removing works the same. Updates may lag by seconds (the API relays changes, each runner applies them to its copy), edits to the same file are merged as in step 115, and a workspace whose runner is offline catches up when it is back. Org settings list the contexts, who may edit them and where they are used

## Phase 40 — Planned: the app's own documentation

- [~] 131. Docs at `/docs` in the web app, rendered at build time from Markdown in `docs/public/` (format in `docs/public/README.md`): `apps/web/src/lib/docs/docs.ts` reads every page (`import.meta.glob` as raw text) with front matter `title`, `slug` (the path), `description`, `section`, `order`, `updated` and `covers`, renders with markdown-it without raw HTML (front matter and `{#id}` anchors shared with the legal pages in `apps/web/src/lib/marketing/markdown.ts`), gives headings ids for the "On this page" list, turns `./page.md` links into addresses, and fails the build on a malformed page, a link to a missing page or an unknown demo. The `(docs)` route group is prerendered (`/docs`, `/docs/<slug>`) with a sidebar by section (a disclosure on phones), prev/next and a `TechArticle` description; the nav's and the footer's Docs link go there, the web image copies `docs/public`, the sitemap lists every page and `docs` is a reserved org slug. Pages: what Yard is, getting started, installing the CLI and a runner, a page per feature (17), hotkeys and the CLI reference, tutorials, example uses and prompts, tips. `/docs/api` is generated from the OpenAPI document, which `bun run codegen` now also writes as `packages/shared/src/generated/openapi.json` (checked by `check:codegen`): every route by tag with parameters, body, answer and errors, and the schemas they use. Tutorials place live demos with a ```` ```demo <id> ```` fence (`apps/web/src/lib/docs/demos/`: `canvas-select`, `spec-flow`, `context-chips`), built from the shared UI components on sample data. `bun run check:docs` checks every page's `updated` and `covers` (each entry must match a file) and warns when a covered file changed in git after `updated`; AGENTS.md asks agents to update the pages their change touches. Capture targets `docs`, `docs-page`, `docs-api`, `docs-tutorial`; a change under `docs/public` or the docs routes runs the smoke journey

## Phase 41 — Planned: storage buckets

- [~] 132. Storage buckets. A registry, `storage_bucket` (migration `0012_roadmap_round`): the host's buckets (`/admin/storage`, `GET/POST/PATCH/DELETE /v1/admin/storage/buckets[/{id}]`, `…/{id}/test`) and each organization's (Settings → Storage & git, `/v1/orgs/{org}/storage/buckets…`), each with a display name, a default and "takes new workspaces", the secret sealed as `bucket:<id>`. `workspace.storage_bucket_id` is set when it is created (a choice in New workspace when there are several; the org's default, then the host's) and never changes on its own; `Storage.resolve({ orgId, workspaceId })` signs, lists and deletes in the workspace's own bucket everywhere (the runner's `storage.sign`, uploads, offline reads, snapshots, retention). At boot `importLegacy` makes the `S3_*` bucket the host's default and each `org_storage` bucket its org's default (secrets re-sealed in code), and pins every workspace to the bucket that holds its files; the old Settings form keeps working and updates its registry entry. Moving a workspace (`POST /v1/workspaces/{ws}/storage/migrate`, org admins; `StorageMigrations`, `storage_migration`): copy through signed URLs in the API, then refuse the workspace's upload URLs (409 `storage_migrating`) and wait until every URL handed out has expired (2 minutes at most while it moves), copy again, switch the pin in one transaction and `sync.now`; a failure leaves the pin, a restart resumes, the old copy is kept. Workspace settings → General → Storage shows the bucket and the move's progress. Tests: `apps/runner/src/storage-migration.test.ts` (two in-memory buckets: pinned through a new default, a new workspace on the new default, a bucket in use cannot go, a move keeps what was written during it, a failed move), `authz.test.ts`

## Phase 42 — Planned: email, keys and the fleet

Planned from the product owner's list of 2026-10-03; see "Next: delivery, keys, admin and the fleet" in [roadmap.md](roadmap.md).

- [~] 133. Email through Postmark. `EMAIL_TRANSPORT=postmark` behind the one `Mailer` (`apps/api/src/lib/email.ts`): `POST https://api.postmarkapp.com/email` with `X-Postmark-Server-Token`, `From`/`To`/`Subject`/`TextBody`, `MessageStream` (`POSTMARK_MESSAGE_STREAM`, default `outbound`), `Tag` = the message kind, `TrackOpens: false`, `TrackLinks: "None"`; a refusal is recorded on the outbox entry with Postmark's `ErrorCode` and logged as `email_failed`, a 5xx or a timeout is retried once, and boot fails without `POSTMARK_SERVER_TOKEN` or `EMAIL_FROM`. `docs/deploy.md`, `docker-compose.yml` and `.env.example` list the settings. Tests: `apps/api/src/lib/email.test.ts` (request shape, a 406 refusal, a 502 retried)
- [~] 134. API keys. Personal (`yard_pk_…`) and organization (`yard_ok_…`) keys: 32 random bytes plus a CRC32 checksum, only the sha256 stored, shown once (`api_key`, migration `0012_roadmap_round`). `Authorization: Bearer` is read by `sessionLoader` when there is no session cookie, and `keyRefusal` (`apps/api/src/lib/api-keys.ts`) decides before any route runs: scopes (`read` for GET, `write` otherwise, `runners` for runner routes, `admin` for `/v1/admin` and only on an instance admin's personal key) and a deny-list no key passes (keys, session and password, passkeys and two-step, agent sign-ins, connecting GitHub, approving a CLI sign-in, the admin claim). A key acts as its owner with the role they have now; an org key reaches only its organization (404 elsewhere, `roleThroughKey` in `lib/scope.ts` and `workspaceAccess`), none of the person's own settings, and at most its own role. Rotation keeps the old secret for a grace period; revoked, expired and mistyped keys answer 401; 600 requests a minute per key; last use recorded once a minute. Bearer requests without a cookie skip the origin guard. Routes: `GET/POST /v1/me/api-keys`, `DELETE /v1/me/api-keys/{id}`, `POST …/{id}/rotate`, the same under `/v1/orgs/{org}/api-keys` for org admins. CLI device sign-in (`cli_login`): `POST /v1/cli/login/start` and `/poll` (no session), `GET /v1/cli/login/{code}`, `POST …/approve` and `/deny` (session), `POST /v1/cli/logout` (revokes the calling key); the minted key waits sealed and is handed over once. Web: Account → API keys, Settings → API keys (admins), `/cli/login?code=…`; `ApiKeySecret` on /design-system. Decision 17 (where the CLI keeps its key), docs/security.md → API keys. Tests: `apps/api/src/v1/api-keys.test.ts` (scopes, deny-list, another org, a demoted creator, revoke, expiry, checksum, rotation grace, the device sign-in once, logout), `authz.test.ts`
- [~] 135. Runner device pinning. Link protocol 2 (`LINK_PROTOCOL_VERSION`, 1 still accepted): the hello carries `device` (an Ed25519 device key made once in `<dataDir>/device.key`, and `sha256(key:machine id)` from `/etc/machine-id`, `ioreg` or `reg query`; `apps/runner/src/device.ts`), the API answers `challenge`, the runner answers `proof`, and only a verified device gets `welcome`. `RunnerDevices` (`apps/api/src/lib/runner-devices.ts`): the first proven device pins the runner (`runner.device_*`, migration `0012_roadmap_round`); another key, or the same key on another machine, is recorded as a `runner_device_change`, the org's admins (instance admins for official runners) are notified, and the connection is held with `pending`: kept alive, not in the link registry, so no RPCs and no placement. Approve pins the new machine and the held connection goes live without reconnecting; Reject closes it with 4013 (the runner stops, `link_fatal`) and refuses that machine from then on; Reset device pins the next connection on trust. A connection without a device proof reaches only a runner that was never pinned. Routes `POST /v1/orgs/{org}/runners/{id}/device/{approve,reject,reset}` and the same under `/v1/admin/runners/{id}`; the `Runner` DTO carries `device`. Runners page: `RunnerDeviceChange` under the row, the machine and Reset device in Settings. Compose files mount the host's `/etc/machine-id`. Runner 0.7.0. Tests: `apps/runner/src/link.test.ts` ("runner device pinning": first pin, a copied data directory held then approved live, a rejected machine refused again, reset, unproven connections, a forged proof), `apps/runner/src/device.test.ts`, `authz.test.ts`
- [~] 136. Direct runner domains: terminals and file downloads. `yard runner direct set --listen <host:port> [--cert --key]` (or `RUNNER_DIRECT_LISTEN`, `RUNNER_DIRECT_CERT`, `RUNNER_DIRECT_KEY`) starts `apps/runner/src/direct/server.ts`: `/.well-known/yard-runner` (signs the API's nonce with the device key), `/terminals/:id` (WebSocket, ticket in the subprotocol `yard-ticket.…`) and `/files?path=` (ticket in `Authorization: Yard-Ticket`), reusing `pty.open` and `fs.read`; only the web app's origins (sent in `welcome.webOrigins`), 120 requests a minute per address. An org admin sets the https address in the runner's Settings (`PUT/DELETE /v1/orgs/{org}/runners/{id}/direct`, `POST …/direct/verify`; only for pinned runners; checked against the pinned device key at once and hourly; `runner.direct_*`, migration `0012_roadmap_round`). `POST /v1/workspaces/{ws}/direct` gives a browser a one-minute Ed25519 ticket (`DirectTickets`, `apps/api/src/lib/direct-tickets.ts`; the API's key sealed in `secret`, its public half in `welcome.directKeys`); the runner checks the signature and asks the API once with `direct.authorize`, which marks the ticket used (`direct_ticket`) and re-checks the person's access. The web terminal asks for a ticket first and falls back to the relay when there is none or the runner's address does not answer (five minutes on the relay for that workspace); the terminal shows "direct". `deploy/Caddyfile.web` allows `wss:`. `mimeFor` / `safeFileName` moved to `@yard/shared`. Runner 0.7.0. Still through the API: uploads, screenshots, the live view. Tests: `apps/runner/src/direct.test.ts` (address checked against the device key, another runner's address refused, a terminal direct and its ticket used once, another origin, another terminal, a forged ticket, a file read, a member removed after the ticket was issued), `authz.test.ts`

## Phase 43 — Planned: the admin panel

- [~] 137. Admin panel. The first admin claims `/admin` with a code the API prints to its console (`admin claim code for …`; `admin_claim`, hashed, 10 minutes, 5 tries, bound to the person; `AdminClaims` in `apps/api/src/lib/admin.ts`); the flag is set only while no admin exists, so two people racing cannot both win. `IGNORE_INITIAL_ADMIN=1` skips the code when `PUBLIC_WEB_URL` is local (`force` anywhere) with a boot warning. Routes `GET /v1/admin/claim`, `POST /v1/admin/claim/request`, `POST /v1/admin/claim`, then (instance admins) `GET /v1/admin/overview`, `/orgs`, `/users`, `PATCH /users/{id}` (admin flag, disable; the last admin stays), `DELETE /users/{id}/sessions`, `GET /runners`, `/usage/ai?groupBy=&days=`, `PATCH /feedback/{id}`, `GET /email`, `POST /email/test`, `GET /audit`, `GET /system`. New tables (migration `0012_roadmap_round`): `audit_event` (every admin change, payload redacted), `email_event` (each message's recipient, kind and outcome, never its text; written by `Mailer.record`), `agent_usage` (one row per agent turn from the adapters' `usage` events, which the chat engine used to drop), `feedback.status` and `feedback.context`, `user.disabled_at` (sign-in refused, sessions and keys stop working). Web: `/admin` with Overview, Organizations, People, Runners (official registration, device approvals), AI usage, Feedback, Email, Audit log, System; logic in `apps/web/src/lib/admin/admin.svelte.ts`. Tests: `apps/api/src/v1/admin.test.ts` (the code from the console, another person's code, five wrong codes, a race, IGNORE_INITIAL_ADMIN only on localhost, the last admin, a disabled person, usage sums, the email log without text, the audit log), `authz.test.ts`

## Phase 44 — Planned: feedback from anywhere

- [~] 138. A Feedback button: an icon in the workspace header and the organization's phone header, a "Feedback" row above the account in the organization's sidebar (`apps/web/src/lib/feedback/FeedbackButton.svelte`), all opening one `FeedbackDialog` (`packages/shared/ui/app`, on /design-system: Idea / Problem / Other, title, details, "Sent from <page>"); the draft lives in `apps/web/src/lib/feedback/feedback.svelte.ts` and survives closing the dialog. `POST /v1/feedback` takes `context` (`FeedbackContext`: page path, org, workspace and project ids, app version from `VITE_APP_VERSION`, viewport); the path loses its query string and the ids are kept only when the sender belongs to them, stored in `feedback.context`. Admins see it on `/admin/feedback` with its status. Tests: `apps/api/src/v1/admin.test.ts` (the ids another person sent are dropped, the status changes)

## Phase 45 — Planned: the `yard` CLI beyond runners

- [~] 139. The `yard` CLI beyond runners (`apps/runner/src/cli/`; `cli.ts` stays the entry point and dispatches to it): `yard login [--api] [--scopes] [--no-browser]` (the device code from step 134: prints the code and the link, opens the browser, polls, receives the key once), `--with-key` (stdin or `YARD_API_KEY`), `logout` (revokes the calling key with `POST /v1/cli/logout`, forgets it), `whoami [--json]`; `yard org list | use <slug>`; `yard workspace list | status | shell [--project] | pull [path] [--to] | push <local> [path]` (`--json` on list and status). Credentials (decision 17): macOS Keychain (`security`) or libsecret (`secret-tool`, with a desktop session), else `credentials.json` 0600 under `~/.config/yard` (`YARD_CONFIG_DIR`, `YARD_CREDENTIAL_STORE=file`); one profile per API, `--api` / `YARD_API_URL` to pick. The terminal socket (`/ws/terminals/:id`) now takes `Authorization: Bearer` with a `write` key (no origin check for a non-browser), so `shell` is the same shell people share in the app. Push sends text files through `PUT /fs/file` (merged); binary files are skipped with a note. Tests: `apps/runner/src/cli-login.test.ts` (the real CLI as a subprocess: sign-in confirmed through the API, the key file 0600, whoami, list, status, pull, push with a binary skipped, the terminal socket with a write, a read-only and a bogus key, a read-only key refused a push with the reason, logout revoking the key)

## Phase 46 — Planned: hosters, first slice

- [~] 140. Hosters, first slice (hoster.md, Order of work 1). `hoster` table (migration `0012_roadmap_round`; scope, org, token hash, domain, TLS mode, version, capabilities, device pin), routes `GET/POST /v1/orgs/{org}/hosters`, `DELETE …/{id}`, `POST …/{id}/rotate-token`, `POST …/{id}/reset-device`, `GET /v1/admin/hosters`. `/ws/hoster` (`apps/api/src/ws/hoster-link.ts`, `HosterLinkMessage` in `@yard/shared/protocol`): token at upgrade, hello with a device, challenge and proof, welcome, pings; the first proven machine is pinned, another is refused (4013) until Reset device. `yard hoster up --api --token --domain [--listen] [--tls off|manual --cert --key] | start | status | doctor` (`apps/runner/src/cli/hoster.ts`; settings in `<dataDir>/hoster/hoster.json`, 0600); the daemon (`apps/runner/src/hoster/daemon.ts`) keeps the link and serves its domain by `Host`: `yard.<domain>` (page and `/healthz`), the built-in `hello.<domain>`, 404 "no app here" for the rest. Web: Hosters in the org nav (register with the token shown once, rotate, Reset device, remove; `HosterRow` on /design-system) and `/admin/hosters`. Tests: `apps/runner/src/hoster.test.ts` (enrol, pin, online, the static app by Host, another machine refused until reset, a wrong token, rotation)

## Phase 47 — Planned: comments

- [~] 141. Comments. `comment_thread` and `comment` (migration `0012_roadmap_round`): a thread is anchored to a canvas block (`{ kind: "block", blockId }`) or a passage of the spec or a note (`{ kind: "text", doc, blockId?, from?, to?, quote }`, ids validated like the canvas's), kept in Postgres rather than the canvas document. Routes: `GET/POST /v1/workspaces/{ws}/comments` (by project slug), `POST /v1/comment-threads/{id}/comments`, `…/resolve`, `…/reopen`, `PATCH /v1/comments/{id}` (author), `DELETE /v1/comments/{id}` (author, or a workspace owner; an empty thread goes). Viewers read, editors write, strangers get 404; every change goes to the workspace channel as `comment.thread`; `@name` or `@email` notifies the person, and an answer notifies the others in the thread (only people who can still see the workspace); an answer reopens a resolved thread. Web: `CommentsState` (`apps/web/src/lib/comments/`) on every canvas; "Comment" in a block's "…" menu, a `CommentBadge` on blocks with open threads, the threads and an answer box in a popover beside the block; the spec pane lists the spec's threads under the document and "Comment on the selected text" starts one quoting the selection. `CommentThread` and `CommentBadge` are on /design-system. Not yet: comments on a note's passages from the note editor, and markers in the spec's margin that follow the text as it changes (the anchor already carries `from`/`to` for Yjs relative positions). Tests: `apps/api/src/v1/comments.test.ts` (who reads and writes, live events, mentions and answers notify, resolve and reopen, author-only edits, a moderator's delete, anchors validated), `authz.test.ts`

## Phase 48 — Planned: more than one API process

- [~] 142. Scale-out API, first part. `CLUSTER=off|memory|postgres` (default off: one process, unchanged), `INTERNAL_URL`, `CLUSTER_GROUP`. `Cluster` (`apps/api/src/lib/cluster/`): `api_instance` (heartbeats), `runner_connection` (which process holds which runner; migration `0012_roadmap_round`), a bus (`PgBus`: `LISTEN/NOTIFY` on a dedicated connection, large messages through `bus_payload`; `MemoryBus` for tests), `leader(job)` with `pg_try_advisory_lock`. `LinkRegistry.elsewhere`: a runner held by another process is online here and its calls are forwarded over `POST /internal/runner-call` (HMAC with a key derived from the master key); a stream there answers `409 runner_elsewhere`. `Broker.relay` sends every hub event to the other processes. Retention and direct-domain checks run under the lock. Not yet: forwarding streams (terminals, agent turns, sign-ins, doc rooms), presence across processes, one-time values and pending uploads in tables. Tests: `apps/runner/src/cluster.test.ts` (two processes on one database: online and a forwarded call, a workspace made on the other process provisioned on the runner, a hub event across, a stream refused, an unsigned internal call, the runner leaving)

## Phase 49 — Planned: legal pages from Markdown

- [~] 143. Legal pages from Markdown. The Terms of Service and the Privacy Policy are `docs/legal/terms.md` and `privacy.md` with front matter (`title`, `slug`, `description`, `effective`, `version`, `summary`; format in `docs/legal/README.md`); `apps/web/src/lib/marketing/legal-docs.ts` reads every file there at build time (`import.meta.glob` as raw text), fills `{{operator}}`, `{{site}}` and the contact addresses from `LEGAL` (an unknown one fails the build), keeps the old heading ids through `{#id}` anchors and renders with markdown-it without raw HTML; `LegalArticle` draws the same heading, effective date, "In short." box and text as before. `/terms` and `/privacy` keep their addresses and anchors, and every other file gets `/legal/<slug>` (prerendered). The web image copies `docs/legal`; a change to a legal text runs the smoke journey (`e2e/coverage.ts`). Verified: the prerendered article markup of both pages is identical to the hand-written pages' after normalising whitespace and Svelte's class hashes

## Phase 50 — Planned: hosters, the rest

The remaining items of [hoster.md](hoster.md) → Order of work, after step 140.

- [ ] 144. Hosters 2: source tarballs from the runner, the `service`, `static` and `dockerfile` app kinds, a preview per project, the Apps tab with logs, `team` visibility, and the Traefik proxy in front of app containers; `dns01` and `http01` TLS; `yard hoster service`; an approval queue for a hoster on a new machine (as runners have)
- [ ] 145. Hosters 3: sockets, dev servers with file sync, Expo, raw TCP/UDP ports
- [ ] 146. Hosters 4: sleeping and waking, org caps, disk care
- [ ] 147. Hosters 5: databases and volumes, `compose` apps
- [ ] 148. Hosters 6: app settings drafted by an agent for several repositories at once, with prompt templates
- [ ] 149. Hosters 7: branch environments

## Phase 51 — Signing in with GitHub

- [x] 150. Sign in with GitHub. The sign-in page offers Continue with GitHub when the instance has a GitHub App (`GET /v1/auth/providers`, `POST /v1/auth/github/url`); it goes through the same OAuth callback as Connect, whose single-use state now says whether it connects or signs in (`lib/github/oauth-state.ts`). A linked GitHub account signs its person in, still asking for the authenticator app or passkey (`/signin?challenge=…`). An unknown one lands on `/signup/github` (`GET`/`POST /v1/auth/github/signup`, a 15-minute ticket held in memory): name and email from GitHub, a password, then the email code, so the account keeps working after GitHub is disconnected; an email that already has an account is refused, never joined. `github_identity.github_id` is unique (migration `0011_github_signin`), and connecting a GitHub account already linked to someone else answers `github_account_taken` (`?github=account_taken`, a 409 for a token). Tests: `apps/runner/src/github.test.ts` ("signing in with GitHub"), `apps/api/src/v1/authz.test.ts`

## Phase 52 — Official hosters

- [x] 151. Official hosters (hoster.md, Domains). Instance admins register them with a reserved domain (`POST /v1/admin/hosters` `{ name, domain }`, `…/{id}/rotate-token`, `…/{id}/reset-device`, `DELETE …/{id}`; audited, never with an API key) on **Admin → Hosters**; every organization lists them on its Hosters page (`kind: "official"`, read-only there: org routes find only `scope = "org"` rows). The hoster must connect with the declared domain, and a domain belongs to one hoster at a time (`hoster_domain_uniq`, migration `0013`; a clash is `domain_taken` on register and a refused hello otherwise); domain validation is shared in `apps/api/src/lib/hoster-domain.ts`. Tests: `apps/runner/src/hoster.test.ts` (declared domain, another domain refused, an org hoster cannot take it, visible to another org, org admins cannot manage it), `authz.test.ts`

## Phase 53 — Runner updates from the app

- [x] 152. Update a runner from the app. Runners and Admin → Runners show an Update button on an online runner that is behind the newest build; it calls the `runner.update` link method through `POST /v1/orgs/{org}/runners/{id}/update` (org admins) or `POST /v1/admin/runners/{id}/update` (instance admins, audited as `runner.updated`). The runner installs the build the way `yard update` does, answers, and restarts: through its service manager or container, or, started from a terminal, by starting the new executable in place. It refuses while a command or agent turn runs. A runner from before the call gets a 409 `runner_update_unsupported` telling the admin to run `yard update` once. Test: `apps/api/src/v1/runners.test.ts` (runner update)

## Phase 54 — Agents extract repository files; the CLI's default API

- [x] 153. The workspace chat agent puts a repository file on the canvas with `yard-canvas extract <repo> <path> [--lines A-B]` (`docker/box/yard-canvas.ts`, in the box image beside `yard-shot`) instead of copying it into a note. The command leaves a request in `.yard/run/canvas/`; `DocStore` checks it through the path jail (`CanvasRequest` in `apps/runner/src/doc/canvas-requests.ts`), adds a read-only code block beside the repository's block (`spotBeside` in `@yard/shared/canvas`), the same block Extract to canvas makes, and answers in `<request>.result.json`. The workspace prompt says when to use it. Test: `apps/runner/src/doc/store.test.ts` ("yard-canvas requests": the block and its place, a repeat, a range, traversal, a symlink out, an unknown repository, a missing file, broken JSON)
- [x] 154. The `yard` CLI talks to `https://api.useyard.app` (`DEFAULT_API_URL` in `apps/runner/src/cli/util.ts`) unless `--api`, `YARD_API_URL` or the last sign-in says otherwise: `yard login`, `yard runner up|enroll --token <token>` and `yard hoster up --token … --domain …` no longer need `--api`. A token is only for enrolling. `yard update` and `yard runner status` ask the enrolled API for builds, else the hosted one, so updating needs no enrolment.

## Phase 55 — File previews in the chat

- [x] 155. A file named in a reply or an activity step shows a preview while the pointer rests on it (500 ms; a keyboard focus shows it at once, touch never): where it is, its language, lines and size, a few highlighted lines around the line the link points at, or a thumbnail for an image. Read through `GET /fs/file`, kept per chat and dropped on `fs.changed`/`git.changed` (`apps/web/src/lib/chat/file-peek.svelte.ts`, `packages/shared/ui/app/FilePeek.svelte`).

## Phase 56 — Personal runners

- [x] 156. Personal runners. A person registers a runner on their own PC (`POST /v1/me/runners`, `runner.scope = "personal"`, `owner_id`, `others_can_edit`, migration `0016`); it belongs to the account and shows on the Runners page of every organization they are in. Only the owner can place workspaces (`usableRunner`) or agent sign-ins (`runnersOf`) on it. Everyone else, org admins included, is capped to `viewer` (or `editor` when the owner turns on "Let others edit") in `effectiveWorkspaceRole`, so the hub, terminals, direct tickets, share list and API all follow; the toggle (`PATCH /v1/me/runners/{id}`) tells open workspaces to re-read their access. A member who leaves an organization has that organization's workspaces on their runner archived. Web: "Your personal runners" group, a Personal/Organization choice when registering, the toggle in the runner's settings, a banner in the share dialog; `RunnerRow` shows `PERSONAL · owner`. Docs: runner.md → Personal runners, security.md. Tests: `runners.test.ts` (owner only, the cap, the toggle, leaving archives), `authz.test.ts`.

## Phase 57 — The workspace agent hands work to a project with one click

- [x] 157. A `spec` chat action (`{ kind: "spec", title, instructions, blocks, repos, files }` in `ChatAction`): when work needs a project, the workspace agent offers it instead of telling people what to select and press. The card under the reply has "Select on canvas" (the blocks it named) and "Create spec…", which opens the Create spec dialog filled in: the instructions, the blocks found on the workspace canvas, the named repositories ticked as worktrees, and the files attached (`SpecRequest.instructions/repos/attachments`, `session.proposeSpec` / `selectOnCanvas`); blocks the canvas does not have are left out and the card says so. Context lines name each block's id (`[block <id>]`) so the agent can point at them; the workspace prompt's "Handing work to a project" says how. Tests: `packages/shared/src/chat/actions.test.ts`, `apps/api/src/lib/chat/prompt.test.ts`

## Phase 58 — Projects without a spec

- [x] 158. Start working without a spec. **Start working →** in the selection bar (beside **Create spec →**, on the workspace canvas and a project's own) opens the same dialog on "Start right away"; a "Spec first / Start right away" switch changes it there. A project created with `flow: "direct"` (`container.flow`, migration `0017`) goes `creating → ready` and runs an `implement` turn in the creator's chat with the instructions as its first message; the implement prompt drops the spec and the acceptance criteria when `spec.md` is empty. While it is set up it reads SETTING UP; its spec pane shows the instructions. Everything after (questions, Stop → draft, done, pull requests) is the spec flow's. Test: `apps/runner/src/agents.test.ts` ("Start working right away").

## Phase 59 — Fixes from the gymtrack session

- [x] 159. A tool step that read a picture shows it under its result instead of only `[image]` (`ActivityStep.image` in `packages/shared/ui/app/ChatActivity.svelte`, filled for read steps on images in `ChatFeed`'s `linked`; absolute box paths under `~/workspace` resolve to the chat's directory in `ChatSidebar`'s `srcOf`). The tool result's bytes are still not sent: the file itself is read through `GET /file`.
- [x] 160. The workspace header no longer shows the project stage tracker; a project's stage is its sidebar row's status. `e2e/spec-flow.test.ts` reads the stage from the row's `data-status`.
- [x] 161. `yard-canvas extract` works in a project: `<repo>` is the repository's checkout in the project directory (with its `.git`), and the code block names it (`CodeBlock.repo`, `repoBlockId: ""`) because a project canvas has no repo blocks. It reads from that checkout (`fileCache.get` takes a `CodeRoot`) and opens in the project's Files view (`CanvasHost.repoFile`). Test: `apps/runner/src/doc/store.test.ts` ("yard-canvas requests in a project")
- [x] 162. Box images built on a machine carry `yard.box-context` (`boxContextHash` in `apps/runner/src/box/context.ts`); `ensureBoxImage` rebuilds one built from another context, the runner does so in the background when it starts (`refreshBoxImage`), and a stopped box made from an older image is replaced (`DockerDriver.ensure`). A box from before an update that added `yard-canvas` no longer lacks it.
- [x] 163. A note an agent writes opens sized for its text (`noteSizeFor` / `noteHeightFor` in `packages/shared/src/canvas/ops.ts`: wide with pictures, tables or code, a scrolling height when long) and is placed by the heights notes' text suggests. `yard-canvas size <target> <W>[x<H>]`, `group "<title>" <target>… [--into <id>]` and `list`, through the same request files; the workspace and project prompts both describe them. Tests: `apps/runner/src/doc/store.test.ts` ("yard-canvas size and group"), `packages/shared/src/canvas/canvas.test.ts` (`noteSizeFor`)
- [x] 164. `code` references: `[[code:<repo>/<path>#L10-40]](label)` in notes and specs (`parseCodeTarget` / `codeTarget` in `packages/shared/src/doc/schema.ts`). The chip opens the project's worktree of the repository when there is one, else the workspace's read-only clone; one for a repository that is not there shows as missing. The prompts tell agents to name repository files this way. Test: `packages/shared/src/doc/markdown.test.ts` (round trips, refused targets)

## Phase 60 — Composer, explorer selection, project repositories, feedback archive, integrations

- [x] 165. Every repository a new project's context names is checked out in it. Create spec lists the repositories of the selected repo and code blocks first, ticked and locked ("from context"), as a new worktree unless switched to read-only (`WorktreeRepo.locked`). `Containers.create` adds any such repository the request left out as `readonly`, so an API caller or an older tab cannot link a repository the task directory lacks. For projects made before, the prompt says a context repository is "not checked out in this task" instead of naming a directory that is not there (`buildContext`'s `repoPath` returns null), and a repo block on a project's canvas says whether it is a worktree, read-only or not checked out in that project (`RepoBlock.note`). Tests: the existing Create spec full-stack journey.
- [x] 166. Instance admins archive feedback. `feedback.archived_at` (migration `0018`); `PATCH /v1/admin/feedback/{id}` takes `archived` as well as `status` (audited as `feedback.archive` / `feedback.unarchive`), `GET /v1/admin/feedback?archived=true` lists the archived, the default the inbox, and the overview's new-feedback count leaves archived ones out. The Feedback page has Inbox / Archived and an Archive or Unarchive button per item. Tests: `apps/api/src/v1/admin.test.ts`.
- [x] 167. The sidebar's file trees take several rows: `⌘`/`Ctrl`-click and `Shift`-click pick (`FileTreeState.selected`, `FileTree` `selection`/`onpick`/`ondelete`/`onclear`), and a bar offers Add to chat (the `~/workspace/…` paths go into the message's attachments, now up to 100), Delete (after a confirm) and Clear. `POST /v1/workspaces/{ws}/fs/remove` deletes up to 500 paths of one root through the runner's `fs.remove`; it refuses reference clones, `..`, Yard's own folders, `repos/`, project directories and worktrees. Tests: the full-stack case in `apps/runner/src/github.test.ts`, the authz entry.
- [x] 168. Composer features from Eye of Horus, in the chat composer and the Create spec field. `/` commands (`/stop`, `/model`, `/attach`, `/spec <text>`, `/clear` in the chat; `/attach`, `/model` in Create spec), `@` file suggestions from the chat's directory that attach the file, and dictation with the browser's Web Speech API (`apps/web/src/lib/chat/dictation.svelte.ts`; no server transcription). Parsing in `packages/shared/ui/app/composer-assist.ts`; the list is `ComposerSuggest`, the mic `DictationButton`. Not done: people mentions, prompt history.
- [x] 169. Integrations, with Mistral first. Account → Integrations and Settings → Integrations (org admins change, members see) list the services Yard can use (`INTEGRATIONS` in `packages/shared/src/contract/integrations.ts`). A key is checked with the service (`GET /v1/models`), sealed in `secret` (`integration:<provider>`, scope user or org) and shown only by its last four characters (`/v1/me/integrations`, `/v1/orgs/{org}/integrations`; never with an API key). Dictation records with `MediaRecorder` and `POST /v1/stt/transcribe` sends it to Mistral's Voxtral with the person's key, else the key of the organization named (members only); without a key the browser's Web Speech API is used where there is one. `MISTRAL_API_URL` points tests at a stand-in. Tests: `apps/api/src/v1/integrations.test.ts`, authz entries.

## Phase 61 — Repositories join a project after it exists

- [x] 170. A project that exists gets repositories. `POST /v1/containers/{id}/repos` (`AttachContainerReposBody`, edit access) adds worktrees on `ctr/<slug>` or read-only checkouts, and makes a read-only checkout writable in place (`GitOps.promoteWorktree`: `git switch -c`, keeping what is in it) through the runner's `container.attachRepos`; `Containers.attachRepos` changes the rows only once the runner managed it, and an older runner gets `runner_update_required`. The project's Git tab has **Make writable** on read-only repositories and a **+ repo** button per workspace repository the project lacks. Repositories a new project's context names are now worktrees (were read-only), and one still cloning is cloned during setup instead of left out. Test: `apps/runner/src/agents.test.ts` ("a repository is added to a project that exists…"), `authz.test.ts`

## Phase 62 — The yard command in every box

- [x] 171. `yard` inside every box (`docker/box/yard.ts`, in the image beside `yard-canvas`): `whoami`, `repo list`, `project list`, `worktree list`, `worktree add <repo> [--readonly]`. No API key: the API hands each agent turn and terminal a signed, expiring box session (`lib/box-session.ts`; `AgentTurnParams.boxSession`, `pty.open.boxSession`, put in the process's environment as `YARD_BOX_SESSION`). The command leaves a request in the box's run directory, the runner relays it over the link while that turn or terminal lives (`box/cli-relay.ts`, path jail), and the API (`lib/box-cli.ts`, `box.call`) answers only for the runner hosting that workspace, for the session's workspace and project, with the person's current access. Docs: runner.md, security.md, decision 18, the CLI reference. Test: `apps/runner/src/box-cli.test.ts` (another workspace's or project's session refused, a viewer cannot add, forged and expired sessions, unknown operations, a symlinked request directory)

## Phase 63 — Agents use Yard for worktrees

- [x] 172. Checkouts made in a project without Yard become the project's. `refresh` asks the runner's `container.worktrees` (`git worktree list` of every workspace clone; `GitOps.listWorktrees` / `moveWorktree`) for checkouts directly in the project's directory. One in a folder of another name is moved to `<slug>/<repo>` when that is free. A repository checked out there with no row gets one (a worktree on its branch, or read-only when detached), and a read-only row now on a branch becomes a worktree, so the git footer, the Git tab and the prompts see it (`Containers.adoptWorktrees`). The project prompt has "Repositories in this project": `yard worktree list` / `yard worktree add <repo>`, never `git worktree add`. An implement turn with no writable worktree is told to add one first, and the workspace prompt names `yard project|repo|worktree list`. Tests: `apps/runner/src/agents.test.ts` ("a worktree made by hand in a project…"), `apps/api/src/lib/chat/prompt.test.ts`
- [x] 173. A project's read-only checkouts show in the sidebar's Files section (marked **read-only** instead of a branch) and in the Files tab's **Which files** menu, where they open read-only; deleting rows there is refused with a pointer to **Make writable** (`FileState.isReadOnlyCheckout`, `READ_ONLY_CHECKOUT`). Before, a read-only checkout showed nowhere: the project's own tree leaves out nested checkouts and only worktrees were listed as roots.
- [x] 174. Hand-made checkouts are adopted without waiting for something to refresh the project: opening it by name (`GET …/containers/by-slug/{slug}`, what the project page loads) refreshes it as `GET /containers/{id}` does, and a runner connecting refreshes every open project of its workspaces. A runner too old to scan logs `worktree_scan_unsupported` once instead of failing silently. Test: `apps/runner/src/agents.test.ts` ("a read-only checkout an agent put on a branch by hand…")
- [x] 175. Several chats of one's own, closing and clearing, as in Eye of Horus. `POST /v1/workspaces/{ws}/chats` starts another chat of the caller's in the workspace or a project (the newest is given back while it is empty); `DELETE /v1/chats/{id}` closes one (`chat.closed_at`, its queue dropped, `chat.closed` on the workspace channel, messages kept, further messages refused with `chat_closed`); `POST /v1/chats/{id}/clear` closes it and returns an empty one in its place. Owner only (`not_your_chat`), refused while a turn runs (`agent_busy`). `ChatSummary.title` is the first line of the first message (`chatTitle` in `packages/shared/src/chat/title.ts`). Web: `ChatTabs` names own tabs by title with a × each and a + after them, the sidebar's top row has Clear conversation, both ask before taking a conversation away; `/new` and `/clear` in the composer (`/discard` is what `/clear` was). Test in `apps/runner/src/agents.test.ts`, journey in `e2e/chat-people.test.ts`.
- [x] 176. The health card says how busy the runner's machine is. The runner reads CPU (since its previous reading, with the one-minute load), memory in use (`MemAvailable` on Linux, so the page cache does not count) and the disk under the home root from the kernel's counters (`apps/runner/src/host-stats.ts`, no command is run) and sends them as `host` with every pong on the link (`HostStats` in `packages/shared/src/protocol/link.ts`, runner 0.8.1). The API keeps the last reading per connection (`LinkRegistry.health`) and the hub adds it to the pong of each workspace a tab watches; the Runner tab of `HealthCard` shows three `Meter`s (CPU, RAM, Disk; amber from 75%, red from 90%, grey while lagging). The numbers are the whole machine's, not one workspace's. A runner or API that does not send `host` shows the tab as before. Journey in `e2e/frame.test.ts`.
- [x] 179. A turn that waits in the runner's queue can be started, and the limit is a setting. Next to "Queued · position N on the runner" the chat shows **Start now** (`POST /v1/chats/{id}/start-now` → `{ type: "start" }` on the turn's stream; the runner takes the turn out of its queue and runs it over the limit) and **Change limit**, a link to the runner's settings (`?settings=<runner>` on Runners and Admin → Runners) for whoever may change it. **Agents at once** (1–64, empty for the machine's own `RUNNER_AGENT_CONCURRENCY`) is saved per runner (`runner.agent_concurrency`, migration 0021; `PATCH /v1/orgs/{org}/runners/{id}`, `PATCH /v1/me/runners/{id}`, `PATCH /v1/admin/runners/{id}`), sent to an online runner at once (`runner.setConcurrency`: waiting turns that now fit start, running ones are never stopped) and with every turn, so a restarted runner has it again. On an official runner both are for instance admins only; a runner older than 0.9.0 answers `runner_update_required`. Runner 0.9.0. Tests: `apps/runner/src/agent/agent.test.ts`, `apps/api/src/v1/authz.test.ts`; journey: `e2e/chat.test.ts`

## Phase 64 — Extracted files open rendered

- [x] 177. An extracted Markdown file opens rendered and an extracted JSON file as a tree, with **View** / **Raw** tabs in the top right of the code block (`ViewSwitch`, `FileBlock`'s `preview` / `view` / `onview`). The choice is stored on the block (`CodeBlock.view`, absent = the rendered view), one undo step; a viewer's choice stays in their tab (`CanvasState.codeView` / `setCodeView`). Markdown goes through the chat's sanitising renderer, the lines of an excerpt as well as a whole file; JSON (`.json`, `.webmanifest`, `.ipynb`) is a tree only for a whole file that parses and was read whole, else it stays text. `JsonTree`: nodes fold, Expand all, Collapse all, a filter over keys and values, 100 children per node before "Show more". `fileCache` keeps the file's text beside its highlighted lines. Journey: `e2e/code.test.ts` ("an extracted Markdown file opens rendered…"; the seeded `package.json` has a nested object for it)

## Phase 65 — Notifications stay in the app

- [x] 178. Activity notifications (a project needs input, is done or stopped with an error, comment mentions and answers, file conflicts) are in-app and live only, no longer emailed. `notify()` (`apps/api/src/lib/notify.ts`) emails only when called with `email: true`, which only the runner device-change notice does. Sign-up codes, invites and the admin test email still go by email. Test: `apps/runner/src/agents.test.ts` (no `notify` email after a finished project).

## Phase 66 — Automation: approve, push and open pull requests without a click

- [x] 180. Workspace automations, as Eye of Horus has per repository. Three switches on the workspace (`auto_approve_spec`, `auto_push`, `auto_open_pr`, migration `0019_tiresome_boomerang`; `Workspace` and `UpdateWorkspaceBody`; Settings → General → Automation). They run in the API when a turn ends (`Containers.automate` in `apps/api/src/lib/containers.ts`, from `onTurnEnd`), only after a turn that ended well and asked nothing, as the person whose turn it was and with their GitHub token; what was done, or why not, is a system message in their chat. **Approve specs**: the first spec-draft turn of a project goes on to `start` (a spec with nothing in it does not). **Push**: in a project that is `ready` or `done`, what the agent left uncommitted is committed (`git.commit`, in the person's GitHub name), then every worktree branch with commits is pushed; not while another chat's agent is still at work in the project. **Open pull requests** needs Push (the PATCH turns Push on with it and turns it off with Push). The prompt tells the agent that Yard pushes and that leftovers are committed (`rules` in `chat/prompt.ts`). No runner change.
- [x] 181. Pull requests say more, opened by hand or by the automation (`openPulls`): the project with a link to it, the agent's last finished-work reply as **Summary**, the commits with their size, and the spec (or the request of a project without one) folded away. A project with pull requests in several repositories lists the others in each description, between `<!-- yard:related -->` markers so the section is replaced in place when another one is opened (`linkPulls`, `withRelatedPulls` in `lib/github/pulls.ts`). Tests: `apps/runner/src/agents.test.ts` ("automation: …": two repositories, no click from spec to linked pull requests, a leftover file committed and pushed, the switches' dependency, off again), `prompt.test.ts`.

## Phase 67 — Git events in a project's chat

- [x] 182. A project's chat records what happens to its branches, as in Eye of Horus: a push (commits, who), a pull request opened, merged, closed or reopened, and one that now conflicts. Stored as `system` messages with `meta.git` (`ChatGitEvent` in the contract, `ChatMessage.git`; text from `gitEventText` in `packages/shared/src/chat/git-event.ts`), posted by `ChatEngine.postGitEvent` in every open chat of the project with messages. Pushes come from the stats delta in `Containers.refresh` (Yard's own pushes name the person; an agent's or a terminal's are unattributed); pull request lines from `Containers.setPr`, which every pull request write goes through and which speaks only when the stored row changed (row lock), so the Done bar, the Git card, `GET /git/pr`, the webhook and the sweep say a merge once. The agent's history includes these lines as "Yard". Web: `ChatMessage` log lines take a link (`href`, `linkLabel`), coloured by `gitTone`. Test: `apps/runner/src/agents.test.ts` ("Done: push, open pull requests…": exactly one line each for push, open and merge)
- [x] 183. Runner container redeploy loop: `yard runner up` as a container's pid 1 (or under launchd/systemd) waits for the runner still holding the data directory (`runner_waiting`) instead of exiting 0 and being started again by `restart: unless-stopped`, re-downloading the runner each time; one rule (`waitsForLock` in `apps/runner/src/cli.ts`) shared with `start`. Runner 0.9.1. Test: `apps/runner/src/instance-lock.test.ts` (`up` in a terminal refuses, as the service it waits).
- [x] 184. Two runners on one server (one per organization, e.g. two Coolify resources from the same compose file): the compose file takes `RUNNER_DATA_DIR` (default `/var/lib/yard`) while the volume stays a fixed `/var/lib/yard:/var/lib/yard` (Coolify refuses a variable in a volume target), so the second runner gets a folder of its own such as `/var/lib/yard/runner-2` (`runnerCompose`, `deploy/runner-compose.yml`, the Register runner dialog, `docs/runner.md`). The instance lock names its runner (`tokenFingerprint`, rewritten by the heartbeat after a token rotation); a runner held off by a different runner logs `data_dir_taken` with that fix instead of only `runner_waiting`, and `yard runner up` says it. Runner 0.9.2. Tests: `apps/runner/src/instance-lock.test.ts`, `apps/api/src/lib/runner-dist.test.ts`.
- [x] 185. Email codes as the backup second step, and a default method. Once a passkey or an authenticator app is set up, sign-in also offers a code mailed to the verified address, so a lost device does not lock anyone out; on its own email never adds a step. It is on for every account (default `true`, existing rows backfilled by migration `0024_great_the_twelve`); Account → Security → "Email code backup" turns it off with the password (`…/email/disable`) and back on with a mailed code (`POST /v1/auth/2fa/email/setup`, `…/email/enable`). "Default method" (shown with two or more set up) picks what sign-in starts with (`PUT /v1/auth/2fa/preferred`); a default that is no longer set up falls back to the app, then a passkey, then email. The challenge after the password (or GitHub) carries `preferred` and may include `email`; with email as the default the code is mailed right away, and the sign-in page offers the other ways plus "Send a new code" (`POST /v1/auth/2fa/email/send`). The code is hashed on the in-memory half-done sign-in for 5 minutes and shares its 5-try cap. `user.email_two_factor`, `user.two_factor_preferred` (migrations `0023_steady_the_enforcers`, `0024_great_the_twelve`). Tests: `apps/api/src/v1/two-factor.test.ts` ("an emailed code is the backup for a second step, on unless turned off, and can be the default"), `authz.test.ts`

## Phase 68 — Sheets: several canvases per workspace

- [x] 186. Sheets, as tabs under the workspace canvas (spec in the project "multi canvas tabs"). The workspace canvas is the first sheet (`ws:<id>`, no migration); each other sheet is a `canvas_sheet` row (`name`, `position`, `access`: `workspace` | `restricted`, `createdBy`) and a document `sheet:<ws>:<id>` kept by the runner under `~/sheets/<id>/` (`DocRef.sheet`, `DocStore`, the history repo's exclude list, `yard-canvas` in a sheet's directory, `doc.archive` moves a deleted one under `.yard/archive/sheets/` and commits). Routes in `apps/api/src/v1/sheets.ts` (`GET/POST /workspaces/{ws}/sheets`, `PATCH/DELETE /sheets/{id}`, `GET /sheets/{id}/members`, `PUT/DELETE /sheets/{id}/members/{user}`); `sheets.changed` on the workspace channel makes open tabs read the list again. `sheetAccess` decides who opens a sheet: workspace owners always, a restricted one needs a `canvas_sheet_member` row (its creator counts), at the lower of the workspace and the sheet role; the hub refuses `doc:sheet:…` to anyone else and `DocRooms.recheck` drops or downgrades people with it open when that changes. A `mirror` block shows a block of another sheet at its own place (`source`, `hidden`): "Show on sheet…" in the block menu and the selection bar, "Turn off on this sheet", "Show hidden" in the toolbar, "No access" and "Removed" placeholders (`apps/web/src/lib/canvas/mirrors.svelte.ts`, `blocks/Mirror.svelte`). The chat (`sheetId` on a message, `chat_queue.sheet_id`) and Create spec (`CreateContainerBody.sheetId`) take the open sheet's blocks and pins; mirrors resolve to their source only for people who may open its sheet (`resolveMirrors` in `apps/api/src/lib/sheets.ts`, `seedSource` on the runner). Migration `0025_redundant_kitty_pryde`. Runner 0.10.0 (`MIN_SHEETS_VERSION`: older runners cannot have sheets). Tests: `apps/api/src/lib/sheet-access.test.ts`, `chat/prompt.test.ts`, `packages/shared/src/canvas/canvas.test.ts` (`sheet:` ids), `apps/runner/src/doc/store.test.ts` ("sheets"), `apps/runner/src/sheets.test.ts` (live list, restricted sheet refused, viewer edits dropped, access taken away while open), `apps/runner/src/agents.test.ts` ("sheets": chat context and Create spec from a sheet), `authz.test.ts`, `e2e/sheets.test.ts`

## Feature parity with the product summary

| Feature | Step | Status |
| --- | --- | --- |
| Sign up / sign in with email + password, verification code logged | 17, 18, 21 | done |
| Organizations, roles, invite by email or link | 19, 23 | done |
| Org setup wizard | 23 | done |
| Register your own runner; official and org runners | 25–27, 34, 74 | done |
| Runner as one executable per platform, installed with one command from the app | 74 | done on macOS; Linux and Windows builds exist and need a manual check |
| POSIX user per workspace, group per org, `~` and `~/<container>` | 28, 30 | done (host mode needs a root check on Linux) |
| A Docker container per workspace and per task; agents only inside | 29, 55 | done; the box image and its CLIs were built and run on a real daemon (2026-10-04), the driver against one still needs a POSIX host |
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
| Done: push, open PRs, merge, then close (archived, reopenable) or delete; the next step is always stated; chat log on the canvas on request | 63, 88 | done, except deleting a closed project (see 88) |
| Terminals per container | 32 | done |
| Screenshots, virtual display, GPU | 65, 66 | done except VirtualGL: page screenshots, the virtual display and `nvidia-smi` in a box were all run on a real daemon (2026-10-04); `vglrun -d egl` needs a native Linux NVIDIA host |
| Retention for archived workspaces and deleted containers | 71 | done |
| End-to-end tests and screenshot verification | 16, 67–69 | done: browser journeys in `e2e/`, every screen captured, parity recorded in `docs/design/parity.md` |
| Hosted apps for worktrees | 72 | later (stubs only) |
| Luma integration | — | out of scope |

## Needs a manual check

### Round of 2026-10-04 — a machine with Docker and an NVIDIA GPU

A Windows 11 workstation (Docker Desktop 29.8.1 on the WSL 2 back end, an
RTX 2080 SUPER, 24 cores) took over the checks that wanted a Docker daemon
or a GPU. What it settled, and what it could not:

**Settled.**

- **Box image and its CLIs (29).** `docker build -t yard-box:latest docker/box`
  builds (1.4 GB). In it: Claude Code 2.1.289, codex-cli 0.160.0,
  cursor-agent 2026.10.01-e373342, git 2.39.5, Chromium 154.0.8037.92,
  node 22.23.3, bun 1.4.2, gh 2.102.0, ripgrep 13.0.0, Python 3.11.2.
- **The virtual display (65).** In a box: `yard-display` starts Xvfb and
  prints `:99`, a window opened on it is really there (`xwininfo`), and
  `yard-shot screen -o …` writes a 1920×1080 PNG of it with no warnings.
  The picture shows the window, not a blank screen.
- **GPU passthrough (66), as far as this machine goes.** `docker run --gpus all
  -e NVIDIA_DRIVER_CAPABILITIES=all yard-box:gpu nvidia-smi` lists the card,
  so the arguments `buildRunArgs` adds for `spec.gpu` are the right ones on
  a real daemon. `detectCapabilities()` on this host reports
  `docker: "29.8.1"` and `gpu: ["NVIDIA GeForce RTX 2080 SUPER"]`, which is
  what makes the GPU switch appear in workspace settings.
- **The usage parsers against real output (101).** `parseDockerStats` and
  `parseGpu` were written from the documentation; both now run against
  captured output and the samples in `apps/runner/src/usage.test.ts` are the
  captured ones. Docker 29 prints the full container id in `Container`,
  three decimals in `MemUsage` and a bare `126B` in `NetIO`; all parse.
- **The Windows machine id (135).** `reg query HKLM\SOFTWARE\Microsoft\Cryptography
  /v MachineGuid` on Windows 11 answers in exactly the shape
  `apps/runner/src/__fixtures__/device/reg-query.txt` has — leading CRLF,
  four-space indent, CRLF throughout — and `machineId()` reads the real
  GUID through `hostExec`. The fixture keeps a made-up GUID on purpose.
  The macOS `ioreg.txt` fixture is still uncaptured.
- **Deployment files (73).** `apps/api/Dockerfile`, `apps/web/Dockerfile` and
  `apps/runner/Dockerfile` all build. `docker compose --env-file deploy/.env
  up -d --build` brings up Postgres 17, the API and Caddy; the 19 committed
  migrations apply to a real server (45 tables), signing up answers 200 and
  logs the code, signing in sets the session, `/v1/auth/me` answers with it,
  and a request from a foreign `Origin` is refused with 403 `bad_origin`.
  Note `COOKIE_DOMAIN` in `deploy/.env.example` is `.example.com`: left as
  it is, the browser drops the session cookie.
- **Prerendered pages in the web image (131, 143).** In `yard-web`,
  `/docs`, `/docs/features/canvas`, `/docs/api`, `/terms` and
  `/legal/privacy` are each served as their own prerendered page by Caddy's
  `try_files`, with the right `<title>`.
- **The suite on glibc Linux.** In a Debian container (the box image), as an
  ordinary user: `bun run typecheck` clean, `@yard/api` 94 pass / 0 fail,
  `@yard/runner` 225 pass / 0 fail. Run it as root and two tests fail by
  design — the reference clone is writable because root ignores the
  read-only bits, and `posixMode` becomes `host` where `config.test.ts`
  expects `off` ("Not root here" is in its own comment). So: run the suite
  as a normal user.
- **The Postgres bus between processes (142).** Two separate processes on one
  real Postgres with `PgBus`: a small message goes from one to the other
  through `LISTEN/NOTIFY`, and a 20 KB one goes through the `bus_payload`
  table and arrives whole. PGlite could not test this. Still open from 142:
  the same thing through a load balancer with a runner attached.

**Found and fixed.** A box image built from a Windows checkout was broken.
Git for Windows checks out CRLF by default and the repo had no
`.gitattributes`, so `yard-pty.py` arrived with a `python3\r` shebang (no
terminal opens in any box), `askpass.sh` was unrunnable (git credentials in
a box fail) and `yard-display` was "not found". `.gitattributes` now asks
git for LF, matching what `.editorconfig` already asked editors for;
captured tool output under `__fixtures__` is exempt so the Windows device
fixture keeps its own CRLF.

**Still open on this machine.**

- **VirtualGL on the GPU (66).** `vglrun -d egl glxinfo -B` inside
  `yard-box:gpu` still renders with llvmpipe, not the card. Docker Desktop on
  WSL 2 passes the GPU through as compute only: the container has
  `/dev/dxg` and no `/dev/dri`, the NVIDIA libraries present are
  `libnvidia-ml`, `-encode`, `-gpucomp`, `-ngx` and `-opticalflow` with no
  `libEGL_nvidia`/`libGLX_nvidia`, and `/usr/share/glvnd/egl_vendor.d/` holds
  only `50_mesa.json`, so glvnd has no NVIDIA vendor to dispatch to. This is
  WSL 2, not `Dockerfile.gpu`. Compute and NVENC in a box work here; a program
  that renders needs a native Linux host with `nvidia-container-toolkit`,
  where `/dev/dri` and the full driver are injected. Run `vglrun -d egl
  glxinfo -B` there and expect the card in `OpenGL renderer string`.
- **Browser work (capture and e2e).** Still not run. Playwright's Chromium
  launches on Windows but Bun cannot drive its `--remote-debugging-pipe`
  transport there, so `bun run capture` stops with `launch: Timeout 180000ms
  exceeded` after the browser has already started. Not an Alpine/musl
  problem any more and not a repo problem; it needs a Linux or macOS
  machine, where both Bun and Playwright are on their usual ground.
- **A POSIX runner host.** The runner's own suite assumes a POSIX host and
  fails on Windows (paths join as `C:\…` inside workspace homes, no POSIX
  users). The Docker driver's own `docker run` against a real daemon was
  therefore not driven from here either; it needs a Linux or macOS host with
  Docker.

### Round of 2026-10-03

Work from the product owner's list of 2026-10-03 that could not be proven in the development environment. Each entry says what to run and where.

- **Repositories join a project later (170).** In a browser: a project with a read-only repository shows **Make writable** in its Git tab and one with a workspace repository it lacks shows **+ owner/repo**; both end in a worktree on `ctr/<slug>` that the footer's Git panel lists. Capture the project Git tab at 1440×900 and 390×844 (`bun run capture --target workspace`). Run `bun run e2e:changed` (every file runs: the contract changed). None of this could run here: Chromium does not start in this environment.
- **The yard command in a box (171).** On a Docker host: restart the runner so the box image is rebuilt (`box_image_rebuilt`). In a project's terminal in the app, run `yard whoami`, `yard repo list` and `yard worktree add <repo>`; the worktree appears in the project's Git tab and the footer's Git panel. Run the same in another workspace's terminal and check it cannot see the first workspace. Ask a real Claude or Codex agent in a project to add a worktree, and check it ran `yard worktree add`. None of this could run here (no Docker, no browser).
- **Read-only checkouts in the Files section (173).** In a project with a read-only repository: the sidebar's Files section lists `<repo>/` marked read-only, its files open read-only in the Files tab, and Delete on its rows is refused. Capture the sidebar at 1440×900 and 390×844 and run `bun run e2e:changed` (e2e/files.test.ts). Chromium does not start here.
- **Adoption without a refresh (174).** With a runner updated to this build: in a project whose repository is read-only, run `git switch -c ctr/<project>` in its checkout from the terminal, then reload the project page; the sidebar shows the branch instead of read-only. Restart the API with nobody on the page and check the same happens once the runner reconnects. An older runner logs `worktree_scan_unsupported` once instead.

- **Fixes from the gymtrack session (159–164).** In a browser: ask an agent to look at an uploaded picture and open its step (the picture shows); the header has no stage dots at 1440×900 and 390×844 (`bun run capture --target workspace`); in a project with a worktree, a note with `[[code:<repo>/<path>]](…)` opens the worktree file, and the same note linked on the workspace canvas opens `files?root=repo:…`. Run `bun run e2e:changed --base main` (spec-flow reads the stage from the sidebar row now). On a Docker host whose `yard-box:latest` predates `yard-canvas`: restart the runner, see `box_image` lines and `box_image_rebuilt` in its log, then `docker exec` a newly started box and run `yard-canvas list`; in a project ask the agent to bring the design system onto the canvas and check for code blocks, wide notes and one group per topic. None of this could run here (no browser, no Docker).
- **This development environment (Alpine, musl).** Playwright's Chromium does not start here (`Error relocating … chrome-headless-shell: snd_mixer_…: symbol not found`), so `bun run capture`, `bun run e2e` and `bun run e2e:changed` cannot run in it. Every step below that names a visual review or a browser journey has to be run on a glibc Linux or macOS machine: `bun run capture --target <ids>` at 1440×900 and 390×844, and `bun run e2e:changed --base main`. (The Windows workstation of 2026-10-04 does not settle these either, for its own reason: see that round.)
- **Several API processes on a real Postgres (142).** Two or three API containers with `CLUSTER=postgres`, the same `MASTER_KEY` and `DATABASE_URL`, `INTERNAL_URL` on a private network, behind a load balancer with sticky sessions: a runner connects to one; from a browser held on another, list workspaces, open files, send a chat message (it runs where the runner is; the streaming reply must appear through the bus), check the admin overview counts the runner online; stop the process holding the runner and see it reconnect and be served by another. PGlite here cannot test `LISTEN/NOTIFY` between processes; only the in-process bus was run. (The bus itself is settled: the round of 2026-10-04 ran `PgBus` between two processes on a real Postgres, inline and through `bus_payload`. What is left is the rest of this entry — the load balancer, the runner and the streaming reply.)
- **Comments in a browser (141).** Two people on one workspace: comment on a block from its "…" menu, see the badge appear for the other, answer, resolve; select a sentence in a project's spec and "Comment on the selected text"; mention someone with `@first-name` and check their bell and email. Also check that a viewer sees the threads without an answer box. Not run here (no browser).
- **The workspace rework in a browser (116, 117, 119, 120).** None of it could be looked at here (no browser). Run `bun run e2e:changed --base main` (it runs canvas, canvas-tools, groups, webview, spec-flow, workspace, frame, files and org, whose selectors were changed for the Add menu and the "…" menu without being run) and `bun run capture --stack` for the canvas targets; by hand: the icons' tooltips, the "…" menu next to the bar on a narrow window, Hide preview on a PDF, copying a group with a note into another workspace and pasting it, and Ctrl+C on selected text in a note's preview still copying the text.
- **A hoster on a public host (140).** A VPS with a public IP, DNS `yard.<domain>` → it and `*.<domain>` → `yard.<domain>`: `yard hoster up --api … --token … --domain <domain> --tls manual --cert … --key …` with a real wildcard certificate (or `--tls off` behind Caddy), then `yard hoster doctor` (both names resolve to the machine), `https://hello.<domain>` shows "It works" with a valid certificate in a browser, and the Hosters page shows it online and pinned. Here only `127.0.0.1` with a `Host` header was possible.
- **`yard` CLI on real machines (139).** On macOS: `yard login --api <real API>` opens the browser, the key lands in Keychain Access under "yard-cli" (not in `~/.config/yard/credentials.json`), `yard logout` removes it. On a Linux desktop the same with `secret-tool` (GNOME Keyring), and on a server without a desktop session the 0600 file. On Windows (the file store). `yard workspace shell <ws>` in a real terminal: colours, resizing the window, Ctrl-C to the shell, `exit` returns to the local prompt. None of these exist here (no keychain, no TTY).
- **The Feedback button in a browser (138).** Capture the workspace header and the organization page at both sizes with the button (`bun run capture --stack --target workspace` and the organization page), open the dialog on a phone, send one of each kind and see it on `/admin/feedback` with the page it came from. No browser runs here.
- **Bucket registry and moves with real buckets (132).** With a Cloudflare R2 and an AWS S3 bucket (and a GCS bucket with HMAC keys): add both on `/admin/storage` and in Settings → Storage & git, Test each, make a workspace in each, then move a workspace with a few hundred files from R2 to S3 while someone uploads into it: the move finishes, the upload made during the catch-up is retried and lands, the files open, and the old bucket still has its copy. Check the bucket CORS rule allows the web origin for both. Only in-memory buckets were available here.
- **Admin panel in a browser (137).** `bun run capture --stack --target admin-claim,admin-overview,admin-users,admin-usage` at both sizes; by hand on a deployed instance: claim `/admin` with the code from `docker compose logs api`, make a second person admin, disable and enable someone, send a test email with a real transport, approve a runner's device change from `/admin/runners`, and check the AI usage after a real agent turn (the token counts come from the CLI's own output). No browser runs here.
- **Direct runner domains (136).** A Linux runner behind Caddy (or a Cloudflare tunnel) at `https://runner-1.<domain>`: `yard runner direct set --listen 127.0.0.1:7443`, restart, set the address in the runner's Settings and check it says "answers as this runner". Open a terminal in Chrome, Firefox and Safari: the terminal shows "direct", the runner log has no `direct_refused`, and the API's log shows no `/ws/terminals` for it. Stop the proxy: the terminal reconnects through the API within seconds. Also with `--listen 0.0.0.0:443 --cert … --key …` and a real certificate. Not possible here: no domain, no certificate, no browser.
- **Device pinning on real machines (135).** On a Mac and a Windows PC: `yard runner up …`, then check the runner shows "pinned" with the right hostname, and that the machine-id fixtures (`apps/runner/src/__fixtures__/device/ioreg.txt`, `reg-query.txt`, written from the documented formats) match `ioreg -rd1 -c IOPlatformExpertDevice` and `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid`; replace them if not. Copy a Linux runner's data directory to a second machine and start it: the Runners page shows the change, Approve makes it live without a restart. With `deploy/runner-compose.yml`, `docker compose up -d --force-recreate` must not show a device change. This sandbox has no `/etc/machine-id`, no macOS or Windows and no Docker. (The Windows fixture is settled — see the round of 2026-10-04; `ioreg.txt` and the rest of this entry are not.)
- **API key pages (134).** `bun run capture --stack --target account-api-keys,account-api-key-new,org-settings-api-keys` at both sizes, and by hand: create a key, copy it, `curl -H "Authorization: Bearer <key>" <api>/v1/auth/me`, rotate with a grace period, revoke; open the `/cli/login?code=…` link `yard login` prints (phase of step 139) and confirm. No browser runs in the development environment.
- **Postmark (133).** With a real Postmark server: `EMAIL_TRANSPORT=postmark`, `POSTMARK_SERVER_TOKEN`, `EMAIL_FROM` set to a verified sender signature; sign up with a new address and invite someone. Check the code and the link arrive, and that Postmark's Activity shows the messages on the transactional stream with the tags `verify` / `invite` and no open or link tracking (the invite link must be the app's own address, not a tracking redirect). Send to `hardbounce@bounce-testing.postmarkapp.com` and check the API logs `email_failed` without failing the invite.
- **Docs in a browser and in the web image (131).** `bun run build:web && bun run capture --target docs,docs-page,docs-api,docs-tutorial` at both sizes: the sidebar beside the page on a desktop and the Docs disclosure on a phone, no sideways scrolling on `/docs/api` (long paths and tables) or in the code blocks. Try each demo: on `/docs/tutorials/canvas-basics` click, Shift-click, Group (and `⌘/Ctrl+G` with the demo focused), `H` and drag, Reset; on `/docs/tutorials/first-project` Start working until Done, then Push changes → Open PRs → → Merge PRs → Close project; on `/docs/tutorials/pointing-agents` toggle blocks and pins and send. Open `/docs` with scripts off: the pages and the menu still work. `docker build -f apps/web/Dockerfile -t yard-web .` and open `/docs/features/canvas` in the container (Caddy's `try_files` serves the prerendered page). No browser or Docker here. (The container half is settled: see the round of 2026-10-04. The browser half is not.)
- **Legal pages in a browser and in the web image (143).** `bun run build:web && bun run capture --target terms,privacy` and compare with `main` (the markup is identical, so the pictures should be too); open `/terms#agents` and `/legal/privacy`. `docker build -f apps/web/Dockerfile -t yard-web .` and check `/terms` in the container (the container half is settled: see the round of 2026-10-04).

### Earlier rounds

- **Per-person chats with real agents (114).** Two people with real Claude accounts in one project: one drafts the spec, the other answers the agent's question from the first one's chat ("Start my chat"); check the new chat's agent picks the work up from the quoted messages, and that a GitHub App webhook for a merged pull request marks the project's PR merged without anyone opening it. Not covered: a canvas upload whose tab closes between the bucket upload and its completion still leaves an "uploading" block, and a link block's preview is still written by the browser that asked for it (both need canvas-side changes).

- **Conflicts with real agents (115).** Let a real agent (Claude, Codex) edit a note while someone types in it, and ask it to resolve a text conflict ("Ask the agent"): check its proposal lands in the review, that a project's agent editing a linked image is reviewed side by side, and that older projects (linked before bases were kept) still take their notes back as before.

- **Pages in link blocks on real sites and browsers (112).** Show page on a
  few real sites over https (a docs site, YouTube, Figma, GitHub, Google
  Docs) in Chrome, Firefox and Safari: those that allow frames load and take
  the pointer only once the block is selected; GitHub and Google refuse and
  show the notice (their headers were read by the preview); a site that only
  refuses for some user agents or behind a redirect may still show the
  browser's own "refused to connect" page, which cannot be detected from the
  app. Verified instead: local fixture pages in headless Chromium, and the
  header rules in `frameableBy`'s tests. There is no light theme in the app
  yet, so the dark documents were checked in the one theme there is; the
  light paper values are kept in `.paper-light`.

- **Agent sign-ins on a real Mac runner (110).** A real Claude Code sign-in on a Mac runner where the laptop sleeps between opening the URL and pasting the code, and a Claude turn that starts after the access token expired (about 8 h idle) while a second chat starts at the same time; both should finish without "needs signing in again". The e2e for a refused "Send it now" could not run here: the journey stops earlier while the chat round's per-person chats are in progress.

- **`yard runner service` on real macOS and Linux machines (111).** The
  fixtures of `launchctl print` and `systemctl show` were written from the
  documented formats, not captured: this sandbox has neither tool. On a Mac
  (LaunchAgent, and as root a LaunchDaemon) and a Linux box (user unit with
  lingering, and a system unit) check `yard runner service status` (pid,
  since, link, log lines), `stop` / `start` / `restart`, `logs -f`, that
  `yard runner start` in a terminal says the service already runs, that a
  service started while a terminal runner runs waits and takes over, and
  that a revoked token stops the service instead of restarting it; replace
  the fixtures with the real output if it differs.

- **The `~/workspace` box layout and the `yard` CLI on real machines (109).**
  Update a Docker runner to 0.5.0 and check that its boxes are recreated, a
  terminal opens in `~/workspace`, `ls ~` shows only `workspace` and the
  dotfiles, and the workspace's files and history are untouched. Install a
  runner with the one-line installer on Linux and macOS (`yard` on the PATH,
  `yard-runner` linked to it, the service runs `yard runner start`) and with
  the compose file. Verified instead: the `docker run` arguments in
  `box/docker.test.ts`, the process driver in the runner's tests, and the
  archive contents from `scripts/build-runner.ts`.

- **Dragging files from the sidebar, and PDF previews, in real browsers (107).**
  Drag a row of the sidebar's Files onto the canvas in Firefox, Safari and on
  a phone (long press, then drag; the sidebar closes on a narrow screen), and
  open a PDF block in Chrome, Firefox and Safari. Verified instead: the drag
  with Playwright's mouse in headless Chromium, and that the PDF block's
  viewer frame gets a `blob:` URL (headless Chromium has no PDF viewer).

- **Passkeys and authenticator apps on real devices (105).** Add a passkey
  with Touch ID / Windows Hello / a phone, and set up the authenticator app
  by scanning the QR code with a real app (1Password, Google Authenticator).
  Verified instead: both with Chromium's virtual authenticator and codes
  computed by the test as an app would.

These could not be exercised in the development environment (no Docker, no
root, no real bucket). Each lists what was verified instead.

- **Box image and Docker driver (29).** The image half is done: see the round
  of 2026-10-04. What is left is the driver against a real daemon, which
  wants a POSIX host — `DockerDriver.ensure` / `exec` / `stop` through a
  workspace box, with the uid, the dropped capabilities, the pids limit and
  the `/etc/passwd` mount checked from inside it. Verified instead: the exact
  `docker run` / `docker exec` arguments (`apps/runner/src/box/docker.test.ts`)
  and every runner feature through the process driver.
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
- **Virtual display and GPU (65, 66).** The display, the GPU arguments and
  `nvidia-smi` in a box are done: see the round of 2026-10-04. What is left
  needs a native Linux host with `nvidia-container-toolkit`, where the
  NVIDIA OpenGL driver and `/dev/dri` reach the container: switch "Use the
  runner's GPU" on in workspace settings and run `vglrun -d egl glxinfo -B`
  in a container terminal, expecting the card in `OpenGL renderer string`
  rather than llvmpipe. Also still open: the same from a *container
  terminal in the app* rather than `docker run`, which wants a runner on a
  POSIX host.
- **Deployment files (73).** Done on a Docker host: see the round of
  2026-10-04. What is left is the same behind a real TLS proxy on a public
  host, which is also where the `Secure` cookie and `COOKIE_DOMAIN` can be
  checked properly.
- **History remote (71, 105).** With a GitHub repository as a workspace's
  history remote (Workspace settings → General) and the App installed on its owner, save a
  canvas and look for the `yard/<workspace>` branch. Verified instead:
  the push to a local bare repository, and the URL rules.
- **Limits, usage and processes on a Docker runner (step above).** Set a
  CPU and a memory limit in Settings → Resources, open a terminal and check
  `nproc`/`cat /sys/fs/cgroup/memory.max` after the container restarts;
  watch the usage meters move; start `sleep 600` and end it from
  Settings → Processes; press "Stop all". Verified instead: the `docker run`
  arguments, that a container made with other settings is replaced rather
  than restarted, the parsers against real captured output (done in the
  round of 2026-10-04: the samples in `apps/runner/src/usage.test.ts` now
  come from Docker 29 and from `nvidia-smi` on an RTX 2080 SUPER), and the
  whole path on a runner without containers.
- **Terminal resize on macOS Docker Desktop (step above).** With the 0.3.0
  runner on a Mac: open a terminal in the app, resize the panel several
  times, leave it idle; the runner must stay online and `stty size` in the
  terminal must follow the panel. Verified instead: resizing through the
  in-box write with the process driver, and the cause by reading (a FIFO on
  a directory shared between macOS and the Docker VM never connects).
- **Agent accounts by API key.** Add a real Anthropic, OpenAI or Cursor key
  under Account → Agents and send one chat message with it. Verified
  instead: the account, sealing and hand-over to the turn, and that each
  adapter sets the variable its CLI documents (`ANTHROPIC_API_KEY`,
  `CODEX_API_KEY`/`OPENAI_API_KEY`, `CURSOR_API_KEY`); no turn was run with
  a real key.
- **Email delivery.** Set `EMAIL_TRANSPORT=smtp` (with `SMTP_URL`,
  `EMAIL_FROM`) or `resend` (with `RESEND_API_KEY`, `EMAIL_FROM`), sign up
  with a new address and check the code arrives; invite someone and check
  the link does. Verified instead: the Resend request and its failure path
  against a stand-in, and that a transport without its settings stops the
  API at boot. No real SMTP server or Resend account was available here.
- **One browser test hung twice (67, 68).** In about fifteen full runs of
  `bun run e2e` on a heavily loaded machine, `e2e/workspace.test.ts` twice
  stopped with the page no longer answering (once on Save to history, once
  on a reload). It did not happen in the last five runs and could not be
  reproduced on its own. If it happens again, the harness writes the stuck
  page's JavaScript stack to `test-results/e2e-failures/*.hung.txt`, which says
  whether the app or the browser stalled.
