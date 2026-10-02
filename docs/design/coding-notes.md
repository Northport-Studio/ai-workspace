# Coding notes from the design

Behaviour the prototype encodes, and what the build does with it.

## Adopted as-is

| Note from the prototype | Where it lands |
| --- | --- |
| Container branch is `ctr/<slug>`; slug is the lowercased title, non-alphanumerics → `-`, max 28 chars | `packages/shared/src/slug.ts`, runner worktree creation |
| Container title = first sentence of the instructions, max 42 chars | API container creation |
| Container statuses `creating → draft → ready → done`, shown as WRITING SPEC / DRAFT / WORKING / DONE; header stages Explore / Draft / Working / Done | `container.status` enum, `StageTracker` |
| Stop returns the container to `draft` | container stage machine |
| Done bar steps: Push changes → Open PRs → Merge PRs → Delete container | Done flow |
| Workspace files: `canvas/`, `uploads/`, `contexts/`, `.horus/` | runner filesystem layout |
| Terminal prompt `~/workspace $` for the workspace and `~/<slug> $` for a container | terminal prompts and working directories |
| Autosave 20 s after the last edit; manual Save takes an optional message; history lists commits with Revert | runner commit batching, footer popovers |
| Linking a block to a container keeps it on the workspace canvas; dropping onto a context **moves** it (with a confirm) | canvas drop handling |
| A chat-log block is created next to the container when the container is created, and survives its deletion | container creation |
| Container canvas edits are local (`LOCAL EDIT`) until "Sync to workspace"; Discard drops them | container canvas |
| Chat context: selected blocks on the workspace, selected cards in a container; with nothing selected the whole workspace/container is the context | chat context builder |
| Worktrees can be `new worktree` or `read-only` per repo in Create spec | `container_repo.mode` |
| Highlights are `dir`, `file` or `lines` with an optional note; they set priority and never restrict | canvas model, agent prompt |
| Runner kinds `OFFICIAL`, `OFFICIAL · PRO`, `ORG`; offline runners cannot be picked; workspaces on an offline runner are read-only | runner registry, workspace cards |
| A workspace can move to another runner ("copies files from persistent storage… containers restart") | workspace settings |
| Retention choices 30 / 90 / 365 days or forever | `org.retention_days` (0 = forever) |
| Storage providers R2, S3, GCS; optional "workspace history remote" to push every workspace commit | `org_storage`, `org.history_remote` |
| Share roles Owner / Editor / Viewer; "Anyone in <org>": can view / can edit / no access | workspace sharing |
| Keys: `V` select, `H` hand, `Esc` clears selection and closes Expand, middle mouse pans | canvas gestures |
| Sidebars 250 / 340px resizable 180–520; spec pane 460px resizable 280–900 | layout state |
| Contexts can be reused from other workspaces ("Billing rules · from Billing workspace") | context import |
| The Repo setup block lists org repos not yet on the canvas and can create a new GitHub repo | repo attach flow |

## Deliberate differences

| Prototype | Build | Why |
| --- | --- | --- |
| Sign in with GitHub / Google / emailed link | Email + password, with an emailed 6-digit verification code (logged to the console for now) | Product decision; the layout is kept |
| Container path shown as `/containers/<slug>` | `~/<slug>` | Each workspace is a POSIX user whose home is the workspace; a container is a directory in it |
| Integrations step (Luma, Figma, Linear) | Omitted | Out of scope; listed in the roadmap |
| Model list (Opus, Sonnet, GPT, GLM) with org keys | Agent + model picked from the CLIs the user has signed in to (Claude Code, Codex, Cursor) | Agents run as CLIs inside containers with per-user accounts |
| Notes are a flat list of text rows | Rich-text document with nested headings, lists and to-dos, edited collaboratively | Product summary asks for nesting and live collaboration |
| Files tab is a plain textarea on paper | Monaco editor with a file tree, on the same paper-toned pane | Syntax highlighting and real editing |
| Spec "locks" on Start working | Spec stays editable; the agent is told when it changes | Collaborative refinement continues during work |
| Container canvas is a column of small `KIND · LINKED` cards | The same full canvas as the workspace, on the container's own document: blocks can be edited, moved and added, with `LOCAL EDIT` until synced back | The summary asks for content that is edited inside a container and synced back on request; read-only cards could not do that |
| No zoom control, notifications or screenshot button | Zoom / Fit control on the canvas, a notifications bell in the header, a Screenshot button in containers | Needed by features the prototype does not cover |
| Home / Auth copy ("approve line by line", tags) | Rewritten for canvas → spec → container → PRs | The prototype flags this copy as outdated |

## Not built yet (roadmap)

Luma, Figma and Linear integrations; approving each AI change to the spec;
multiple chat tabs; dictation; comments; billing for the PRO runner tier;
hosted "apps" for worktrees.
