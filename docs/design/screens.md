# Screens and states

Each section names the states to build and the components (from
`packages/shared/ui`) it is made of. The principles in [README.md](README.md)
apply to every screen.

The app says **project** for the one thing a person creates, and **doc**,
**upload**, **repository** and **sheet** for the resources a workspace holds. Component
names keep `Container` and `Canvas`.

## Pane screens and their routes

The Pane demo screens (the design-system worktree, and the HTML samples in
[`packages/pane/examples/html`](../../packages/pane/examples/html)) are the visual reference. Each screen id
maps to the route that builds it. Places live at `/:org/:scope/<app>`, where `:scope` is `all` or a project
key (see `apps/web/src/lib/shell/places.ts`). Settings is a page at `/:org/settings/<scope>/<section>`, where
`<scope>` is `you`, `org` or `p/<key>`.

| Pane screen id | Route | Notes |
| --- | --- | --- |
| `foundations`, `components-*`, `hierarchy`, `logo-marks` | `/design-system` | The catalog; stories in `apps/web/src/lib/catalog` |
| `dashboard`, `dashboard-dark` | `/:org/:scope/runs` | The Runs overview |
| `workspace-home` | `/:org/all` | Org home |
| `project` | `/:org/<KEY>` | Project home |
| `workspace-new` | New project, over any place | A dialog, not a route |
| `project-switcher` | `/:org/all/items` | Cross-project items; the scope menu (`⌘P`) is shell chrome |
| `inbox`, `inbox-dark`, `inbox-phone` | `/:org/inbox` | Not scoped |
| `chat` | `/:org/chat` | Not scoped |
| `issues`, `issues-dark`, `issues-phone` | `/:org/:scope/items` | List view |
| `issues-board` | `/:org/:scope/items` | The board view of the same route |
| `docs`, `docs-phone` | `/:org/:scope/docs` | |
| `files`, `files-dark`, `files-grid`, `files-hidden`, `files-raw`, `files-open` | `/:org/:scope/files` | Grid, hidden files, raw and open file are views and states of one route |
| `photos`, `photos-lightbox` | `/:org/:scope/photos` | |
| `code-editor`, `code-editor-dark` | `/:org/:scope/code` | |
| `automations`, `automations-phone` | `/:org/:scope/automations` | |
| `automation-editor` | `/:org/:scope/automations/<id>` | |
| `automation-integrations` | `/:org/automations/integrations` | |
| `apps-hosting` | `/:org/:scope/apps` | |
| (no Pane screen) | `/:org/:scope/prototypes`, `/:org/:scope/canvas`, run detail | Built from the same patterns |
| `settings` | `/:org/settings/you/<section>`, `/:org/settings/org/<section>` | The `.p-settings` page with its own sidebar |
| `settings-repos` | `/:org/settings/p/<KEY>/repos` | An org-wide list at org scope |
| `settings-machines` | `/:org/settings/org/machines` (detail at `…/machines/<id>`) | `?runners`, `/:org/runners` redirect here |
| `site-home`, `site-home-phone`, `site-mega` | `/` | `site-mega` is the header's mega menu |
| `site-home-alt` | `templates/client-website/`, served by Apps hosting | The Northport Studio sample, the "Client website" template's seed (O45) |
| `site-pricing` | `/pricing` | |
| `site-docs` | `/docs`, `/docs/[...slug]` | |

Pages with no Pane screen follow the nearest one: `/signin`, `/signup`, `/verify`, `/early-access`,
`/invite/[token]` and `/cli/login` follow `site-home`'s chrome with a centred card; `/legal/[slug]`, `/privacy`,
`/terms` and `/status/[slug]` follow `site-docs`; `/admin/*` follows `settings`. The old
`?org-settings=<section>` dialog and `/:org/w/<workspace>/…` routes redirect to these (`lib/shell/legacy.ts`). The desktop window
(`apps/desktop`) follows `settings` and `settings-machines`.

## Marketing (`/`)

One column, at most 1080px wide, 18px text, on the canvas's ground
(`--panel`) under a dark hero band (`.p-dark`).

- Header (`--panel`): logo, Docs, Security; Sign in and the outlined "Join
  early access". It scrolls with the page; no blur.
- Hero, in the dark band (`.p-dark`): one sentence that says what
  Yard is (the display size `--d-1`, normal tracking), one supporting sentence, "Join
  early access" (the main button) and "Read the docs" (outlined), the early
  access note. Under them a real screenshot of the workspace, in the page's theme
  (`Shot raised`, images from `bun run capture -- --marketing`), pulled up so
  it breaks out of the band, with the overlay shadow.
- How it works: one light sheet with a row per step, the title left and the
  text right, 1px dividers. No numbers, no screenshots.
- Security: two columns, the heading and lead left, the definition list in
  two columns right, one sentence and a doc link per item.
- FAQ: `<details>` with 44px summary rows and a disclosure icon.
- Closing: left-aligned heading, lead and "Join early access".
- Footer (`--panel`, the width of the window): Docs, Privacy, Terms, Sign in,
  and the theme switch (the chosen theme an accent fill).
- Pricing and the legal pages have the same header and footer; legal
  pages use the docs article styles (`lib/docs/prose.css`).

## Docs (`/docs`)

- Header (`--panel`): logo with "Docs", the search field (`/` opens it; the shared
  `CommandPalette` over an index built with the site), API reference,
  Website, Sign in.
- Three columns: the sidebar (Start, Tutorials, How-to grouped by task,
  Reference, Install; the current page `.p-nav-item.is-current` and `aria-current`),
  the article (72ch, 18px), and "On this page" on wide screens, the heading
  being read marked with an accent line. Below that the
  list is a disclosure above the article; on a phone the sidebar is behind a
  labelled "Menu".
- Code blocks have a language head and a "Copy" button over a `--sunken` body
  with the dark syntax colours; a note is an `--accent-soft` wash with an accent edge, a
  warning yellow, each with its word; Previous and Next without arrows.
- API reference: methods as word tags, tables that scroll by keyboard too.

## Auth and setup

- `AuthShell`: a `--panel` page with the logo, a centred 400px card (`--r-3`
  radius, the page's theme) and Privacy and Terms under it. Sign-in actions
  are full-width 44px buttons; the wizard's steps sit on `--panel` beside a light
  card.
- Setup wizard: "Step 2 of 5: Connect GitHub" as the page heading, Back and
  Continue buttons.

## Places and the route contract

Every signed-in page sits in one hierarchy: **org → scope → app → object**.

- The route is `/[org]/[scope]/[app]/[object]`. `scope` is a project key
  (`GULL`) or `all`, every project the person can see. `/northport/GULL` is a
  project's home, `/northport/all` the org home.
- Some apps are org-wide and take no scope: `/[org]/inbox`, `/[org]/chat`,
  `/[org]/people`, `/[org]/agents`. The rest (Home, Items, Docs, Files, Runs,
  Automations, Apps, Photos, Code, Prototypes, Canvas) are scoped.
- The list is `PLACES` in `apps/web/src/lib/shell/places.ts`: each place has
  its label, icon, `level` (`scope` or `org`), whether it is `built`, where it
  sits on a phone (`tab` or `more`) and `href(scope, org)`. The rail, the
  sidebar's nav, the phone tab bar, the palette and the redirects all read it;
  nothing else lists places. The catalog's Hierarchy sheet
  (`/design-system?section=hierarchy`) draws it live.
- Old routes (`/:org/w/<workspace>/…`, `?org-settings=…`) redirect through
  `lib/shell/legacy.ts` and `packages/shared/src/redirects.ts`.

## The shell

`lib/shell/Shell.svelte` frames every place; a place renders only its own
content into `data-mount="main"`.

- **Rail** (`Rail.svelte`): the apps from `PLACES`, each a `.p-rail-btn` with
  its tip and an unread `.p-count`.
- **Sidebar** (`.p-sidebar`): the org head (`OrgHead`, its menu has Switch
  organization), the scope picker (`ScopePicker`, "Scope: <name>", `⌘P`), the
  app's nav, Saved views (pinned saved views, starred first), then any mod
  sections.
- **Top bar** (`TopBar.svelte`): breadcrumbs (org, scope, app, object),
  presence, Share, **Ask** and the right panel toggle.
- **Right panel**: Ask, Chat, Inspector, Activity and Comments tabs.
- **Status bar**: the run location ("Runs on <machine>", its menu lists the
  machines and "Add a computer"), connection health and the bottom panel's
  buttons (Terminal, Git).
- **Phone** (`lib/shell/phone`): no rail or sidebar; a `.p-tabbar` with the
  places whose `phone` is `tab` (Home, Inbox, Items, Chat) and More, a sheet
  with the rest.
- States: every place has loading, empty, error and offline through
  `ViewState`.

## Org home (`/{org}/all`)

The `all` scope's Home: a card per project (key, name, what needs you, last
activity, "New project" as the last card), the org's shared tiles, agents,
the next runs, machines and recent activity. "Needs you" leads when it has
anything; archived projects sit in a disclosure at the end.

## Journeys

`e2e/shell.test.ts` walks the shell end to end: sign in, switch org, switch
scope, the rail's counts, a saved view in the sidebar, the palette, Ask, the
run location, and on a phone the tab bar, More and the dark theme. Run it with
the other e2e tests (`e2e/`); keep it passing when the shell changes.

The sections below describe the classic pages (`/w/` routes); they are being
ported onto the shell and keep their content, not their chrome.

## Settings, account, admin, runners

`PageHeader` (title, one sentence, actions on the right), single-column forms
up to 640px, tables with 14px cells, 44px rows and sentence-case headers.
Account → Appearance: Theme (System, Light, Dark) and Text size (Default,
Large), kept per browser.

Workspace, organization and account settings are dialogs over the page that
was open, not pages. Workspace and organization settings share one shell
(`SettingsDialogShell`, 880 × 620): the title with whose settings they are
under it and a close button, a tab rail at the left (184px; a scrolling strip
on top and the whole window below 640px), the open tab scrolling at the
right, and a foot. Organization settings ("Organization settings", the
organization's name; General, Members, Repositories, Models,
Integrations, Storage & git, and for admins Usage and API keys) save per
section, so the foot reads "Each section saves its own changes" with a
secondary "Done". The address carries the open section
(`?org-settings=members`); `/{org}/settings/<section>` opens it over the
organization's home.

### Runners

Runners are managed in one place, the **Runners panel** (`SidePanel`, 480px
over the right side, the whole width on a phone), opened from the Runners pill
in the same place on every page: the top bar's right on organisation pages,
the end of the tab strip in a workspace. `?runners` opens it over the page that
is open; `/{org}/runners` redirects there. Sections, each a list of
`RunnerRow`s in their `item` form (the kind's icon, the name in mono, kind tags,
the spec line, Online or Offline; the row opens the runner's settings):
"This workspace" (inside one: its home runner and the ones it also allows,
with "Manage"), "The organization's", "Yours", "Official" (the default one says
so). Update and Restart sit at a row's end; vault approval and machine-change
cards under their row. Foot: "Connect a machine" (primary).

**Connect a machine** (`Modal`, 640px, `?connect` or `?connect=<workspace>`):
two steps. 1 Install Yard: a `Segmented` of Desktop app, macOS and Linux,
Windows, Docker; downloads or one command each, never with a token. 2 Connect:
`yard connect` (with `--server` on a self-hosted Yard) and a field for the code
it shows, which opens `/connect?code=`. That page (`AuthShell`) shows the
machine and the server, then what it may do: use Yard from its terminal
(always), and a toggle to run workspaces on it with who can use it and the
workspaces that allow it. The setup wizard's second step embeds the same steps.

Every runner choice is a `RunnerPicker` (new workspace, recover, move, allow):
official runners first with the default tagged, then "Your machines".
Workspace settings → **Runners**: the home runner with "Move…", then "Also
allowed" (runners its agents' remote runs may use) with Remove and "Allow a
runner".

## Workspace shell

One `Sidebar`, a `Tabs` strip and a slim bottom bar are the only chrome.

- **Sidebar** (`.p-sidebar`, 272px): the workspace switcher with the runner's dot and search; the
  context box (`ContextTray`) when it holds something or while anything is dragged; New project
  (`⌘J`); then three panes, VS Code style, each folding to its header (a folded header stays at the
  top or bottom) and resized by the edge between two open ones: **Workspace** (one row, Overview,
  with the pin count), **Projects** (one list: Needs you, then Working, then Ready, each by its
  status icon; drafts and earlier projects behind one quiet line; Closed projects under it) and
  **Resources** (chips Recent, Docs, Prototypes, Sheets, Repos, and Research when there is some,
  filter one list; a repository shows its branch at the right and does not unfold). Pane headers are
  in capitals, as the approved prototype draws them. At the foot More in workspace, and the account row with the bell.
- **Tabs** (`variant="strip"`, `tabs.svelte.ts`): the open tabs above the work, per person and browser,
  each with its place, selection and unsent text. Home has no tab of its own; "+" is New project. A tab
  opened by going somewhere is a preview, its label in italics: the next new place takes its spot. It
  stays once its row or tab is pressed while on screen, double clicked, written in or dragged, and a
  project just made stays.
- `OfflineBanner` is at the top of the work. Below 1150px the sidebar is a drawer from ☰; tabs scroll; a project's chat and work
  are a `Segmented` switch.
- **Bottom bar**: the head commit, unsaved changes, Git and Terminal on the left; Send feedback and
  the connection's health on the right (the runner itself is in the Runners pill at the end of the
  tab strip). Terminal and Git open as a panel under the work, which pushes it up;
  the bar's buttons switch between them. The panel's header names it ("Terminal" with the terminal tabs
  and "+", or just "Git") and has its close button. On a phone the actions are behind **…**.
- States: every page and panel has loading, empty, error and offline through `ViewState`.

## Home: the workspace overview

A header (Workspace crumb, the workspace's name, N people and Settings), then one column up to 1080px:
the start box (`Composer` `variant="start"`, placeholder "What needs doing?", with the context box's
chips, what it starts as, the spec switch, Create empty and Start); `OverviewTiles` (need you,
working, ready to review); **Pinned** (`PinnedGrid`: a card per pin with its kind, a ⋯ to
unpin, and a dashed last cell; anything dropped on it is pinned where it lands); **Resources**
(`ResourceCards`: Docs, Prototypes, Sheets, Repositories, Files with `uploads/` first, and Research
when there is some, each with its count, three rows and All); then **Pick up where you left off**:
rows of `ResourceRow` with a note, what waits first, then open tabs ("You selected …"), then what was
opened lately.

## A repository's page

Its full name, the ref selector, Open on GitHub and the pin; tabs Overview, Files, Pull requests,
Branches, Issues and Pushes to main. Overview: a hint that every row is a context item, four counts,
then Pull requests and Issues beside Recent pushes to main and Branches, each card its first rows
and All. Every row has a grip and is dragged as its ref; its buttons pin it, add it to the context
and start a project from it.

**First run** replaces this while something is missing and the guide is not hidden: `FirstRun` with
three rows (A machine, An agent, Your repositories), a done row with what it is in green, only the next
one with the primary button, and Not now.

## The composer (`Composer`)

One component for every box a person writes in to reply or to start
something, in two variants: `chat` and `work`. There are no page-specific
copies. Both are always rich:

- The text field (grows up to ten lines, then scrolls; paste and drop
  attach), the context chips (`ComposerChips`: icon, title, the remove
  button; an accent chip for the page itself, "This doc";
  a trailing "+"), then attached files (`ComposerAttachmentList`):
  pictures and a video's first frame as 64 px tiles (`AttachmentTile`,
  "Preview <name>" opens the image lightbox, a play badge on video) on a
  line of their own, then the rest as chips with a kind icon and
  `EXT · size`, a text file's first 20 lines in a `FilePeek` on hover or
  focus. Both carry the upload percentage; a failed one is in the danger
  colour with "Retry".
- The toolbar: "Attach" with its menu (`ComposerAttachMenu`: This device, A
  workspace file "@", then where they apply From the workspace, A
  repository, A screenshot; "Up to 50 MB each. Paste or drop files on the box too."), "@",
  the microphone (`DictationButton`), the model pill, the usage ring, and
  the send buttons; Queue, Steer and Stop while an agent works, and "Queued"
  messages over the box. `@` and `/` open `ComposerSuggest` over the text.
- Offline: "Offline: kept as a draft, sent when you're back" in the warning
  colour over the text.

`chat` (the chat panel, a doc's chat column, a project's chat): Enter sends,
the send button is an icon (or a word, `sendLabel`). Nothing else.

`work` (Home, the Start work composer, a canvas's bar, the instructions of
the Write spec dialog) adds:

- An optional `head` (the dock's title, minimise and close) and `banner`
  ("not in context").
- When the chips are empty, "+" reads "Drag in docs, files, prototypes,
  projects, research". While a row, a block or a file is dragged over it,
  the box gets the accent border and a dashed "Drop to add as context" chip
  ends the row. The person's sidebar pins are one chip, "N Pinned", that
  lists them, each removable for this message.
- A row under the text: the modes (`Segmented` with `role="radio"`, a radio group: Ask, Work,
  Prototype, Investigate, and Refine only on an open prototype round, with
  the round as a chip over the text, "Round 24 · 6 comments"). Work starts
  in the workspace; there is no target to choose. In the start composer the
  modes are the "What it starts" menu, and "Write a spec first" (`/spec`) is
  a `menuitemcheckbox` indented right under Project: ticking it picks
  Project, the menu stays open, and the closed picker reads "Project · with
  spec". Neither "+" nor Start's arrow menu lists it.
- In the toolbar: "Specify" (Prototype; opens `SpecifyPrefs` over the row:
  Kind, Directions, Look, Also show, "Reset", and "Left as it is, it would
  make …"), and the one
  primary button, whose word follows the mode: "Ask", "Start work" or
  "Start with a spec", "Build prototype", "Investigate", "Refine", with
  "⌘↵". Enter is a new line; ⌘/Ctrl+Enter presses the button.
- Under the toolbar, one line: "Off: the agent starts on the code right
  away." or "On: you get a plan to edit before any code is written." for
  Work; blocked (a viewer, the runner offline, a branch still to pick), the
  reason in the warning colour instead.
- A repository chip, for Work, carries its branch ("new from main") as a
  button inside the chip; it opens "Where the project starts" (a new branch,
  or an existing one from a searchable list, and "Either way, the pull
  request goes into main, the default branch.").

### The context box (`ContextTray`)

Above New project. Anything dragged from anywhere drops into it (it shows, dashed, while a drag is on,
even empty); what it holds is the start composer's context, shown as chips in both. Its header opens a
menu: each item with ×, Start a project with it, Attach to a project or doc…, Pin all, Clear. Its grip
drags all of it as one item: into a doc it becomes a group of references (`refgroup`, a snapshot:
"Context · N references", Expand into N, Open all), onto a project or doc row each ref is attached,
onto Pinned each is pinned.

## Context picker (`ContextPickerDialog`)

A dialog, 1080 by 660; a sheet on a phone. "Add blocks" from a project,
"Context for this project" from the Write spec dialog, "Context for this
question" from Insights. (The work composer's "+" and "From the workspace"
open "Context for this work", `ContextSelectorDialog`, one list of
everything the agent can read.)

Both dialogs are built from the same pieces in `packages/shared/ui`:
`PickerBar` (the search and "Selected only"), `ResourceRow` with `variant="pick"` (a row of a list)
and `ResourceChip` (the foot's chips).

- Under the heading, as in "Context for this work": a search ("Search by
  name") and "Selected only (N)". They narrow the lists; on a canvas, the
  blocks they leave out are faded and Select all skips them. A list with
  nothing left says so, with "Clear the search".
- Left (212px): "Docs": the workspace's docs ("Library") and any restricted
  set of docs kept apart; "Canvases"; "Whole things": Repositories,
  Monitors, Insights, each with its count. What is chosen in a
  place shows as an accent pill ("2 selected", "Whole").
- Rows (a library's items, a whole thing's blocks): a checkbox, the icon, the
  name in the body font, then its kind as a tag right after the name (and
  where it is, for a whole thing). A picked row is tinted `--accent-soft`. A row
  already in the project (or the context) has no checkbox: a check, the row
  flat grey, and an "In project" tag with a green check next to the name.
- Right, for a canvas: a 44px head with the name, "N items", "Select all 12"
  (then "Clear these") and, where a canvas can be given whole, a divider and
  "Whole canvas". The canvas small and read-only on the dots below, measured
  as on the canvas so a picked block's 2px outline is its real height; a drag
  draws a box; "Click a block, or drag a box around several" at the bottom
  left, zoom and "Fit" at the bottom right. Blocks already in are faded with
  the "In project" tag.
- Foot: "In context" chips (name, then kind), or "Nothing selected yet. Tick
  items in a list, or click blocks on a canvas."; Cancel, and the primary
  "Use 4 blocks" ("Add 4 blocks" for a project). With nothing picked and
  nothing to clear it reads "Pick blocks first", disabled.

## Doc page (a doc of the workspace)

The doc in the middle, its chat column at the right; the sidebar at the left
as on every page, the Files panel beside it when open.

- Header, 60px: "Docs" small, with the doc icon, over the doc's title and
  the "Saved" pill ("Saving…", "Offline"). At the right, in order: "N
  picked · Clear" while something is ticked, "New project" (a plain button:
  the sidebar has the page's way in), "Add repo", "Add reference" (their
  icons alone beside the chat column, so the title keeps its room), "Chat N" (only while the chat column is
  hidden), the avatars, and ⋯ (Rename, Tick the whole doc, "Access…" on a
  restricted set of docs for whoever manages it, Collapse and Expand
  prototypes, Archive, Delete…). On a phone: the
  title, the chats button with its count, ⋯.
- "Add repo" (the repo icon) opens the repository picker on a new line at
  the end of the doc: the repositories on the workspace's canvas, then every
  other one mounted in the workspace (picking one of those puts its block on
  the canvas). The pick is a mention in the text. A doc's repositories are
  the ones it references; there is no separate on/off list.
- "Add reference" opens the "/" menu on a new line at the end of the doc.
- Under the header, while projects were started from the doc: the linked-work
  band (`LinkedWorkBand`, on the accent wash), one row each, the running ones
  first: "Linked work:", the title, its state word in its tone, a 120px
  progress bar, "step 3 of 6" and "Open project".
- The page: up to 760px, the title at `text-h2`, its naming suggestions
  while it is Untitled, one muted line ("A doc · you and Mia · started 2
  days ago · 3 files placed in it"), then the editor. References on a line of their own
  are typed cards (`DocEmbed` with a tag word): Linked file, Repo, Doc,
  Prototype (its first kept screen, "Prototype · round 3 · 4 screens"),
  Project ("Project · working · 3 of 6 steps"), Research.
- A question the agent asked (`DocQuestion`): a card with the accent border
  and the overlay shadow, "The agent asks · from chat “<name>”" and "2 of 2",
  the question in bold, the options (`QuestionOption`, framed, each with its
  hint), "Something else…" (a field and "Answer"), and "Your pick is written
  into this section." Answered, the pick is a paragraph with
  `DocAnswered` under it: a green check, "Your pick, from the agent's
  question · just now · Change".
- "Start work ⌘J" floats at the bottom centre while the Start work composer
  is closed; the page leaves room under its last line for it.
- The chat column (`ChatPanel` with `doc`, resized by its left edge): the shared
  `Tabs` (`variant="chat"`) 48px tall, with icons for a project's or a prototype's tab, the
  doc's name as a badge on a chat of another doc, a dot for a new answer,
  then "+", "Earlier chats" (the history, a 360px panel with "Find a chat"
  and the chats by doc) and the button that hides the column (⌘.). Under the
  tabs one line: "Focused on this doc · reads the workspace, repos and files ·
  edits the doc", with "N more". The feed, then the chat composer with the
  accent chip "This doc" and "+". Hidden, the doc takes the width and
  "Chat N" shows in the header; the choice is kept per browser.

## Files

The Files panel (`FilesPanel`), 288px, between the sidebar and the page,
which stays open beside it; on a narrow window and a phone a bottom sheet.

- Head, 48px: "Files", "+" (upload; a spinner while uploading) and close.
  Then "Filter files", a search field.
- One tree (`FileTree`, with icons), in order: `docs`, tagged "docs" (the
  doc files, `prototypes` with a count, `research` with a count and a folder
  per investigation, and `files` for what the agent filed), and a folder of
  its own, tagged "restricted", for each set of docs kept apart; `uploads`
  with a count and sizes; `repos` with a count, each repository tagged
  "read-only" and unfolding to its files; `monitors` (one row, "Open
  Monitors"); `sources`. The docs on screen, uploads and repos start
  open. Empty or filtered: "Listing files…", "No
  file matches.", "No files yet."
- Foot: "Projects keep their own files, under each project", with a layers
  icon.
- Hovering a file (`FilePeek`, beside the row): the name and where it is,
  "TypeScript, 182 lines, 5.4 KB" and "edited 2 h ago by Alex", the first
  lines highlighted with their numbers (or the picture), "Referenced in" with
  chips for docs and projects, and "Click to open".
- The file dialog (`FileDialog`, over `Modal`, 860 by 760; full screen on a
  phone): head with the name, the path and kind in mono, "Preview"/"Edit"
  (`Segmented`; no Edit for a repository's files, a viewer or the runner
  offline), "Unsaved" in the warning colour, "Save ⌘S", "Open beside", ⋯
  (Load from disk) and close. The body is the Files page's editor. An aside,
  230px: Where, Edited, Referenced in (chips), Open now. Foot: "Use it:",
  then one button per open target ("Attach to chat · <chat>", "Attach to
  composer", "Add to this doc"; the first primary), and at the right Copy
  path and Download. A file placed in a doc or on a canvas (a block) opens
  in the same dialog with the file's preview as its body.

## Canvas

- One row at the top of the canvas: Select and Hand, "Add", Undo and Redo,
  organise and the canvas's settings, the Canvas/List switch and zoom at the
  right. The workspace's canvases are tabs on a strip along the bottom
  (`CanvasTabs`, drawn as sheets: "Main" first, the open one raised with its
  line on top, a search icon on an investigation's canvas from before, "+"
  for a new canvas, each tab's menu with "Access…", and "Find on all
  canvases" at the right); the strip stops short of an open chat panel. On
  a phone the tabs are a row of their own above the tools and scroll
  sideways.
- The canvas: flat blocks with a 1px border, a kind `Tag`, author and time;
  previews of the content (images, PDFs, CSV sheets as tables, links with
  their picture or quote, code with path and lines, notes in full).
  Repository blocks choose what new projects get: Worktree or Read-only.
  Selection is a 2px focus outline; connectors are 1.5px lines. "N more" on
  an edge pans to blocks past it.
- The list (`BoardList`) is the same blocks in collapsible sections (Specs,
  Prototypes with their screens, Repositories, Groups with their blocks,
  Notes and files, Links, Stats, Monitors) with the canvas's own selection.
  List is the default under 900px.
- "Add" is one menu of tiles, each with a sentence: Note, upload or link;
  Repository; Prototype; Spec; Stat; Monitor.
- The work composer floats at the bottom centre (up to 760px wide, with the
  overlay shadow, one row of text) while blocks are selected, with the
  selection as chips. "R" opens it with nothing selected; Escape then puts it
  away. Over it, at the right: "3 selected" and "More", a menu with Pin to
  the sidebar (one block selected), Frame, Show on sheet and Draft monitors. Under 900px it is a strip
  across the bottom of the canvas, above the chat button. It is not shown to
  viewers, or while a spec or a prototype is opened.
- Spec block: title, first paragraph, first picture, a count line, and a
  footer with the state and one button ("Write spec", then the project's
  status word and "Open project"). Its connectors are thinner and unlabelled.
  Opened, it is `SpecPanel` along the right of the canvas.
- Prototype block: the screens as pictures with their open comments, the
  folder and the round; the footer's primary is "Refine" while a comment is
  open, else "Create spec"; "Start work" is secondary. Opened, it is
  `PrototypeReview`: the screens, the open one large, its comments, the used
  ones folded under "Used for round N". No Approve or Reject anywhere.
- Stat block: a number, a graph or a table (`InsightCard`). Before approval
  it shows the query and the database with "Approve and run"; while its agent
  works, "Working" with "Open its log"; a failure stays on the block with
  "Ask the agent to fix it".
- Monitor blocks: a draft has a dashed border, the word Draft, where it came
  from, and "Turn on" (Ready) or "Needs N values" with "Open". A tab with
  drafts has one line above the canvas with "Turn on N ready". Changed linked
  files are a line in the information colour, never warning or error.

## A research project's sheet

An investigation from before investigations answered in docs: a canvas of
its own with a bar over it and its own chat at the right. A new
investigation answers in a doc, "Investigate: …", listed under Docs.

- `InvestigationBar`, one row under the tab row. Running: "Investigating" in
  the information colour and the agent's last step (before the first step:
  "The agent reads the repositories and posts what it finds to this tab.").
  Finished: "Finished" in green, "5 blocks posted. Use them for:" and three
  secondary buttons, "Start work", "Write spec", "Build prototype"; their
  tooltips end "with this tab as context". Failed: "Stopped" in red, what
  happened, and "Ask again". Viewers get no buttons.
- The canvas: the repository block it read, the notes "Answer", "What it
  found" and "Open questions" (a checklist), and code excerpts joined to the
  repository block. They are ordinary blocks; selecting some opens the
  work composer.
- The chat (`PageWithChat`): headed by the question with the mark
  "Investigation", one chat and no chat tabs, placeholder "Ask a follow-up
  question. The agent adds to this tab." A reply ends with "Suggested next
  step" cards (`ActionCard`, on `Card`): a title, one sentence, and the same three
  buttons, the suggested one first and primary.

## Projects list (`/projects`)

One column up to 820px.

- Header: "Projects", "5 open, 2 need you. Each one is an agent in its own
  branch, with its spec and its chat.", and the primary "New project", which
  opens Home.
- While anything is queued, "Merge queue" first, with its count and Pause
  (or "Merge queue paused" and Resume), unfolded by default (the fold is
  remembered per browser): an ordered list of the queued projects in merge
  order, each with its place, its title (opens it) and its state, then the
  failed ones ("Merge failed", Retry and Remove for editors), which the
  count leaves out. It comes before the groups so a long list never hides
  it. The sidebar's Projects pane links to it as "Merge queue N" over the
  project rows (`/projects?queue` unfolds it and scrolls it into view).
- "Find a project" once there are more than three.
- Groups in this order, each a small muted heading over its rows: Needs you,
  Drafts, Ready for review, Running. A row carries the project's status
  word, its progress and +/−, and one button ("Start work" on a draft,
  "Resume" on a stopped one). ⌘/Ctrl-click and Shift-click select several;
  a bar under the list then offers "Queue for merge".
- "Done", folded, with its count.

## Monitors (`/monitors`)

Two columns from 1150px: the checks at the left, the environment editor
(380px) at the right. Below that the editor is under the checks.

- Header: "Monitors", "Checks that run on your runner against any address. 6
  passing, 1 failing.", the secondary "New monitor" (a menu of the two ways
  without the agent) and the primary "Set up monitors" (the agent's dialog).
  Under them "A check can be" with three secondary buttons: "Written by
  hand", "Written from a repository", "Written from an OpenAPI file".
- "Write a check by hand": one dialog with a segmented "Health check, API
  flow, Cron" and a sentence on the chosen kind. Health check: Name, Method,
  Address, "Every N minutes", and "Add health check".
- Drafts: one `Banner` in the information colour, "The agent wrote 3 draft
  checks from atlas. They do not run until you turn them on." with "Review
  drafts".
- "Checks" with a segmented filter "Running 7, Failing 1, Drafts 3" and, at
  the right, "Run with" and a `Select` of environments. One bordered list of
  `CheckRow`s: a kind tag (Health check, API flow, Cron), the name, one mono
  line ("GET api.example.com/health, every 5 min", "4 steps, every 15 min",
  "Expects a ping every day"), where it came from (a repository, a file in
  mono, or "Written by hand") and one `Status`.
- A failing flow reads "Failing at step 3" and unfolds to its steps
  (`StepRow`, each with its answer: "200, token kept", "Expected 201, got
  500", "Not run"), then "Failing since Monday 08:00, 12 runs.", "Open last
  run" and "Investigate".
- After "Run with": one line, "These are the results of one run with
  staging. The checks keep their own environment".
- The Drafts filter shows two `ListSection`s: "Drafts" (a row per canvas,
  or the docs, with "Open canvas" or "Open docs" and "Turn on N") and
  "Waiting in projects" (a row per project, "Open project", "Merge N").
- Empty: "No checks yet" and three sentences on the kinds and the ways.
- The environment editor (`EnvironmentEditor`): "Environment", one sentence,
  the environment `Select` (the default one marked), "New" and a "…" menu
  (Rename, Make default, Delete). The variables as rows (`EnvVarList`): name
  in mono, value, remove; a set secret reads "Secret, set" with "Replace";
  an unset one is a field with "Needs you: 3 drafts read it". "Add a
  variable": name, value, "Secret: kept on your runner, never shown again",
  Add. Then "Used by 4 checks and 2 drafts. Other environments: staging."
  Empty: "No environment yet." with "New environment".
- "Alerts, status pages and incidents" is a folded `ListSection` at the
  foot.
- A flow's page keeps "Run now" beside "Edit steps" at every width, with
  "Last run" and, when its code changed, `ChangedFilesNotice` with "Ask the
  agent to check" and "Still correct".

## Insights (`/insights`)

`PageWithChat`: the page at the left (up to 1000px, laid out by its own
width), the chat as a fixed column at the right.

- Header: "Insights", "Numbers from your own data. Queries run on your
  runner, so the data stays with you.", then "Field access" (ghost, with a
  lock) and "Add source" (secondary).
- The stats as cards that wrap (`StatBlock` in every state of a canvas's
  stat block, with its source line and a "…" button): a number takes a
  narrow card, a graph a wide one, a table the full width. A bar graph of
  steps in order is drawn with horizontal bars.
- A table's header marks "Only people" columns with a lock, and its foot
  says "Columns with a lock are shown to you and never sent to the AI."
- The stat menu (`StatMenu`): "Edit the query"; "What the AI may read" with
  one sentence and one row per result column (`ColumnAccessList`: name,
  type, "Detected as personal" where it is, and a `Select` of "AI can read"
  and "Only people"); "All tables in Settings". A stat without a result
  says its columns are listed after its first run.
- "Sources" under the cards: each database with Rename, Read tables again
  and Remove, and "Add a stat" in the heading.
- Empty: "No source yet" with the primary "Add source"; with a source and no
  stat, "No stat yet" with the primary "Add a stat". Loading: two skeleton
  cards.
- The chat: "Ask about Insights", the chip "Stats: every one", "Edit
  context", the placeholder "Ask about these
  numbers, or ask for a new stat" and the button "Ask". An answer that read
  stats ends with "Read: … Not read: …, which are set to "Only people"."
- Field access (workspace settings, tab "Field access"): "What the AI may
  read" with one paragraph, then a section per source with "Read tables
  again". Each table is a row that unfolds (name in mono, a summary, and a
  switch under "AI may see the table"; off: "The AI is not told it exists")
  to its columns in the same `ColumnAccessList`. Empty: "No source
  connected" with "Open Insights". Viewers read it and cannot change it.

## Apps (`/apps`)

One column up to 1000px.

- Header: "Apps", "Run what a repository contains on your runner. Every app
  gets a name under the runner's domain, so there is no DNS to set up per
  app.", and the primary "Add app" (`ConfigDialog`: a form for the common
  fields over "Everything, as JSON").
- One section per repository: its name, "Hosted on <runner>" (a `Select` on
  the first section when there is a choice) and a "…" menu (Add app here,
  Save as org default, Set up with the agent). Its apps are `AppRow`s in the
  `line` layout: name, "Service, port 5173", where it runs from, the address
  in mono with an open link or "Internal only, no address", the state, Start
  or Stop, and a menu (Restart, Logs, Edit, Reset, Remove).
- Empty: "No apps yet", two sentences and "Set up with the agent".
- "Domain", with "Addresses are {app}-{workspace}.{domain}": radio rows
  (`DomainOptionRow`), each with the domain in mono, the runner it is set up
  on, "Reached at the runner directly" or "Reached through a Yard tunnel",
  and "Direct" in green or "Proxied by <runner>" in the warning colour. A
  chosen domain of another runner adds a line on the warning background that
  names both runners and says the extra hop can make the apps slower. Foot:
  one sentence and "Open runner settings".
- "Project previews" with "Who can open them" (`Select`: Team sign-in,
  Anyone with the link): one `AppRow` per open project that runs a preview,
  linking to the project. Empty: one sentence.
- "Environment": "Values every app and preview starts with", in `EnvEditor`.
- An older runner: one amber `Banner` that says which runner to update, with
  "Open runner settings".

## Inbox (`/inbox`)

Messages between people. Left, a Show filter (All, Messages, Mentions, Comments) over the inbox items,
then the conversations (`aria-label="Conversations"`): direct messages and channels with an unread
count and a bold row while unread, "New direct message" and "New channel" at the top. Right, the open
conversation: its
messages oldest first with "Earlier messages" above, each with author, time, Markdown with live
references, image thumbnails and file cards, reactions, and Edit/Delete for its author ("Message
deleted" keeps its place). The composer at the bottom takes pasted and dropped files ("Uploading…").
Empty: one sentence and "Start". The sidebar's **Messages** section lists the same conversations,
unread first.

## Plan (`/plan`)

The current cycle (or event): header with its name, a picker of cycles, Cycle/Event, "Import sheet"
and Archive/Restore. **Key dates** as chips (COB, Onward, Code freeze, End; "Edit key dates").
**Goals** as a table per area: goal, driver, effort, impact, progress (done / all tasks), "Add goal",
Move up/Move down and Remove goal. **Weeks**: one column per week from the start date, "This week" marked, key
dates on their day, tasks placed by planned day; past weeks show done tasks and merged pull requests;
"Not in a week" collects the rest. A Board view groups by status; **Backlog** lists tasks with no
cycle. A task opens beside with assignee, cycle, goal, dates, "Start a project" and its Linked panel.
An event shorter than a week shows without weeks.

## Calendar (`/calendar`)

Week and month (`View`), Previous/Today/Next, and Show: Mine or Workspace. Days show my entries,
entries shared with the workspace, cycle key dates and my tasks' due dates (these two read only), and
the docs and messages that mention the day. An entry opens a small editor: Title, From/to, All day,
Notes (with `@` mentions), "Share with workspace", Delete, and its Linked panel. Below `sm` the week
collapses to one column and the month to dots per day. Empty day: "Nothing".

## Search (`/search`)

A query field and kind filters (All, Docs, Plan, Messages, Projects, Files, Calendar, Code). Each
result: icon, title, the matched words, kind, who and when; opening it goes to the thing. Code runs the
repositories' grep and lists hits by file. Files (`/files`) is this list with Files selected.

## Plan tab

A project with a spec or criteria has a Plan tab: the request, the spec in the editor, and criteria.
`NextStepBar` carries Start work, Discard and every other step.

## Project (`/c/{project}`)

`ChatPanel` on the left under `ProjectHeader` (title, status, attachment count, agents); on the right
work tabs for what exists (Changes, Context, Plan, Screens, Docs, Canvas, Files, Apps, Crew) and
`NextStepBar` floating at the bottom of the work, the only primary button. Big chat with Show the work
collapses the right side.

`PaneOverlay` (`PaneHost`, `pane.svelte.ts`, updated 2026-11-02): the chat and the work each have a stack of
what was opened in them. A reference clicked in either covers that pane alone: back and `Esc`, the stack
as a breadcrumb, Expand to its own tab, close. What is under it stays mounted. Which kinds open this way
is `inPlace` on the kind. Files, reports, projects and commits draw in the pane; doc, sheet, prototype
and monitor pages run in a frame of the app with no chrome.

- **Changes**: `RepoCard`s with several repositories, `CommitPicker` (Uncommitted when any, All changes,
  each commit), files with Changed and All files, `ProofChecks`, `DiffFileCard`, and `CommitBox` on
  Uncommitted. The report and screenshots are at the top on done work.
- **Context** (was Attached): `AttachmentTable` with Kept as and Since then.
- **Crew**: `RuleCard`s.

