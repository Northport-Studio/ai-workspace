# Changelog

Finished work and settled decisions taken out of [roadmap.md](roadmap.md). The roadmap keeps only what
is left to build or to prove; when a change there finishes something, its entry moves here. The git history has the
details, and the docs describe how each thing works now.

## 0.79.0: Every agent run is a chat (2027-01-02)

### Agent chats

- **One chat everywhere.** Ask, Chat, an item and an automation show the same agent chat. It starts attached to
  nothing; it can become an item's chat, or an automation's, from its menu or by asking the agent.
- **An automation is a draft at once.** Asking for one puts an empty draft in the list with the agent's chat beside it,
  and the agent writes into it. Its card in the chat asks for missing secrets and has Turn on, Run once and Open.
- **Runs has Chats:** every agent chat, the ones at work first, with what each is attached to.
- Research an agent files is attached to its chat the same way, and the chat goes on with the agent that answers in it,
  not the one picked last elsewhere.
- Fixed: an answer was lost, and its chat looked busy for good, when a tool had printed a binary file (a PDF).
- **What is happening is always said:** waiting for a computer, getting the folder ready, starting, then each step.

### Items

- The Conversation tab is **Chat**, and **Details** has the description, what is attached and every field.
- The **Plan** tab shows the request, progress, priorities, tags, the last check and the whole spec again, with filters.
- `@` in a message to the team offers people.
- An item you create is assigned to you. Drag the line between the list and the open item to resize it.

### Research

- Say what should be researched in one box. An agent starts in a chat, finds papers and primary sources, files the
  result under a topic and links what is related. The old form is gone. Any agent in any chat can do the same, and
  extends existing research instead of repeating it.
- Research docs show related research, and their papers with authors, year and what each one shows.
- `yard research new` needs only a title and a file; `yard research update` can move a doc to another category.

### Getting around

- One tab follows where you go. Pin it, double-click it or drag it to keep it open.
- Send feedback is in the status bar. Right-click a thread in the Inbox for its actions.
- A project's home and the organization's home show what they showed last at once, and refresh behind it.
- A prototype opens at full width, with All prototypes to go back.
- Fixed: the text cursor on tabs, resize handles that worked on one side only, arrow keys resizing right-hand panels the
  wrong way, cramped empty states in Files and on an item's tabs, the Running row in the Runs sidebar that led nowhere,
  and `yard research example add` on Windows.

## 0.78.0: Calmer navigation, and one way to do each thing (2027-01-02)

### Getting around

- **One navigation.** Each app's list is in the sidebar: Chat no longer has a bar of its own beside it, and the
  crumb row above every page is gone. The page's buttons sit at the end of the tab strip.
- **Tabs behave like a browser's.** Middle click closes one, a right-click has Close others, Pin and Move to a split,
  moving around inside an app stays in its tab, and a tab never gets too small to read. Links have a right-click menu.
- **Pages stay put.** What was read before shows at once and is refreshed behind it: inbox, chats, docs, code, files
  and settings no longer go blank or jump when you move between them. Picking a project shows at once.
- An address without a page says so inside the app, with a way home. One focus ring, on the composer. Shortcuts are
  written for the computer in use (Ctrl on Windows).

### Chat, Ask and the inbox

- **Ask is a chat.** The panel on the right talks to an agent in the project's folder: it answers, changes things
  itself, or makes an item when the work needs one. It can be opened in Chat and is still there after a reload.
- The agent chat has a Send button again; while the agent works it reads Queue.
- An inbox message about an item shows what the agent said, with one button to open the item.

### Items

- The conversation stays where it is while an agent works: scroll, selection and draft are kept. The page no longer
  reads itself again in circles (each read used to announce a change).
- The list has fixed columns and one plain state per item, and does not reorder while it is read. The board is
  Planned, Agents working, Needs you, Done. The next step floats over the message box. The head is smaller and the
  description is hidden until there is one.
- Starting an item no longer uses up a second number, and Start work gives the agent the whole brief, not only the
  title. Replies go to the agent working on the item and carry its name.

### Files, prototypes and feedback

- **Files shows your own files.** Items' folders are under Items by key and title, clones under Repositories, and
  Yard's own folders behind System folders. A file opens full width at its own address, with previous and next, open
  in a new tab, and back to where you were. Right-click menus, Move to…, and a Recent list that works.
- **Prototypes open in a viewer, not a player.** Pan, zoom at the pointer, Fit and 100%, and a strip of the round's
  screens. Comment on a point or drag over an area (`C`). The timeline and Present are gone. Refining an older round
  never writes over a newer one.
- Feedback has a wider page, and the title and prompt can be edited before an item is made.

### Automations and apps

- **An automation an agent writes shows up as a draft**, with what it needs, and never runs until someone turns it on.
  Turn on asks for a missing secret first. A broken one is listed with its problem. Schedules read as words.
- Automations and Prototypes show what agents are making right now, with a link to the item.
- Script steps run on Windows computers: every one ended with 127 there. Needs runner 0.78.0.
- A demo can be made in a project on the old folder layout.

### Docs, runs and code

- **The Docs home** shows a preview of each doc, with groups, a filter and a list view. Switching docs keeps the list in
  place. A project that is still being set up is waited for, where the page used to end in an error.
- **Agents can make docs** with `yard doc create`, are told where each doc's file really is, and a doc folder one
  writes by hand is listed too. Needs runner 0.78.0.
- Runs are named after their item or chat, and a row opens the chat.
- Code keeps its folders open, and no longer asks git about folders without a repository over and over.

### Settings

- One entry per topic, with "For you" and "For everyone" parts, in the sidebar, which keeps its place. "Logins" is now
  "Integrations". Photos is off until it is turned on in Settings → Features; projects that have photos keep it.

### Removed

- **Calendar, the video Studio and the Canvas page.** Old links open the project's home. Their data is kept until
  someone approves deleting it; what existed only on a canvas has no page any more.

### Fixed

- The Runs pages answered 500 for a period, and 404 for the queue of a person's own computer.
- A doc can be moved to the Trash and restored; it always answered 409.
- Closing an item on a Windows computer waits for a program that still has its folder open, where it failed at once.
- The browser tests run on Windows (with Node installed), as do `check:docs` and `check:source`.

## 0.77.0: Merge review fixes (2027-01-01)

Remote permission answers are atomic, and runner dispatch records prevent duplicate execution after a restart.
Description clearing and legacy edits preserve version history. New items have bundles and older unbundled items
are materialized when their computer reconnects. Chat resolves attachments and restores generated-image galleries.
Project settings no longer advertise an unsupported API-key scope; Repos uses one column on desktop.
Phone Chat has one title and accessible message actions. Files PDF export draws math and keeps code spans literal.
Local online updates require consent; custom HTTP servers never use an external fallback. Feedback validates its
destination, retries durable anonymous deliveries and has a built-in receiver on the official server. Wake uses
gateway identity when no trusted public IP is available. Marketing product shots show the rewritten app.

## 0.76.0: Item descriptions, rich conversations, phone layouts, setup and remote run permission (2027-01-01)

### Items and conversations

- **Items have a Description.** A versioned document at the top of the item page, edited with the Docs editor,
  separate from the spec, reports and conversation. Existing bodies become version 1. A stale save gets
  `description_conflict` and offers to save again. Agents use `yard item show` and `yard item describe`, and Ask
  includes the descriptions of linked items.
- **Item conversations draw like Chat.** Images, `view` cards, file previews and attachments render inline, and the
  run card shows the agent's current tool step.
- **3D models and research examples inline.** Model files (glb, gltf, obj, stl, ply and more) get a "View in 3D" card
  in conversations and Files; research examples get a card that opens the viewer in place.
- **More references.** `#` and `@` resolve runs, apps, automations, docs, research, files, prototypes, canvases and
  examples into chips with previews. Docs get run and app embed cards.

### Phone

- Compact item header (two-line title, one chip row, overflow menu, foldable criteria banner), one header and stacked
  sections in Settings with tables as lists, and a single Items bar with a Filter sheet. Icon-only buttons stay square.

### Setup, updates and feedback

- The three setup choices read "This computer", "Yard online" and "Your own server", from one source for the desktop
  and the download page.
- The desktop updater follows the chosen server; your own server serves or passes on the signed feed. Settings › About
  has "Check for updates".
- Self-hosted servers can "Also send feedback to the Yard team" (Admin › Feedback, off by default, no name or email).

### Remote runs and instance settings

- **Nothing runs on another computer before someone answers.** Remote runs and `yard agent call --computer` sessions
  show a preview (computer, command or task, files sent, what comes back, time limit) with Run once, Always for this
  project, Always on this computer or Deny. Answers are recorded; unanswered prompts end after 30 minutes. Existing
  computer allowances ask once after the upgrade.
- Eight environment variables are now instance settings on Admin › System (an env value still wins), and
  `.env.example` is grouped into Required, Public hosting and Optional overrides.
- The `/v1/workspaces` cleanup gate moves to CLI 0.77.0: this release still calls workspace-only paths.

## 0.75.0: Follow-ups to research and machines (2027-01-01)

### Research

- **Shader errors point at your line.** The shader playground maps the compiler's line numbers past three.js's
  prelude and shows the line from the example's own shader, naming the vertex or fragment shader.
- **Tablet width** in the web sandbox has its own icon (`i-tablet` in Pane's icon set).
- **Research used.** The Ask panel's run card lists the research docs the run read, with their version, among the
  ones the viewer may open.
- **Every format opens.** An example with no 3D scene or web page no longer shows "No viewer". Models (STL, PLY,
  FBX, DAE, 3MF, PCD as well as glTF and OBJ) open in the 3D stage, HTML in the web sandbox, CSV and TSV as a table
  with a Chart switch, JSON as a tree, notebooks as their saved cells and outputs (never run), and images, SVG,
  video, audio, PDF, Markdown and code in the Files previews. Anything else gets a file list with Open, Download and
  Open in Files. A file switcher picks which file is shown, and the inspector's file list opens any of them.
- **Viewer field.** `example.json` and `yard research example add --viewer` may force the viewer: `auto`, `three`,
  `web`, `files` or a mod's `<mod>/<view>`. Old manifests stay valid.
- **Playgrounds report back.** A playground page may post `yard:measure` and `yard:log` messages; the inspector
  shows them live under Live. Messages are checked for their frame, origin and size.
- **Mod viewers.** A mod view in the new `research.example` slot, with `for: [".las", "pointcloud"]`, draws the
  formats or kinds it names, and may be chosen with `viewer`.

### Machines and Files

- **Keep downloaded on** another machine from the web: the file inspector lists the computers you manage.
- **Wake from another network.** Wake picks a relay on the sleeping machine's network (same subnet and public
  address first), from org machines or your own; when none can reach it the refusal names the machines online
  elsewhere, or says the relay needs an update (`waker_outdated`).
- **Wake on the org home** machines card.

### Items and Inbox

- Board cards show labels, the blocked chip and the run, like list rows.
- Run diffstats count files too ("+120 −14 · 6 files").

### Docs and Files export

- **Word equations.** Math in a doc exports to Word as real equations (OMML); TeX that can't be converted keeps the
  code-font fallback.
- The PDF of a note in Files draws its math.

### Cleanup

- **Clients call `/v1/projects`.** The web app and the `yard` CLI (`yard workspace pull|push`,
  `yard agent run --new`) call a project's archive, logo, repositories, GitHub previews, files, git, code and chats at
  `/v1/projects/{ws}/…`. The API still answers the same routes at `/v1/workspaces/{ws}/…` for older clients; other
  project routes keep their workspace path for now (docs/public/api.md#base-address).

## 0.74.0: Mods are add-ons (2026-12-31)

Mods are now only add-ons: integrations and custom additions anyone can make. The parts of Yard that used to be mods
are just Yard, and the ones a team may not want can be switched off.

### Mods

- **Add-ons only.** The Mods page lists Jira, Local models, Studio and any mod you add or make, in the sections Being
  made, By Yard and Added, with Make a mod with AI, install and publish. Yard's own parts are not listed and are
  never called mods (docs/public/mods/mods.md, docs/public/mods/by-yard.md).
- **Old mod addresses.** An old mod id that is part of Yard now answers `409 mod_folded` and its old links open the
  app it became (docs/public/mods/mods.md#part-of-yard-now).

### Features

- **Switch off Calendar, Insights, Feedback and Preview.** Per organization at `/<org>/settings/features` and per
  project at `/<org>/<KEY>/settings/features`; the project's switch wins. Off hides their places, commands, agent
  tools and inbox sources and keeps their data. `yard feature list [--project <KEY>]` and
  `yard feature on|off <feature> [--project <KEY>]`; `GET /v1/orgs/{org}/features` and
  `PUT /v1/orgs/{org}/features/{feature}` (docs/public/features/features.md).
- **Always on.** The composer, sidebar, messages and checklist. The checklist tools keep their names
  (`checklist.add`, `checklist.toggle`, `checklist.open`; `yard mod run checklist.add` still works).
- **Nothing lost.** The data those mods kept moved to the apps they are part of, as it was.
- **Calendar on the phone.** The calendar opens as a list of days with a full-width entry form.

### Items, not tickets

- Tickets are Items everywhere: in the app, commands, palette, CLI help, agent prompts and docs. An old `T-42`
  reference still opens the item it became.

### Cleanup

- **Runner.** The unused `container.switchToWorktree` link method and the git helper behind it are gone; nothing
  called them since the shell moved to Pane.
- **API.** The project paths have `/v1/projects/{ws}/…` twins (archive, logo, repos, GitHub peek, files, git, code,
  chats), the same routes under the new name. The rest stay under `/v1/workspaces/{ws}/…` until DM44 ends the
  alias: their API-key rules match that path, or they are raw file routes outside the OpenAPI spec.
- **Shared UI.** `@yard/shared/ui/container/` is now `@yard/shared/ui/work/`.
- Durations and file sizes read the same everywhere: the copies of the two helpers are now `formatDuration` and
  `formatBytes` from `@yard/shared`. Incident durations in a postmortem read `1 h 30 min`, as on the status page.

## 0.73.0: Yard on Pane (2026-12-30)

Yard is rebuilt on the Pane design system. Every page was redrawn, the data moved to a new model, and many features
that were mods became parts of Yard's own apps. The public docs (docs/public) were rewritten for it.

### The new Yard, by area

- **The frame.** A rail of apps on the left, a sidebar, the pages as tabs in panes you can split and pin, a right
  panel for Ask and chat (⌘J), a bottom panel for the terminal, output and problems (Ctrl+\`), and one palette: ⌘K
  searches everything, ⌘P switches project, ⇧⌘P runs commands, ⌘O opens a file. Every key is in one table, and `?`
  lists the ones that work on the page (docs/public/reference/hotkeys.md). The classic view (`?shell=old`) is gone.
- **The apps.** Home, Inbox, Items, Chat, Runs, Docs, Files, Code, Photos, Prototypes, Canvas, Automations (with
  status pages) and Apps, each with its own page under `/<org>/<project or all>/<app>`. A project's home runs it
  locally (⌘R) or on a box (⌥⌘R), and shows its prototypes, items, docs, repos, apps, automations and activity.
- **Projects.** A project is what a workspace was: new projects start from templates (Client website among them),
  and people get access through grants.
- **Settings.** One Settings page for the account, the organization and each project, searchable, with Members,
  Machines, Agents, Items, Automations, API keys, Mods and the rest as sections. Share is a menu (who can open, copy
  link, add people).
- **Machines.** Settings → Machines lists every computer, which one is primary and which keep a backup; a new
  computer joins with a code (`yard machines add <name> --code <code>`).
- **Mods.** A mod fills named slots of the frame (a rail app, a sidebar section, a pane tab, an item tab,
  `entity.hover` and others). Inspect (⌥I) shows which mod fills each part of the page.
- **The phone.** The same apps in a phone layout, installable as an app. Offline it still opens and says so, instead
  of the browser's error page; your data is not kept on the phone.
- **The site and the docs.** The public site and the docs are drawn with Pane too; the docs have new pages for each
  app, projects, machines and the phone.
- **Admin.** The instance admin pages moved to Pane, with the data migration's pages among them.

### The data migration (DM44)

- Workspaces became projects. Tasks and project containers became **items** (`KEY-n`), with their plans,
  criteria and sub-items. Runners became machines of the organization.
- Every object (item, doc, file, chat, run, automation) has an entry in one object registry, so search, links and
  hover cards work the same for all of them. Old ids and names keep working as aliases.
- A project's folder on its computer moves to layout v2, with a backup kept for 30 days
  (`yard runner layout status|rollback|prune-backups`).
- Orgs are moved one at a time by an instance admin, can be rolled back, and the old tables stay until a 30-day soak
  with no rollback has passed (docs/runbooks/migration-rollout.md).

### Folded into Yard's apps

These were By Yard mods and are now parts of an app. Their old pages redirect, and `yard feature list` shows them as
`(part of <app>)`:

- Plan and Tickets → **Items**. Everything → **Files**. Hosting → **Apps**. Actions and health checks →
  **Automations** and status pages. Running → **Runs**. Docs → **Docs**. Prototypes → **Prototypes**.
- The calendar is a mod of its own now, `yard:calendar`.

### Redirects

Every old address goes to its new one (`packages/shared/src/redirects.ts`): workspace pages to the project, a
project container or task to its item, docs, canvases, prototypes and automation runs to their new pages. A row only
applies once its new page exists, so no address redirects to a page that is not there. Status pages, shared doc
links, feedback links, `/open-app`, hooks and `<label>.yrd.sh` addresses did not change.

## Decisions

### Components kept apart on purpose

From the component table of the "smaller, cleaner" work (Phase 4):

- `BranchChoicePopover` (`apps/web/src/lib/container`): a host, not a list. It reads the draft's `BranchChoices` and the workspace's sources and shows the kind of branch as radios (`ProjectBranchChoice`) over the list, which is `Picker`. Its three sites would otherwise each repeat that reading.
- `ActionCard`, `IntegrationRow`, `ConnectionStatus`, `ReferenceNode`, `ConflictNotice`, `OpenCriteria`, `DiffFile`, `PlanSteps` (`apps/web/src/lib`): domain compositions drawn by `Card`, replacing `ChatActionCard`, `IntegrationCard`, `ConnectionCard`, `ReferenceCard`, `ConflictCard`, `OpenCriteriaCard`, `DiffFileCard` and `PlanCard`, which are gone from `packages/shared/ui` with `PageCard` (now `Card page`). They hold the wording and states of one thing (a form behind an offer, a key being replaced, a picture that fails to load).
- `PlanPicker` and `LinkedCard` in the spec's table do not exist in the code: nothing to merge.
- `SidebarContainerRow`: a project's live row (status from its agent, progress bar, quick actions, rename, multi-select, hover card); `ResourceRow` draws one reference, this drives a project.
- `ViewRow`: a view's toolbar row, not a row of a list.
- `SheetTabs` and `CanvasTabs`: a tab of the old canvas strip is renamed in place and has a menu; they go with `?canvas=1`, not worth a `Tabs` setting first.
- `ComposerChips`: the composer's context row (group popover, "+", drop hint); each chip in it is a `ResourceChip`.
- `githubPillHtml`: chat replies are HTML strings, which cannot mount `ResourceChip`.
- `mentionChipHtml` and `MentionChip`: a mention inside a chat message, the same markup from a string (replies) and from a component (a person's message); `ResourceChip` is a block-level chip with drag and remove, too heavy inside a line of text.
- **Component pairs.** Of the eight pairs that looked duplicated, only the discard-changes dialog was one; the others differ in what they do (settings tabs, member vs public-link sharing, environment save models, sheet tabs, single vs multi agent pickers, action cards vs hover toolbar, insight cards vs SQL results).

### Boards instead of one canvas

- **(121)** Closed for boards: a board opens on a doc, and its files are listed by kind in its Files panel (docs/public/features/canvas.md → The Files panel). The list view of a tab stays only on a board's old canvas (`?canvas=1`).
- **(122)** Nested canvases, obsolete for boards: a board has no canvas, and a group became a heading with a Cards block. It would only stand for a project's canvas.
- **(123)** A hub at the centre of the canvas, obsolete for boards (no canvas); only a project's canvas could have it.

## Built

### Smaller, cleaner, faster

- Phases 0–4: line counts, untracked codegen, knip (`check:unused`), the 0.60.0 runner floor, one copy of each helper, and stateless components (`check:stateless`, whose baseline is now empty: the chat panels share one set of card, crew, together and agent-account states per workspace (`chatPanelStatesOf`), and the chat feed keeps its open pictures as `ui-state`).
- Phase 5: the API engine, containers, runner routes, app lifecycle and merge queue, the runner's CLI, `runner.ts`, doc store and git helpers, and the web canvas, rich editor, chat state, chat panel, workspace layout, composer and sidebar are split along their systems.
- Phase 6: the test policy in `docs/development.md`; tests that restated constants, compared wording in unit tests or read source and config files are gone; shared fakes and temp-directory helpers; `bun run test` runs the API suite in parallel (about 45 s).
- Phase 7: `bun run release` builds the runner, web, desktop and images once and publishes to GitHub, S3 or a directory; one `VERSION` file, one `compose.yml` with profiles, generated `.env.example` files, thin workflows.
- Phase 8: a windowed chat feed (at most about a hundred messages drawn, `e2e/chat-long.test.ts`), one shared clock, socket events instead of web polling, API work behind one leader-elected scheduler, the Docker Engine API in the runner instead of `docker exec`/`stats` spawns, a file-cache LRU, and the runtime decision (decision 28, `docs/decisions/028-runtime.md`), with before and after numbers in `docs/perf-baseline.md`.
- Phase 9, in part: `CONTRIBUTING.md`, a one-screen README, `THIRD_PARTY_LICENSES.md` generated by `bun run licenses` (checked by `bun run check`), and a gitleaks scan of the whole history.

### Mods

- Mods step 1 (local and By Yard mods, drafts, views, `yard mod`) and step 2 (secrets, outside calls, signed webhooks, schedules, Report broken, mods from GitHub with `.yard/mods.lock`, publishing, project events, the Jira mod): docs/public/mods/mods.md.
- `script` and `ai` steps, OAuth, per-project mods. `script` runs as a fresh job in the project's box; `ai` asks the agent as the person who ran it, with a checked schema; `needs: oauth:` signs in with PKCE and keeps refreshed tokens as sealed secrets; a project turns mods on and off under "Mods for this project" in its menu, and each view a mod adds to a project is a tab of its own, under the name the mod gives it; its own `.yard/mods` folder is read, by the chat too. The Pulse mod (docs/public/mods/examples/pulse) is the worked example. A run that writes or reaches an `ask` step needs a server-issued approval (5 minutes, single use, bound to the action, its inputs, the place and the person, only for someone who may run it); `approved: true` alone is refused, and the web confirm, ⌘K and `yard mod run --yes` get one. The Jira mod syncs every 5 minutes (`jira.poll`, a `script` step that pages Jira's `search/jql` from a cursor kept per workspace, plus **Sync Jira now**).
- A mod is its folder. The id it runs under is its folder's name (or the name it was installed as, `yard mod add --as`): `rebaseModFiles` renames the kinds, actions and systems the manifest declares, so a copied folder is a mod of its own with its own data. A feature is whichever mod says `"feature"` in `mod.json`; `FEATURE_DEFS` names no mod. The pages' code moved into `mods/<mod>/pages/` (file path = address, `[x]` = `params.x`), drawn by the workspace's catch-all route; the 23 empty `+page.svelte` routes that reserved their addresses are gone, and an address no page has shows **No page here**. `mods/` is a workspace package that imports Yard's UI as `@yard/web/lib/*`. Studio reads its kinds, actions and settings through the mod it is drawn for.
- Everything a By Yard feature serves lives in its folder. Code only one mod's pages use is in `mods/<mod>/lib/` (imported as `@yard/web/lib/*` the other way round), and the web build uses a `paths` entry in its own tsconfig instead of the deprecated `kit.typescript.config` hook. Each mod's `nav` rows in `mod.json` give the sidebar, ⌘K's "Go to" and the phone tab bar their rows, with a badge from `badge` (a count of entities) or the mod's `lib/Nav.svelte`. Its REST routes are `mods/<mod>/api/*.ts`, imported through a generated static list (`apps/api/scripts/mod-routes.ts`, run by codegen, the API image and the release build), and a route a mod adds belongs to its feature, so `FEATURE_DEFS.routes` keeps only the feature routes the core still serves. Only By Yard mods run API code.
- The By Yard features' pages are their mods' views: each `views/page.json` draws Yard's page with a `module` element (`yard:<mod>`, loaded by dynamic import only when drawn, `apps/web/src/lib/mods/modules.ts`), the routes draw nothing, and a copy of the mod can change the body. Frames keep values with `yard.kv.get/set`: docs/public/mods/views.md#modules.
- Round 3, Tickets and Local models as imported mods. Core gained only generic extension points: mod agents (`agents` in `mod.json`, run through the ACP bridge, with `env` from setup answers and `network: setup key.input`), consent for `read: <kind>`, `agent: <name>`, `core.task.*` and `core.project.*`; Yard's `core.task.create|set|start` and `core.project.approve|reply`; rules listed as agent entities; `nav` rows with a counted `badge` query and a `hover` view; frames from a mod's `.html` file with `yard.query`, `yard.watch`, `yard.open`, `yard.me`, `yard.theme` and the app's tokens (frame SDK v2); a `call` step with `each` and `if`; a `query` step that reads Yard's kinds as views do. `mods/tickets/` (a board frame, a needs-you row, start-when-free dispatch, `tickets.add`, `tickets.from-notes`) and `mods/local-models/` (an OpenAI-compatible server as an ACP agent) ship no Svelte, API code or build: `apps/api/src/v1/mods-imported.test.ts` installs both from their files as imported mods and checks core names neither. Docs: docs/public/features/tickets.md, docs/public/features/local-models.md, docs/public/mods/reference.md#agents.
- Frame SDK v3: `yard.compose(spec, onsubmit)` opens Yard's own sidebar (full screen on a phone) with a title, the Docs editor (uploads and `@` references) and a frame's fields, so a sandboxed frame writes without a `<form>`. A frame's `yard.open` addresses open under the workspace it is in. The Tickets board adds and edits tickets through it, and `core.task.start` gives a ticket's files and references to its project as context. Docs: docs/public/mods/views.md, docs/public/features/tickets.md.
- Frame SDK v4: `yard.project(id)` gives a frame that may read projects where one stands (state, progress steps, criteria, report, attachments, screenshot paths), and `yard.image(project, path)` one of its pictures as a `data:` URL, since a frame cannot load the app's files. The Tickets drawer has a **Project** tab built on them, opened by default while the agent works. A ticket is planned first: New ticket no longer starts it (its Start choice is gone); **Start now** and **Start when free** are in the drawer, and **Don't start yet** takes a queued ticket back. Docs: docs/public/mods/views.md, docs/public/features/tickets.md.
- An imported mod is asked for consent even when its `mod.json` says `"by": "yard"`: only the folders shipped in `mods/` are allowed what they list. Frames named by a checked view are inlined again (`modFrames` read only the written shape). A frame reads its mod's needs when it calls, so a page drawn before the mods finished loading is no longer refused what its mod lists.

### The workspace and its canvas

- **Undo after a bulk delete** (round of 2026-11-11): no confirm for Delete on the Files list's bar (desktop and phone), the sidebar's selection (docs, prototypes, sheets) and a sheet's Remove from sheet; the toast offers Undo for 10 s (held while pointed at or focused), ⌘Z/Ctrl+Z while it shows (`apps/web/src/lib/state/undo-delete.svelte.ts`). Docs, prototypes and blocks are restored in their shared document; sheets and uploads are a delayed commit (a sheet's delete drops its row and archives its files, an upload's is `rm`), so other viewers still see them for the 10 s, and a tab killed without `pagehide` leaves them undeleted.
- **Boards kept apart for the agent.** A chat keeps its board and the doc it was started on (`chat.board_id`, `chat.doc_id`), and a board's chats are its tabs, listed by doc (docs/public/features/canvas.md → Chats belong to a doc).
- **Sheets (186).** Spreadsheet-style tabs under the workspace canvas, each sheet a document of its own. A block can be shown on other sheets as a mirror (same block, its own place, turned off per sheet), the chat and Create spec take their context from the sheet that is open, and a board (with every tab of it) can be restricted to some people. A project keeps one canvas.
- **Block handling (116–120).** Icons and the "…" menu on the block action bar, the preview switch, copy and paste (same workspace fully; notes, links and groups across workspaces), the Add menu and the mode icons.

### Agents

- **Checked edits.** `yard edit` (`docker/box/yard-edit.ts`), the prompt rule, Claude Code's edit guard (`docker/box/yard-edit-guard.ts`), edits as removed and added lines in chat, and `node_modules` out of the history repos.

### Hosting

- **Hosting on runners (140).** Hosting is a feature of a runner, turned on in its settings, with domains proven by a DNS TXT record and free names on the public edge (`yrd.sh`) reached by a tunnel or by proxy, TLS (manual, http-01, dns-01), apps, and proxy mode ([hosting.md](hosting.md)).
- **(145)** Metro as a `service` app with a `link` address, a migrate `release` step, links and dependencies across repositories, and device links shown as QR codes ([hosting.md](hosting.md#what-an-app-is)).
- **(147)** `database` apps (Postgres, MySQL, Redis) with a named volume, credentials sealed once (`hosted_db_credential`), bound by `databases`, reset with or without data, and a read-only data browser.
- **(149)** Environments of a workspace, from a branch per repository, with addresses, network, data and env of their own, that follow their branch, on the Apps page ([hosting.md](hosting.md#environments)).

### Built, with a manual check still open

Each of these still has a check by hand under "Needs a manual check" in the roadmap, which refers to it by the number
in brackets.

- **Box driver abstraction, Docker driver and the box image** (29)
- **Object storage: presigning, org bucket config, uploads and runner sync** (33)
- **Package the runner for servers and desktops** (34)
- **Read-only mode when the runner is offline** (46)
- **GitHub App (config, install, webhook, installation tokens)** (47)
- **Per-user GitHub connections** (48)
- **Agent credential vault and the CLI login flow** (54)
- **GPU passthrough and the desktop runner profile** (66)
- **Compiled runner for macOS, Linux and Windows, served by the API with a one-line installer** (74)
- **Install modes: Docker (default, one container per workspace, home at `/home/yws-…` inside it) or direct on the machine (confirmed, not containerized; one POSIX user per workspace as root on Linux)** (79)
- **The runner as a compose file (`/runner-compose.yml`, generated by `runnerCompose()`), connected with `docker compose run --rm yard-runner connect`** (80)
- **Email delivery through SMTP or Resend (`EMAIL_TRANSPORT`), never failing the request that caused the mail** (94)
- **Agent accounts by API key: a key instead of a CLI sign-in, sealed like one, handed to the CLI for the turn only** (95)
- **Limits and usage: CPU and memory ceilings per workspace (`--cpus`, `--memory` with swap capped, applied at a container's next start), live usage from `docker stats`, disk per part of the home,…** (101)
- **Block action bar with icons and a menu** (116)
- **Copy and paste blocks** (117)
- **A smaller toolbar: "Add ▾" opens a menu (Note, Link, Repository, Group; `data-tool='add'`, the repository picker hangs from it) and Upload sits beside it, then Organize, Undo and Redo; the…** (119)
- **Select and Hand in the top controls have their own icons (`pointer`, `hand` in `packages/shared/ui/icons.ts`) before their labels; V and H stay, and are in the tooltips** (120)
- **Docs at `/docs` in the web app, rendered at build time from Markdown in `docs/public/` (format in `docs/public/README.md`): `apps/web/src/lib/docs/docs.ts` reads every page (`import.meta.glob` as…** (131)
- **Storage buckets** (132)
- **Email through Postmark** (133)
- **API keys** (134)
- **Runner device pinning** (135)
- **Direct runner domains: terminals and file downloads** (136)
- **Admin panel** (137)
- **A Feedback button: an icon in the workspace's top bar, and on a phone a "Send feedback" row in its Menu panel…** (138)
- **The `yard` CLI beyond runners (`apps/runner/src/cli/`; `cli.ts` stays the entry point and dispatches to it): `yard login [--server] [--scopes] [--no-browser]` (the device code from step 134: prints…** (139)
- **Hosting on runners: domains by TXT, TLS (manual, http-01, dns-01), apps, the public edge with tunnels and proxy mode (hosting.md)** (140)
- **Comments** (141)
- **Scale-out API, first part** (142)
- **Legal pages from Markdown** (143)
- **A chat's agent in an attachable terminal, CLI sessions kept per chat, owner-only chats with summarize and continue, sign-in in a terminal** (187)
