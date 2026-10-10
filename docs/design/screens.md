# Screens and states

Each section names the states to build and the components (from
`packages/shared/ui`) it is made of. The principles in [README.md](README.md)
apply to every screen.

The app says **project** for the thing a person creates per task, and
**board** for the workspace's shared surface; component names keep
`Container` and `Canvas`.

## Marketing (`/`)

One column, at most 1080px wide, 18px text.

- Header: logo, Docs, Security; Sign in and the one primary action, "Join
  early access". It scrolls with the page; no blur.
- Hero: one sentence that says what Yard is (`text-display`, normal
  tracking), one supporting sentence, "Join early access" and "Read the docs".
  Under them a real screenshot of the board with the chat floating, in the
  page's theme (`Shot`, images from `bun run capture -- --marketing`).
- How it works: four short sections, each a heading and a paragraph beside a
  real screenshot (board, spec, progress, git). No numbers, no step row.
- Security: a definition list, one sentence and a doc link per item.
- FAQ: `<details>` with 44px summary rows and a disclosure icon.
- Footer: Docs, Privacy, Terms, Sign in, and the theme switch.
- Legal pages use the docs article styles (`lib/docs/prose.css`).

## Docs (`/docs`)

- Header: logo with "Docs", the search field (`/` opens it; the shared
  `CommandPalette` over an index built with the site), API reference,
  Website, Sign in.
- Three columns: the sidebar (Start, Tutorials, How-to grouped by task,
  Reference, Install; the current page filled and `aria-current`), the
  article (72ch, 18px), and "On this page" on wide screens. Below that the
  list is a disclosure above the article; on a phone the sidebar is behind a
  labelled "Menu".
- Code blocks have a language head and a "Copy" button; admonitions are a
  bordered block with their word; Previous and Next without arrows.
- API reference: methods as word tags, tables that scroll by keyboard too.

## Auth and setup

- `AuthShell`: the logo and a centred 400px column on `--bg`. Sign-in actions
  are full-width 44px buttons.
- Setup wizard: "Step 2 of 5: Connect GitHub" as the page heading, Back and
  Continue buttons.

## The top bar (organisation and workspace pages)

`TopNav` with `NavMenu`s, the same layout on every page:

- Left: the logo, then two switchers, organisation / workspace. On
  organisation pages the second reads "All workspaces" with a count of the
  projects that need you.
- Middle: the level's menus. Organisation pages: Runners, Settings.
  Workspace pages: Board, Projects, Files. The one you are in has an orange
  underline and `aria-current`.
- Right: Search (⌘K, the command palette), Notifications, the account menu
  (Account settings, Appearance, Sign out). Workspace pages add who is here,
  Feedback, Workspace settings and Share.
- Every menu: a search field (`/`), cards for the items as filled tiles
  (status, one line of detail, the current one darker with "Open"), a side
  column of actions and one sentence on what the menu is for. Opens on click,
  Enter or Space; arrow keys move; Escape closes and returns focus. One open
  at a time.
- On a phone the menus fold into one "Menu" button; Search moves into it.

## Organisation home (`/{org}`)

One column up to 880px, no sidebar.

- `PageHeader`: "Workspaces", a sentence with the counts, "Create workspace".
- "Needs you" (only when non-empty): projects waiting for an answer or a
  review, each row starting with a verb, its `Status` and an Answer or
  Review button.
- "All workspaces": a table of name (with its repositories), runner,
  projects written out, one `Status`, last edited.
- Empty: two sentences on what a workspace is, and "Create workspace" (or
  "Connect a runner" when none is online).
- "Archived" in a disclosure; the runners online at the foot.

## Settings, account, admin, runners

`PageHeader` (title, one sentence, actions on the right), single-column forms
up to 640px, tables with 14px cells, 44px rows and sentence-case headers.
Account → Appearance: Theme (System, Light, Dark) and Text size (Default,
Large), kept per browser.

## Workspace

- The top bar, then one toolbar row: Select and Hand, Note, Upload, Link,
  More, Undo and Redo, organise and board settings, zoom on the right.
- The board: flat blocks with a 1px border, a kind `Tag`, author and time;
  previews of the content (images, PDFs, CSV sheets as tables, links with
  their picture or quote, code with path and lines, notes in full).
  Repository blocks choose what new projects get: Worktree or Read-only.
  Selection is a 2px focus outline; connectors are 1.5px lines. "N more" on
  an edge pans to blocks past it.
- Board tabs along the bottom: one per board, the open one with an orange line
  on top and its block count, a lock on private boards, "+" and "Find on all
  boards".
- The selection bar floats at the bottom: what is selected in a sentence,
  "Start work without a spec" and "Write spec" (primary). It stays clear of
  the chat and the projects panel.
- The projects panel floats over the board's left edge (beside the page on
  Files and project pages): grouped under Needs you, Ready for review,
  Running, Drafts, with "Find a project" and "Closed projects" at the foot.
  Collapsed it is a rail of status icons (⌘B). Collapsed by default on the
  board and Files, open on project pages.
- The chat is a floating window at the bottom right, open by default, moved
  by its head, resized from its corner; "–" or ⇧⌘J minimise it to a bar that
  says what the agent is doing and takes a message. It never hides the
  focused element.
- Footer: the commit and branch, unsaved changes, Git, Terminal, then the
  runner and "Connected".
- Files: only the workspace folder, with a note that repository files are in
  each project's Files tab.

## Project (`/c/{project}`)

- One page of collapsible sections, built from the list's section
  (`ListSection`) with `ProjectRow` rows, in a 960px column. No canvas and no
  floating or footer action bar anywhere on the page.
- Header: the name (renamed in place), a "Project" tag and one `Status`;
  at the right the links Files, Git, Terminal and Apps, then "More". On a
  phone the links are in "More".
- Spec: title, goal, the first three criteria as read-only checkboxes, what
  is left out ("3 more criteria and a plan in 4 steps.") and "Open the spec";
  `CriteriaProgress` once work started. At the right of the heading, where it
  came from ("From Dev, tab Context"). Its footer is `SpecActionBar` (flat) in
  every state: review (Discard, Start work), working and needs input (Stop),
  stopped (Back to draft, Mark done, Resume) and done (the `doneBar()` ladder,
  with a conflict or open criteria as a card above it). One primary button,
  44px; full width on a phone.
- The opened spec (`?open=spec`): `SpecPanel` along the right of the page (the
  whole page under 960px), the block editor at 18px with a 72ch measure, the
  plan and progress under the text.
- Worktrees: one row per repository: name and branch (mono), changes, the one
  state that needs a look, the pull request, "Git". A read-only one has a
  lock, "Read-only, on main" and "Make writable". "Add a repository" in the
  heading.
- Context: one row per linked block (kind tag, title, "On Dev, tab Context",
  who and when, unlink), then "From Pinned, N items", which unfolds to the
  pinned blocks with "Leave out" / "Include". "Add from a board" in the
  heading.
- Made by this project: the monitors with "Merge N into the workspace", and
  prototypes. Not drawn while there are none.
- A finished project: the same sections read-only, "Finished 2 days ago" as
  its status and "Reopen" as the one primary button in the header.
- Files, Git and Apps are views: "Project page" at the top left of their
  toolbar row leads back.
- Files, Git, conflicts and apps: the same tokens; code in Atkinson
  Hyperlegible Mono at 14px; diffs with +/− signs as well as colour;
  conflicts with "Keep theirs" and "Keep yours".
