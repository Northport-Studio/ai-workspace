# Screens and states

Each section names the states to build and the components (from
`packages/shared/ui`) it is made of. The principles in [README.md](README.md)
apply to every screen.

The app says **project** for the thing a person creates per task, and
**doc**, **prototype** and **canvas** for what the workspace holds itself
(there are no boards); component names keep `Container` and `Canvas`.

## Marketing (`/`)

One column, at most 1080px wide, 18px text, on the canvas's ground
(`bg-bg-subtle`) under a granite band.

- Header (stone): logo, Docs, Security; Sign in and the outlined "Join
  early access". It scrolls with the page; no blur.
- Hero, in the granite band (`.frame-stone`): one sentence that says what
  Yard is (`text-display`, normal tracking), one supporting sentence, "Join
  early access" (lichen) and "Read the docs" (outlined on stone), the early
  access note. Under them a real screenshot of the workspace, in the page's theme
  (`Shot raised`, images from `bun run capture -- --marketing`), pulled up so
  it breaks out of the band, with the overlay shadow.
- How it works: one light sheet with a row per step, the title left and the
  text right, 1px dividers. No numbers, no screenshots.
- Security: two columns, the heading and lead left, the definition list in
  two columns right, one sentence and a doc link per item.
- FAQ: `<details>` with 44px summary rows and a disclosure icon.
- Closing: left-aligned heading, lead and "Join early access".
- Footer (stone, the width of the window): Docs, Privacy, Terms, Sign in,
  and the theme switch (the chosen theme a lichen fill).
- Pricing and the legal pages have the same stone header and footer; legal
  pages use the docs article styles (`lib/docs/prose.css`).

## Docs (`/docs`)

- Header (stone): logo with "Docs", the search field (`/` opens it; the shared
  `CommandPalette` over an index built with the site), API reference,
  Website, Sign in.
- Three columns: the sidebar (Start, Tutorials, How-to grouped by task,
  Reference, Install; the current page a lichen fill and `aria-current`),
  the article (72ch, 18px), and "On this page" on wide screens, the heading
  being read marked with an olive line. Below that the
  list is a disclosure above the article; on a phone the sidebar is behind a
  labelled "Menu".
- Code blocks have a language head and a "Copy" button over a stone body
  with the dark syntax colours; a note is a lichen wash with an olive edge, a
  warning yellow, each with its word; Previous and Next without arrows.
- API reference: methods as word tags, tables that scroll by keyboard too.

## Auth and setup

- `AuthShell`: a stone page with the logo, a centred 400px light card (12px
  radius, the page's theme) and Privacy and Terms under it. Sign-in actions
  are full-width 44px buttons; the wizard's steps sit on stone beside a light
  card.
- Setup wizard: "Step 2 of 5: Connect GitHub" as the page heading, Back and
  Continue buttons.

## The top bar (organisation and workspace pages)

`TopNav` with `NavMenu`s, the same layout on every page:

- Left: the logo, then two switchers, organisation / workspace. On
  organisation pages the second reads "All workspaces" with a count of the
  projects that need you.
- Middle: the level's menus. Organisation pages: Runners, Settings.
  Workspace pages have none: the sidebar lists the places. The one you are in
  has a lichen underline (the bar is stone) and `aria-current`.
- Right: Search (⌘K, the command palette), Notifications, the account menu
  (Account settings, Appearance, Sign out). Workspace pages add who is here,
  Feedback and "Invite" (the share dialog). Workspace settings are in the
  sidebar, not here.
- Every menu: a search field (`/`), cards for the items as filled tiles
  (status, one line of detail, the current one darker with "Open"), a side
  column of actions and one sentence on what the menu is for. Opens on click,
  Enter or Space; arrow keys move; Escape closes and returns focus. One open
  at a time.
- On a phone the menus fold into one "Menu" button; Search moves into it.
  In a workspace "Menu" also lists Insights, Apps, Files,
  Repositories and Workspace settings.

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

Workspace, organization and account settings are dialogs over the page that
was open, not pages. Workspace and organization settings share one shell
(`SettingsDialogShell`, 880 × 620): the title with whose settings they are
under it and a close button, a tab rail at the left (184px; a scrolling strip
on top and the whole window below 640px), the open tab scrolling at the
right, and a foot. Organization settings ("Organization settings", the
organization's name; General, Members, Billing, Repositories, Models,
Integrations, Storage & git, and for admins Usage and API keys) save per
section, so the foot reads "Each section saves its own changes" with a
secondary "Done". The address carries the open section
(`?org-settings=members`); `/{org}/settings/<section>` opens it over the
organization's home.

## Workspace shell

Every workspace page has the same frame: the top bar, the sidebar at the
left, the page, the chat, and the footer.

- The sidebar (`WorkspaceNav`) is a rail of places (`PlaceRail`) and one
  list beside it. The rail is 72px, stone (`.frame-stone`, `bg-bg-subtle`),
  with a rule at its right: a 48px row with "+" (Start work, a 32px accent
  square aligned with the list's header), then Home, Work, Library, Chats,
  Files, Live and Feedback as an even ladder on a 64px step, each a 32px
  icon square with its name right under it. Only the current place's square
  is lit (the lichen fill); its name turns semibold. Badges sit on the
  square's corner: a warning count on Home (what needs you), counts on Work
  (projects at work), Chats (unread) and Feedback (new), a red "!" on Live
  while a monitor fails. Under one rule at the foot: Repositories, People
  and Settings, 36px icon buttons, the runner's dot on Settings (ok or
  danger). A page belongs to one place: Home; Work (the Work page and a
  project); Library (Docs, Prototypes, Canvases, a doc, a prototype, a
  canvas, an investigation, a goal); Chats; Files; Live (Monitors, Insights,
  Apps); Feedback. A place goes to its page (Library to Docs, Live to
  Monitors) and shows the list when it was hidden; a dragged row held over a
  place opens it.
- The list (280px) has a 48px header with the place's name, "+" (a menu in
  the Library), and "Hide the list" (⌘\, ⌘B). Then, by place: Home: Needs
  you (each row a second line, "Project · Answer the agent", and a warning
  dot), Pinned, Recent (Workspace chat last); Work: All / Mine chips, then
  Needs you, Working (a blue dot), Ready to merge, Drafts (folded), and
  "Closed projects"; Library: "Filter the library" (`/`) and a chip per
  kind, then Goals, Docs, Prototypes, Canvases and Research, three rows each
  (and the open one) with "All n …" in the accent text; a canvas: a back
  link to the Library, "Find on this canvas" and "On this tab"; Live:
  Monitors (failing first, "failing" in the danger colour, else a green
  dot), Apps ("running") and Insights; Chats: Workspace chat and Unread;
  Files: Pinned files; Feedback: Sources and State with their counts.
  Section headings are small, semibold and muted with a chevron that folds
  them (kept). "Customize sidebar" at the bottom of the list hides and orders
  the rail's places and the Library's kinds. Hidden, only the rail stays;
  under 900px the rail and the list are a drawer.
- Every doc, prototype, project and research row is draggable (a `yard/ref`
  payload, into the work composer) and has a ⋯ menu (`NavItemMenu`, 300px):
  a head with the icon, the title and "Doc · Launch · 3 references"; three
  tiles, "Start work", "New chat" and "Open beside"; "Use it as context":
  "Add to the open composer" (only while one is open), "Mention in this
  chat" and "Reference in…", a searchable list beside the menu under "Open
  now" and "Docs" (or the name of a restricted set of docs); then Copy
  link, Rename, Duplicate (docs), Tick the whole doc (docs), Archive or
  "Close project", and "Delete…" (docs) in the danger colour.
- The list is 280px wide and resized by its right edge, from 200px
  to 480px and never more than a third of the row: drag it, or focus it and
  use the arrow keys; a double click or Home gives the default back. The
  width is kept per browser, like the chat's. Nothing in it scrolls
  sideways.
- On a canvas, "On this tab" is the list: the open canvas's outline as a
  tree; a click selects the block and brings it into view. "From the
  Library" under it (folded at first) holds the docs and prototypes, to drag
  onto the canvas.
- Repositories and Settings open the workspace settings dialog on their tab
  (General, Repositories, Runner, Resources, Processes, Projects, Access,
  Field access); People opens the share dialog.
- A bare workspace address opens the place the person was on last (kept per
  browser), else Home. Keys 1 to 3: Home, Work, Monitors.
- ⌘J on any workspace page opens the Start work composer (below); the top
  bar has no button for it.
- The chat is a column at the right from 1150px, a panel on the bottom bar
  below that, a sheet on a phone. Its context line names the place
  ("Context: this project", "Context: this stat"). A block's own log opens
  in the same panel, titled with the block.
- A page with its chat (`PageWithChat`: the spec page, the project page, an
  investigation's tab, Insights) has the chat as a fixed column from 1150px:
  no minimise button, never floating, resized by its left edge. Below
  1150px it is a sheet opened from the chat button. Such a page has no chat
  button while the column shows.
- Footer: the commit and branch, unsaved changes, Files, Git, Terminal, then
  the runner and "Connected".
- On a phone: a bottom bar of three places (Home, Work, Monitors) with the
  chat button above it; the sidebar is a drawer from the top bar. Every
  canvas opens as a list and nothing scrolls sideways.
- The Files page (`/files?path=…`, the file dialog's "Open beside"): a head
  with the title, "Find a file" and "Upload"; a tree with two headed parts,
  "Workspace files" (prototypes are under `prototypes/`) and "Repositories"
  with a count, each repository a row with its branch at the end that
  unfolds to its files. A repository file is read in place of the editor
  under a line with its breadcrumb, a branch chip, "Read-only", "Open on
  GitHub" and "Add to canvas". The bare `/files` opens the Files panel on
  Home instead.

## Home (`/home`)

One column up to 880px.

- With the guide hidden or complete: the heading "What do you want to work
  on?", the work composer inline (below; the same draft as the Start work
  composer, three rows, the placeholder "Fix the overlap in the sign-in
  dialog. Plan the onboarding flow. Find out why sign-in is slow."), then two
  lists.
- "Needs you": projects waiting for an answer (`WorkRow` with "The agent asks
  a question" and "Answer") and done ones waiting for a review ("3 of 5
  criteria done", +/− counts, "Review"). Answers first. Empty: "Nothing waits
  for you."
- "In progress": working projects ("4 of 9 steps done", +/− counts, "Open")
  and running investigations ("Investigating", "Answers in its own doc",
  "Open"). Empty: "Nothing is running right now."
- Loading: one line with a spinner, "Loading what is under way." With both
  lists empty the page shows only the composer.
- While the guide is open, Home is the guide (`GettingStartedGuide`): "Get
  started with <workspace>", "Ten small things a workspace does. Do one of
  each, in any order.", "2 of 10 done" and "Hide the guide". Three groups of
  `QuickStartRow`s: "Bring things in" (Connect a repository, Add context,
  Invite someone), "Ask for something" (Work now, Write a spec, Prototype,
  Investigate, with "The same field every time. You choose what comes
  back."), "Keep it running" (Add a monitor, Read your numbers, Host an
  app). A row is done from what the workspace holds; a done row has no
  button; only the first open row's button is primary. A row of "Ask for
  something" brings the work composer up over the guide, under "What do you
  want to work on?", with that mode chosen (Write a spec: Work with "Create a
  spec first" on). With the runner offline the rows that need it are off, and one
  line says why. Never a modal. `/start` redirects here.

## The composer (`Composer`)

One component for every box a person writes in to reply or to start
something, in two variants: `chat` and `work`. There are no page-specific
copies. Both are always rich:

- The text field (grows up to ten lines, then scrolls; paste and drop
  attach), the context chips (`ComposerChips`: icon, title, the remove
  button; an accent chip for the page itself, "This doc";
  a trailing "+"), then attached files as chips with their upload
  percentage, a failed one in the danger colour with "Retry".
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
- A row under the text: the modes (`WorkModes`, a radio group: Ask, Work,
  Prototype, Investigate, and Refine only on an open prototype round, with
  the round as a chip over the text, "Round 24 · 6 comments"). Work starts
  in the workspace; there is no target to choose.
- In the toolbar: "Specify" (Prototype; opens `SpecifyPrefs` over the row:
  Kind, Directions, Look, Also show, "Reset", and "Left as it is, it would
  make …") or "Create a spec first" (`SpecFirstToggle`, Work), and the one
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

### The Start work composer (`WorkDock`)

The work variant floating at the bottom centre of any workspace page, up to
760px wide, with the overlay shadow. Not modal: the sidebar, the page and the
chat stay usable, and it stays with its draft while the person moves around.

- ⌘J opens it (or focuses it, or brings it back); on Home, and over a canvas
  while its bar shows, ⌘J focuses the composer on the page instead.
- Head (`WorkDockHead`): a grip to move it, "Start work · stays here while you
  look around", Minimise and Close. Escape minimises.
- On a doc not in its context: an information band, "“<doc>” is not in
  context. Work starts only from what you add here.", "Add this doc" and a
  dismiss button.
- Minimised, or closed on a doc, an overview or a prototype's page: the
  floating "Start work ⌘J" pill (`StartWorkButton`), "Start work · draft"
  with a dot while something is written; on a prototype's page with a round
  open, "Refine or start work".
- On a phone it is a bottom sheet.

## Context picker (`ContextPickerDialog`)

A dialog, 1080 by 660; a sheet on a phone. "Add blocks" from a project,
"Context for this project" from the Write spec dialog, "Context for this
question" from Insights. (The work composer's "+" and "From the workspace"
open "Context for this work", `ContextSelectorDialog`, one list of
everything the agent can read.)

Both dialogs are built from the same pieces in `packages/shared/ui`:
`PickerBar` (the search and "Selected only"), `PickerRow` (a row of a list)
and `PickerChips` (the foot's chips).

- Under the heading, as in "Context for this work": a search ("Search by
  name") and "Selected only (N)". They narrow the lists; on a canvas, the
  blocks they leave out are faded and Select all skips them. A list with
  nothing left says so, with "Clear the search".
- Left (212px): "Docs": the workspace's docs ("Library") and any restricted
  set of docs kept apart; "Canvases"; "Whole things": Repositories,
  Monitors, Insights, each with its count. What is chosen in a
  place shows as a lichen pill ("2 selected", "Whole").
- Rows (a library's items, a whole thing's blocks): a checkbox, the icon, the
  name in the body font, then its kind as a tag right after the name (and
  where it is, for a whole thing). A picked row is tinted lichen. A row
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
  picked · Clear" while something is ticked, "Start work", "Add repo",
  "Add reference", "Chat N" (only while the chat column is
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
  `ChatTabs` 48px tall, with icons for a project's or a prototype's tab, the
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
  "TypeScript, 182 lines, 5.4 KB" and "edited 2 h ago by Henrik", the first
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

## An investigation's tab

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
  step" cards (`ChatActionCard`): a title, one sentence, and the same three
  buttons, the suggested one first and primary.

## Projects (`/projects`)

One column up to 820px.

- Header: "Projects", "5 open, 2 need you. Each one is an agent in its own
  branch, with its spec and its chat.", and the primary "New project", which
  opens Home.
- "Find a project" once there are more than three.
- Groups in this order, each a small muted heading over its rows: Needs you,
  Drafts, Ready for review, Running. A row carries the project's status
  word, its progress and +/−, and one button ("Start work" on a draft,
  "Resume" on a stopped one). ⌘/Ctrl-click and Shift-click select several;
  a bar under the list then offers "Queue for merge".
- "Merge queue" with its count and Pause (or "Merge queue paused" and
  Resume), unfolding to the queued projects.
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

## Spec page (`/c/{project}`, while the spec is written or reviewed)

A project made with "Write a spec" opens here until work starts.
`PageWithChat`: the spec at the left, the project's chat at the right.

- Header: "Projects / <name>" (the name is renamed in place), one `Status`
  ("Writing spec" in the information colour, then "Spec to review" in the
  warning colour), at the right "Planned by the agent 2 minutes ago. Saved."
  and "More", which holds Files, Git, Terminal and Apps here.
- The request as a small card: the avatar, "Your request, 2 minutes ago",
  the text (cut to three lines with "Show all of it") and "4 in context".
- The spec in the block editor at 18px with a 72ch measure. While it is
  written, what the agent is doing right now.
- The chat column has two tabs, "Chat" and "Context 4". Context lists the
  linked blocks (`ProjectRow`: kind tag, title, where it is from, remove),
  attached files ("Attached by Alex, 1 hour
  ago"), with "Add blocks" and "Attach" at its head and "The agent
  reads what you add at its next step." under it; then "Repositories" with
  "Add a repository". The chat's placeholder is "Say what to change in the
  spec".
- Foot, a bar on `bg-subtle`: "Nothing is built until you start. The agent
  then works in its own branch of <repository>.", Discard (ghost) and the
  one primary, "Start work"; full width on a phone.

## Project (`/c/{project}`, once started)

`PageWithChat`: the page at the left (up to 1280px), the project's agent
chat at the right. No canvas and no floating action bar.

- Header: the name (`text-h1`, renamed in place) and one `Status`; at the
  right the links Files, Git (with the pull request numbers), Terminal and
  Apps, then "More". On a phone the links are in "More". Under the name:
  "Started by Alex from 2 blocks in the canvas Dev, 3 hours ago." and
  "Open it".
- `StageTracker` (bars): Spec, Work, Review, Merged. Review is a done
  project with something to commit, push, open or merge; Merged is every
  pull request merged.
- While the work is not done, one bordered row with what moves it on
  (`SpecActionBar`, flat): working ("Agent working: <step>", Stop), needs
  input (Stop, "Answer the agent"), stopped (Back to draft, Mark done,
  Resume). One primary button.
- Cards (`PageCard`) in two columns where the page's own column is 720px or
  wider, else one. Left: Spec, Progress, App. Right: Context, Changes, Git.
  - Spec: the goal (up to six lines), `CriteriaProgress`, "Open the spec".
  - Progress: "5 of 12 steps", then `PlanBar` with its legend ("5 done,
    42%", "3 in progress, 25%", "4 left"): green for done, blue for in
    progress, the rest left; yellow while the agent waits for an answer.
    Then the steps in progress (several at once) with the two done before
    them and the two that come next, each with an icon and a word (Done, In
    progress, Needs your answer, Not started); "Show 5 more steps" and
    "Plan and progress". The project's row and the plan under the opened
    spec draw the same bar from the same count (`projectPlan` in
    `apps/web/src/lib/container/progress.ts`); the plan lists each phase as
    a `<details>` with "0/4 done, 2 in progress" and a `Status`, open while
    it has work under way. No phase is "the current one".
  - App (only with a started app): the address in mono, the state, an open
    link; "Open Apps" when there are several.
  - Context: the linked blocks, attached files and the
    repositories ("main, as a worktree", "main, read-only"); "Add blocks"
    and "Attach" in the heading; "The agent reads what you add at
    its next step." Empty: "Nothing is linked."
  - Changes: the file count and +/−, the three most changed files in mono
    with their +/−, "Review all 12 files" to the Git view (to Changes by
    structure once the project is in Review). Empty: "No changes yet."
  - Git: the branch in mono, then the steps "Commit the changes" (only when
    files are uncommitted), "Push the branch", "Open a pull request" and
    "Merge", each with one line of state and a done, next or later icon.
    Before the work is done: "These steps open when the work is done." Once
    done, the `doneBar()` ladder under the steps holds the page's one
    primary button, with a conflict or open criteria as a card above it.
- Under the cards, sections (`ListSection`): Worktrees, one row per
  repository (name and branch in mono, changes, the one state that needs a
  look, the pull request, "Git"; a read-only one has "Make writable"), with
  "Add a repository"; and "Made by this project" (monitors with "Merge N
  into the workspace", prototypes), not drawn while there are none.
- The chat: headed "Agent" with the project's status at the right;
  placeholder "Steer the agent, or ask about the work". Steer and Stop are
  the composer's.
- The opened spec (`?open=spec`): `SpecPanel` along the right of the page,
  beside the cards (the whole page where that would be too narrow), the
  block editor at 18px with a 72ch measure, the plan and progress under the
  text.
- A finished project: its sections read-only, "Finished 2 days ago" as
  its status and "Reopen" as the one primary button in the header.
- Review digest (a project in Review, under the report and the Git and
  Changes cards): `ViewTabs` "Review brief", "Changes by structure 77
  files", "Plain diff +12,496 −70", kept in `?review=`; a repository
  `Select` beside them when the project has several. While the runner
  computes it: "Reading the pull request by structure on the runner." with
  a `Spinner`.
  - Review brief: `ReviewHeadline` ("12,566 lines changed. Read 149
    closely." and the parsers used), `WhatChangedCard` (the agent's bullets,
    "Explained by the agent from the diff"; hidden until it answers),
    `BeforeDeployCard` (typed rows with a word tag, the paths in mono, the
    `.env` snippet, "Copy as checklist"), `ReadFirstList` (a tick, the
    symbol in mono, the kind as a word on a tint, one sentence, the path,
    the reach; a row opens in place to `StructureDiff` with Mark read, Ask
    about this and Plain diff), `EverythingElse` (a bar of line counts with
    its legend written out, groups with a badge: Read by module, Skim,
    Covered above, "✓ 7 proofs hold"; a fold opens to `ReviewMeaning` and
    its proof). Foot: "The plain git diff is always one tab away, and every
    fold opens to its lines."
  - Changes by structure: stat tiles (Changed, To read closely, Before you
    deploy, Folded with proof, and "Moved or repeated, estimated"), a
    banner naming files read as lines, `Segmented` filters with counts,
    "You've read 2 of 6" with a meter and "Ask the agent", then
    `ReviewLedger` (columns Change, Kind, What it does now, Reach, Lines,
    Read as; groups as rows; folded rows show a stack instead of a tick;
    stacked rows below 900px of its own width) and `ChangeDetailPanel`
    beside it from 1100px (below it under that): kind, path, sentence,
    `StructureDiff` or By meaning, Who calls it (Direct, Through,
    Measured), Mark read, Ask about this, Plain diff. Keys: j, k, Enter, x.
  - Plain diff: `DiffFileCard` and `DiffLines` of `git diff <merge base>
    <head>`, the first four files open.
- Files, Git and Apps are views: "Project page" at the top left of their
  toolbar row leads back.
- Files, Git, conflicts and apps: the same tokens; code in Atkinson
  Hyperlegible Mono at 14px; diffs with +/− signs as well as colour;
  conflicts with "Keep theirs" and "Keep yours".
