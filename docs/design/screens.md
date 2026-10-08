# Screens and states

Each section names the reference prototype, the states to build, and the
components (from `packages/shared/ui`) it is made of.

The prototypes say "container" for the thing a person creates per task. The
app says **project**, and so does this page; component names keep
`Container`.

## Home — `reference/yard-home.dc.html`

A short pitch built around the demo video, in this order (copy in
`apps/web/src/lib/marketing/content.ts`). No caps eyebrows or pills above
headings. The page goes beyond the reference: a centered hero over an
abstract backdrop (accent aurora, a fading 56px line grid, grain), all mixed
from tokens in the page's `<style>`.

- Top bar: logo mark (15px ring) + "Yard", nav links (Demo, How it works,
  Security, FAQ, Docs), Sign in, **Early access**.
- Hero, centered: headline (up to 76px, fg → fg-3 vertical gradient), 19px
  lead, two CTAs (light primary "Request early access →", outline "▷ Watch
  the demo"), and a green-dot line saying it is early access.
- `#demo` — the video in an 18px-radius frame with an accent hairline at the
  top and a violet glow under it. Until `DEMO_VIDEO.url` is set, the canvas
  scene (`ProductScene`, dimmed and blurred) stands in, with a white play
  disc and "Demo video coming soon" over it.
- `#how` — the four steps the video walks through: 36px heading, a lead,
  four columns (two on tablets, one on phones), each with a top rule, a mono
  `01`–`04`, a title and a body.
- `#problem` — 48px statement, then two cards side by side: "Today" (plain
  surface, dashes) and "With Yard" (accent glow, checks).
- `#security` — six trust claims as a bento grid (wide / narrow, narrow /
  wide, wide / narrow on large screens), each with an icon tile and a link to
  its docs page.
- `#faq` — heading left, accordion of `<details>` right (a plus turns into
  ×).
- `#join` — a rounded panel with its own glow and grid: closing line, the
  early-access note and the button again; footer.
- Components: `Button`, `Icon`, `Logo`, `MarketingNav`.

## Auth — `reference/yard-auth.dc.html`

- **Sign in / Sign up**: centered 380px column, 28px title, stacked full-width
  controls with 10px radius. The prototype shows OAuth and magic-link buttons;
  the app uses the same layout with email + password fields (see coding notes).
- **Verify email**: same column, 6-digit code field.
- **Sign up during early access**: the same form titled and submitted as
  **Request early access**, with a line that we let people in a few at a
  time (not when coming from an organization invite).
- **Early access** (`/early-access`): same column; "You're on the early
  access list", the address the "You're in" email goes to, a note that an
  invite skips the wait, a full-width **Check again**, then Account settings
  and Sign out.
- **Set up your org** (5 steps): left step list (22px numbered dots, active row
  tinted), right card with step content and a Back / Continue footer.
  1. Organization: name + URL slug with `useyard.app/` prefix.
  2. GitHub: installed-app row, repo checklist.
  3. Storage & history: three provider cards, bucket field, optional history remote.
  4. Models: radio rows for the default model. (Integrations toggles are out of scope.)
  5. Invite team: email + Add, list with role.
- Components: `TextField`, `Button`, `StepList`, `OptionCard`, `RadioRow`,
  `Checkbox`, `Toggle`.

## Org — `reference/yard-org.dc.html`

- **Sidebar** (240px): org switcher button with coloured initial, dropdown
  menu (orgs with check, "+ New organization"), nav rows with counts
  (Workspaces, Runners, Settings), current user at the bottom.
- **Workspaces**: title + description, **+ New workspace**, card grid
  (min 300px). Card: title, runner state pill (`online` green / `read-only`
  amber), `runner · name` in mono, counts (blocks, repos, projects, "agent
  working" in violet), updated time. Read-only cards at 75% opacity.
- **Runners**: list rows with status dot, mono name, kind badge (`OFFICIAL`
  violet, `ORG` grey), spec line, workspace count, state. **+ Register runner**.
- **Settings**: left sub-nav (General, Members, Repositories, Models,
  Storage & git) and rows of label / description / value. Storage panel:
  provider segmented buttons (R2, S3, GCS), bucket field, retention select
  (30 days, 90 days, 1 year, Forever).
- **New workspace dialog** (560px): name field, "WHICH RUNNER?" radio rows
  (offline runners disabled at 50%), helper text, Cancel / Create workspace.
- Components: `OrgSwitcher`, `NavRow`, `WorkspaceCard`, `RunnerRow`,
  `SettingRow`, `Modal`, `OptionRow`, `Select`.

## Workspace — `reference/yard-workspace.dc.html`

### Frame

- **Header** (50px): sidebar toggle `[`, org link, workspace name, runner
  pill, optional `/ project title`, presence avatars, Share, settings ⚙,
  chat toggle `]`. A project's stage shows in its sidebar row, not here.
  The app ends the header with the signed-in person's avatar (the account
  menu) instead of the ⚙, which became a "Settings" row at the foot of the
  left sidebar; ⌘K / Ctrl+K opens a command palette over the frame.
- **Left sidebar**: workspace row (violet initial tile, "Workspace canvas ·
  N blocks"), `PROJECTS · N` label, project rows (agent dot with halo,
  title, three progress segments, status in mono, `+adds −dels`), empty hint.
- **Right sidebar**: "Chat" + scope pill, message list (user bubbles right,
  agent text plain, log lines in mono with time), context chips row, composer
  with model pill and Send.
- **Footer** (32px, mono): `● hash · main ▾` (history popover with Revert),
  `● N unsaved` (save popover with message field), Git, Terminal,
  "Persisted to R2 · runner online".
- **Bottom panel** (230px): tabs + close; Terminal (one tab per project plus
  `workspace`) or Git (worktree rows with Open PR / View diff).
- Components: `AppHeader`, `PresenceStack`, `SidebarWorkspaceRow`,
  `SidebarContainerRow`, `ChatMessage`, `ContextChip`, `Composer`, `FooterBar`,
  `HistoryPopover`, `SavePopover`, `BottomPanel`, `ResizeHandle`.

### Canvas

- Dotted background, pan offset, marquee selection rectangle.
- Mode switch top-left: Select `V` / Hand `H`.
- Toolbar bottom-left: **+ Block**, Upload, Link, Repo, Group (the reference
  calls it Context; the block type in code is still `context`).
- Selection bar bottom-centre, on the workspace canvas only (a project's
  canvas has none): `SELECTION · N BLOCKS`, titles, **Work →**,
  **Create spec →**.
- Selected block: 2px violet ring; a floating action bar above a single
  selection (Expand / Ask AI / Link to project ▾ / Delete; on a project's
  canvas "Take into workspace" for a block made there). Badge
  `IN N PROJECT(S)` on linked blocks: a button that lists those projects,
  with "Unlink from …".
- Connector lines: solid violet from repo to its file blocks.
- Runner offline (or the connection lagging): a red pill with a spinner,
  "Runner offline · read-only", top centre of the canvas; the pointer is
  `not-allowed` over the canvas and its blocks.
- Block types:
  - **Note** — paper card, `NOTE · AUTHOR` label, headings, paragraphs,
    bullets, to-dos.
  - **Image** — dark card, preview area, filename in mono.
  - **Link** — `LINK` label, title, URL in mono.
  - **Repo** — `REPO` badge, name, "main · read-only on the workspace",
    highlight and worktree counts, "Explore & extract files ⤢".
  - **File** — violet-bordered, `FILE · RO` badge, path, first lines of code,
    "from repo".
  - **Group** (`context`) — dashed violet frame, `GROUP` badge, title, count,
    item grid, "Drop blocks here to group them". A group inside a group is one
    tile.
  - **Project** — not a block. The prototype draws a solid violet frame
    (`PROJECT` badge, title, status pill, agent line, `+/−`, worktree count,
    linked-block grid, spec progress line, "drop to link"); the app lists
    projects in the sidebar only, and a block is linked from its action bar or
    by dropping it on the project's row there. `ContainerBox` remains as the
    card the marketing page shows.
  - **Chat log** — `CHAT LOG` badge, project title, message count, last lines.
  - **Setup** — dashed frame for adding a repo: option rows plus a
    "create new" field. Older canvases only: the Repo button opens a menu, and
    the Group tool makes an empty group named in place (a group is a grouping
    of blocks on one canvas, not something shared between workspaces).
  - **Repo** — the branch is a small dropdown (`BranchPicker`): "main ▾ ·
    read-only here; edit it in a project".
- Components: `Canvas`, `BlockFrame`, `NoteBlock`, `ImageBlock`, `LinkBlock`,
  `RepoBlock`, `FileBlock`, `ContextBox`, `ContainerBox`, `ChatLogBlock`,
  `SetupBlock`, `EdgeLayer`, `CanvasToolbar`, `SelectionBar`, `ModeSwitch`.

### Expand overlay (inset 20px inside the canvas)

- Header: kind badge, title, Collapse.
- **Note**: paper page, 680px column, larger type, "+ Text / Heading / List / To-do".
- **Image**: zoom − / % / +.
- **File**: full code.
- **Repo explorer**: three columns — tree with highlight stars and Extract;
  code with clickable line numbers, range + note + "Highlight lines/file";
  highlights list with editable notes and the hint "Highlights set priority.
  The agent can still read the whole repo."

### Project view

- Toolbar: ← Workspace, `PROJECT` badge, title, status pill, agent line,
  tabs (Canvas + spec / Files / Git), `+/−`, worktree pills
  (`repo @ ctr/slug`), Terminal.
- **Canvas + spec**: project canvas on the left (cards with kind, editable
  title and text, `LOCAL EDIT` badge; "N block(s) edited only in this
  project" bar with Discard / Sync to workspace), resize handle, paper spec
  pane on the right.
- **Spec pane states**:
  - creating — "Writing spec.md…" with skeleton lines.
  - draft — document + dark bar "Start working · locks spec.md…" with
    Discard / **Start working →**.
  - working — criteria progress bar, dark **Agent plan** card (steps with
    ✓ / spinner / ○ and a kind tag), bar with spinner, step text and **Stop**.
  - done — green bar: Push changes, **Open PRs →**, then Merge PRs, then
    View merged PRs + Delete project.
- **Files**: paper tree (210px) with `A` / `M` badges, path bar, editor.
- **Git**: one card per worktree — repo, branch, `+/−`, action button,
  commit list, dark diff block.

### Dialogs

- **Create spec** (600px): rich-text toolbar (B, I, List, @ Block, Attach)
  over the instructions field, attachment chips, "CONTEXT FROM SELECTION"
  chips, "WORKTREES" checklist with `new worktree` / `read-only`.
- **Share** (520px): invite field, member rows with role select
  (Owner / Editor / Viewer), "Anyone in <org>" access select, Copy link, Done.
- **Workspace settings** (880×620; the whole window on a phone): a tab rail
  on the left (a scrolling tab strip on a phone), the open tab in the address
  (`?settings=<tab>`), one footer button (Done, or Save when something
  changed). Tabs: **General** (name, default model, "Delete project worktrees
  when done" toggle, the Automation toggles, Archive), **Runner** (runner card with state and version,
  runner select with move note, GPU toggle), **Resources** (stat tiles with
  sparklines, a meter row per container, storage as a stacked bar, CPU and
  memory limits), **Processes** (container select, process table with Kill),
  **Projects** (open projects with Stop agent / Close, closed projects with
  Reopen / Delete forever, Delete all), **Access** (who can open it, Open
  Share). Not in the prototype beyond the General and Runner fields.
- **Confirm** (460px): title, body, Cancel + coloured action.
- **Toast**: light pill, bottom center, 2.6 s.

## Screens not in the prototype (built to the same system)

Sign up, verify email, accept invite, account (profile, GitHub connection,
agent accounts with the paste-code login), register-runner dialog, org
settings for members/invites/GitHub/models, notifications menu, runner-offline
read-only banner, `/design-system`.
