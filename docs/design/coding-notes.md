# Coding notes from the design

Behaviour the first design prototypes (now removed) encoded, and what the build does with it. The visual
rules are in [README.md](README.md); this page is about behaviour only.

## Adopted as-is

| Note from the prototype | Where it lands |
| --- | --- |
| Project branch is `<slug>`, unprefixed (`<slug>-project` for a reserved name like `main`; `ctr/<slug>` for projects made before); slug is the lowercased title, non-alphanumerics → `-`, max 28 chars | `packages/shared/src/slug.ts`, runner worktree creation |
| Project title = first sentence of the instructions, max 42 chars | API container creation |
| Project statuses `creating → draft → ready → done`, shown as WRITING SPEC / DRAFT / WORKING / DONE in the sidebar row (the header shows no stages). The label also follows `agentState`: NEEDS INPUT while the agent asks, ERROR when a run failed, STOPPED when it stopped short, SETUP FAILED when creating failed; WORKING only while the agent runs | `container.status` and `container.agentState`, `containerStatusInfo` (`packages/shared/ui/app/container-status.ts`), read by `SidebarContainerRow`, `ContainerToolbar`, `ContainerBox` and Settings → Projects |
| Stop returns the project to `draft` | container stage machine |
| Done bar steps: Push changes → Open PRs → Merge PRs → Delete project | Done flow |
| Workspace files: `canvas/`, `uploads/`, `contexts/`, `.yard/` | runner filesystem layout |
| Terminal prompt `~/workspace $` for the workspace and `~/<slug> $` for a project | terminal prompts and working directories |
| Autosave 20 s after the last edit; manual Save takes an optional message; history lists commits with Revert | runner commit batching, footer popovers |
| Linking a block to a project keeps it on the workspace canvas; dropping onto a group **moves** it (with a confirm), and dragging it out again asks too | canvas drop handling |
| A chat-log block is created next to the project when the project is created, and survives its deletion | container creation |
| Project canvas edits are local (`LOCAL EDIT`) until "Sync to workspace"; Discard drops them | container canvas |
| Chat context: selected blocks on the workspace, selected cards in a project; with nothing selected nothing is the context on the workspace (unless the account reads the whole workspace), and everything linked to it in a project | chat context builder |
| Worktrees can be `new worktree` or `read-only` per repo in Create spec | `container_repo.mode` |
| Highlights are `dir`, `file` or `lines` with an optional note; they set priority and never restrict | canvas model, agent prompt |
| Runner kinds `OFFICIAL`, `OFFICIAL · PRO`, `ORG`; offline runners cannot be picked; workspaces on an offline runner are read-only | runner registry, workspace cards |
| A workspace can move to another runner ("copies files from persistent storage… containers restart") | workspace settings |
| Retention choices 30 / 90 / 365 days or forever | `org.retention_days` (0 = forever) |
| Storage providers R2, S3, GCS; optional "workspace history remote" to push every workspace commit | `org_storage`, `org.history_remote` |
| Share roles Owner / Editor / Viewer; "Anyone in <org>": can view / can edit / no access | workspace sharing |
| Keys: `V` select, `H` hand, `Esc` clears selection and closes Expand, middle mouse pans | canvas gestures |
| Sidebars 250 / 340px resizable 180–520; spec pane 460px resizable 280–900 | layout state |
| Groups (block type `context`) can be reused from other workspaces ("Billing rules · from Billing workspace") | context import |
| The Repo setup block lists org repos not yet on the canvas and can create a new GitHub repo | repo attach flow |

## Deliberate differences

| Prototype | Build | Why |
| --- | --- | --- |
| The thing a person creates per task is called a "container" | Called a **project** in everything a person reads; code, routes and the API keep `container` | "Container" also means the Docker box it runs in |
| Sign in with GitHub / Google / emailed link | Email + password, with an emailed 6-digit verification code (logged to the console for now) | Product decision; the layout is kept |
| Project path shown as `/containers/<slug>` | `~/<slug>` | Each workspace is a POSIX user whose home is the workspace; a project is a directory in it |
| Integrations step (Luma, Figma, Linear) | Omitted | Out of scope; listed in the roadmap |
| Model list (Opus, Sonnet, GPT, GLM) with org keys | Agent + model picked from the CLIs the user has signed in to (Claude Code, Codex, Cursor) | Agents run as CLIs inside containers with per-user accounts |
| Notes are a flat list of text rows | Rich-text document with nested headings, lists and to-dos, edited collaboratively | Product summary asks for nesting and live collaboration |
| Files tab is a plain textarea on paper | Monaco editor with a file tree, on the same paper-toned pane | Syntax highlighting and real editing |
| Spec "locks" on Start working | Spec stays editable; the agent is told when it changes | Collaborative refinement continues during work |
| Project canvas is a column of small `KIND · LINKED` cards | The same full canvas as the workspace, on the project's own document: blocks can be edited, moved and added, with `LOCAL EDIT` until synced back | The summary asks for content that is edited inside a project and synced back on request; read-only cards could not do that |
| No zoom control, notifications or screenshot button | Zoom / Fit control on the canvas, a notifications bell in the header, Take a screenshot… in a project's menu | Needed by features the prototype does not cover |
| Home / Auth copy ("approve line by line", tags) | Rewritten for canvas → spec → project → PRs | The prototype flags this copy as outdated |

## Adding a component to the design system

Export it from `packages/shared/ui`, add its name to the section's
`*.covers.ts`, then add a story in `apps/web/src/lib/catalog/stories/` (see
[Stories in the README](README.md#stories)). A component that cannot be
driven by props gets its state exposed as props with defaults, so production
behaviour is unchanged; fixtures go in `apps/web/src/lib/catalog/*-demo.ts`.

## Not built yet (roadmap)

Luma, Figma and Linear integrations; approving each AI change to the spec;
multiple chat tabs; dictation; comments; billing for the PRO runner tier;
hosted "apps" for worktrees.

## Overlays in the viewer

The design-system preview frame is marked `data-portal-root`. `Modal` and `Drawer` portal into the nearest such frame (and size themselves to it) instead of `document.body`, so an overlay story stays inside the preview. Anchored panels (`Menu`, `Popover`) still go to the body next to their button. Outside the viewer nothing carries the attribute, so production behaviour is unchanged. `bun run check:overlay-contained` opens each overlay story from its control and checks it stays in the frame and closes with Escape.
