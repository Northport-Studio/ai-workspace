---
title: "Boards: docs and files"
slug: features/canvas
description: A board opens on its docs and projects, with its docs in the sidebar and its files by kind in a Files panel, a composer that reads what is ticked, chats per doc, Uploads, and the canvas projects keep.
section: How-to
group: Plan on the board
order: 1
updated: 2026-10-14
covers:
  - apps/web/src/lib/board/**
  - apps/web/src/lib/editor/page-views.svelte.ts
  - apps/web/src/routes/(app)/*/w/*/b/*/uploads/**
  - packages/shared/ui/app/BoardFiles.svelte
  - packages/shared/ui/app/DocComposer.svelte
  - packages/shared/ui/app/UploadsTable.svelte
  - packages/shared/ui/app/MoveToPopover.svelte
  - packages/shared/ui/app/FilingRulesDialog.svelte
  - packages/shared/ui/app/FiledCard.svelte
  - apps/web/src/lib/canvas/**
  - packages/shared/ui/canvas/**
  - packages/shared/src/canvas/**
  - apps/web/src/lib/state/offline-edits.ts
  - packages/shared/ui/app/RequestField.svelte
  - apps/web/src/lib/workspace/request.svelte.ts
  - apps/web/src/lib/workspace/RequestFieldHost.svelte
  - apps/web/src/lib/workspace/ContextPickerDialog.svelte
  - apps/web/src/lib/workspace/context-picker.svelte.ts
---

A board is where a piece of work is gathered: what people said, the screens as
they are today, the code it touches. It opens on **All docs and projects**, an
overview of its docs and the workspace's projects, and nothing is opened for
you until you pick one. A **doc** is a page of text and blocks that grows
downwards; the board keeps everything else in its **Files** panel,
grouped by kind. A **composer** floats at the bottom of the doc, and of the
overview too: there, tick docs on their cards (or anything in the Files panel, or
add it with @) and start creating without opening a doc first. What you ask is
answered in the **chats** on the right, each kept with the doc it was started
on, or with the board when no doc was open. The boards are listed in the sidebar, under **Home**; everyone in
the workspace sees the same board, live.

The sidebar stays the same on a board: the open board unfolds in place under
**Boards** and lists its docs (and its investigations, with a dot while they
run), the open doc marked, with how many chats each has and **+ New doc** at
the end. A board's chevron folds or unfolds it without opening it; its name
opens it. **Boards** and **Work** fold from their headers, and a folded Work
says what needs you. The button on the Home row (or `⌘B`/`Ctrl+B`) collapses
the sidebar to its rail, and its right edge is dragged to make it wider.

## Docs {#docs}

A doc is text with the board's blocks placed in it: one block at full width
(a picture, a file with its preview, a code excerpt, a project with its
progress, a prototype), or several as **Cards**, a group that wraps three to a
row. The board's row in the sidebar lists them; **+ New doc** adds one. A new doc is
**Untitled**: once something is written in it, it offers three names (from
your own agent account), and takes the first one after five minutes if nobody
picks one. Its row says **naming…** until then. A new workspace has no doc:
its board starts on the overview, with **New doc**.

Each doc's row has a **⋯** menu: **Open**, **Rename**, **Tick the whole
doc**, **Archive** and **Delete…**. An archived doc leaves the list and
waits under **Archived** on the overview, where
**Restore** brings it back. **Delete…** asks first, and any doc can go, the last
one too: the board then shows the overview. The files placed in a deleted doc
stay in the board's library.

Type **/** on an empty line for **Blocks**: Cards, Image or video, File, Code
from a repository, Link, Project and Table, each with a line saying what it is.
They, headings and the divider only appear on an otherwise empty line. After
a space in a line of text, **/** offers **Mention a repository…** instead
("See /repo"), put in the line; inside a word (`a/b`) it opens nothing.
The menu filters as you type (`/car`); **Enter** inserts, **Esc** keeps what
you typed as text. Picking one opens a list of the board's blocks of that kind.

Drag a row from the Files panel into the doc: a line shows where it lands, between
blocks or between the cards of a Cards block. Drag a block's handle to move it,
and a card to reorder it. A block on its own (a picture, a file…) dragged onto a
Cards block, by itself or by its handle, becomes one of its cards. A file
dropped from your computer onto the doc is uploaded into **Uploads** and placed
where it was dropped; dropped onto a Cards block, it becomes a card there.

Click a card to select it: a picture or file pasted then goes in right after
that card. With the Cards block selected, or the cursor inside it, pasted files
go in as its last cards.

Each doc is a Markdown file on the runner, `docs/<slug>.md`: its title as the
heading, a placed block as `[[block:<id>]](label)`, a Cards block as a
` ```cards ` fence of them. Editing that file (an agent, or you in a terminal)
changes the doc for everyone.

Boards from before docs were moved once, for everyone: each tab became a doc
named after it, a group became a heading followed by a Cards block of its
members, and the other blocks are listed in reading order. An old link to a tab
opens the doc it became.

## The Files panel: files by kind {#files}

**Files N** in the doc's header (and the overview's) opens the board's files
in a panel on the right; it stays open from doc to doc until you close it.
It lists the board's blocks by kind: **Uploads** (with
how many are new), Images, Files, Notes, Links, Code excerpts, Research (as its
folders), Prototypes (with their round), Repositories and Projects; Specs,
Monitors and Stats when the board has some. Each group folds and shows its
count. **Find in this board's files** filters them, and a file dropped or
pasted on the panel's foot lands in Uploads. The Uploads page and a prototype
open with the panel. On a phone **Files** opens the same list as a sheet from
the bottom, and **☰** in the top bar opens the sidebar as a drawer.

**Opening and ticking are separate.** Clicking a file's name opens it in the
main pane, over the doc (a PDF paged, a picture, a note's text), with what it
is, the docs it is placed in, **Insert into <doc>**, **Tick for the composer**
and **Download**: it is not read by the composer until you tick it. A file
opened from a doc block, Uploads or a chat opens the same way. **← <doc
title>** at its top goes back to the doc; the chats beside it stay as they
were. On a phone the file takes the whole screen, with the same way back. Its box ticks it. A doc's box picks
the **whole doc**; the doc then says so, and a box in the doc's margin picks a
single section instead. The bar shows **N picked · Clear**.

**The page you are on is read without a tick.** The open doc (or the prototype
whose page you are on) is never ticked by itself, yet the composer reads it as
long as you are on it. Opening another doc swaps it for the new one; nothing
stays ticked from the page before. What you tick goes with it, and stays ticked
when you switch pages. A box in the open doc's margin narrows it to that section.

## The composer {#composer}

The composer reads the page you are on and what is ticked; with nothing ticked,
it reads the open doc and every block placed or mentioned in it (a repository
named in its text with **@** counts as its repository block, the same as one
dragged in). Its chip says what that is ("Launch and its 4
references"); open it for the list, with what is **not read**. **@** (or
**Add**) searches the board's docs and files to tick more. What the chip lists
is exactly what is sent.

Pick what should happen, then **Send** (`⌘↵`):

- **Ask** answers in the chat tab shown (a new chat on the doc when it shows
  another doc's chat).
- **Work** starts a project with what is picked; its tab follows its progress.
- **Spec** starts a project that writes its spec first, from what is picked
  (a prototype comes in whole, its pages copied in). The spec lives in that
  project, not on the board; its tab follows the project.
- **Prototype** makes a prototype. **Specify** sets this run's Kind,
  Directions, Look and Also show (empty states, errors, loading, dialogs); the
  next run starts from "Nothing set" again.
- **Refine**, on a prototype's page, makes its next round.

In **Ask** and **Prototype** the model pill picks the agent, model and effort
the message goes to; it is the same pick as the reply box under a chat and the
workspace chat. Work and Spec start projects with the workspace's default.

**Attach** takes files from your computer, the board, a link, a screenshot or a
repository, up to 50 MB each; pasting or dropping on the composer does the
same. Attached files are kept in **Uploads**, so the doc and later questions can
use them; a recording is transcribed. A file that is too large, or whose upload
stops, stays out, and the message can still be sent. While an answer comes,
**Send** is **Stop**. Offline, the message is kept as a draft and sent when the
connection is back.

## Chats belong to a doc {#chats}

The right column holds the open chats as tabs: a spinner while the agent works,
a dot for a new answer, and the doc's name when the chat is on another doc
than the one open (with a banner that leads to the open doc's chats). The
history (🕘) lists every chat of the board by doc, the board's own last. Opening
a doc brings up its chats; how many chats a doc has shows on its row in the sidebar. The
box under a chat replies in that chat, and is the same composer as the
[workspace chat](chat.md#commands-files-and-dictation): the model pill, the
paperclip (this device, a file in the workspace with `@`, or a screenshot),
the microphone, `/` commands, and **Queue**, **Steer** and **Stop** while the
agent works. Under a new chat it makes the chat when you send or attach. A
turn that could not finish offers **Retry**; one you stopped says what it did
and offers **Continue**.

Drag the column's left edge to make it wider or narrower, for a file opened
beside the chats as much as for a chat; double-click the edge for the default
width again. The width is kept in this browser across reloads. With the edge
focused, `←` and `→` resize it by 16 pixels and `Home` resets it.

## Uploads and folders {#uploads}

Everything uploaded, pasted or dropped lands in **Uploads** first, newest on
top, by day, with where it came from ("Composer, asking on Launch", "Dropped on
the side") and where it is used. Nothing is filed for you: **Move to…**
suggests the folder where similar files already are and the kind's own group,
lists the folders, and makes a new one. Moving keeps a block's id, so every doc
and chat that uses it keeps working; on the runner its file moves to
`files/<folder>/`. **Not moved yet** hides what was moved.

**Delete** (the bin on a row, or on the selection) asks first and says which
docs use the file, since they lose it. The toast's **Undo** brings it back.

## How the agent files things {#filing}

Each board has **filing rules** (Markdown, edited from **Uploads → … → Filing
rules** or a reply's **Edit rules**), given to the agent word for word. By
default: research goes in one folder per topic under Research, with the
write-up named after it; pictures for a write-up go in its folder under
`screenshots/`; names are lowercase with dashes; a topic that exists gets a new
version, not a second folder. A reply that filed things shows **Filed by this
board's rules** with the rules it followed, **Open** and **Link it in <doc>**.

The agent uses `yard-canvas file <path|block> --folder <folder>`, `yard-canvas
place <block> --doc <doc> [--after "<heading>"]` and `yard-canvas docs`. On a
board, `yard-canvas size`, `move`, `connect` and `layout` answer that boards
have no canvas.

## Prototypes and specs {#prototypes}

A prototype is a page of its own, opened from the Files panel or from a doc it is
placed in: see [Prototypes](/docs/features/prototypes). Placed in a doc it
follows its latest round and shows only its kept screens; ticked, the composer
reads those screens' pictures and their comments.

## The canvas {#canvas}

A project keeps a canvas: an open surface of blocks you place, move and
connect. What follows describes it. A board from before docs can still be
shown as its canvas by adding `?canvas=1` to its address (and `?canvas=0` to go
back), while boards move to docs.

A workspace's board is an open surface where you collect what a task is
about. The boards are listed in the sidebar, under **Home**. Everything on it is a **block**: a note, an image, a file, a
link, a repository, a code excerpt, a group or a tree. Everyone in the workspace sees
the same board, live, with each other's pointers and selections.

### Adding blocks

There is one row above the board: **Select** and **Hand**, the tools, the
**Canvas** and **List** switch, and the zoom at its right end. The board's
[tabs](#board-tabs) are on a strip of their own along the bottom. On a phone
the tabs are a row of their own above the tools, and the tool row keeps **Select**,
**Hand**, **Add** and **…**; the other tools, zooming, **Fit** and 100% are
under **…**, and a pinch zooms. The keys `1` to `4` go to Home, the board,
Projects and Monitors.

- **Add** opens one menu of tiles, each with a sentence on what it is:
  **Note, upload or link** (a note with `N`; **Upload files** with `U` and
  **Link** are under it), **Repository** (`Shift+R`), **Spec** (see Specs on
  the board below) and **Monitor**, with **Flow**, **Cron monitor** and
  **Environment** under it (see Monitors on the board below). Under the
  tiles are **Frame** (`⌘/Ctrl+G`) and **Tree**. `Shift+A` opens the menu.
  **Upload files** picks files from your computer. Images become image
  blocks, everything else becomes a file block. A file can be at most 200 MB.
- **Organize…** tidies the board by type or into islands of nearby blocks,
  with a preview before anything moves.
- **Undo** and **Redo** name the step they take back, for example "Undo move".

You can also skip the toolbar:

- **Paste** an image, a web address (it becomes a [link block](link-blocks.md))
  or text (it becomes a [note](notes.md)).
- **Drop** files from your computer onto the board, or use **Add to board**
  on a row of the Files view (see [Files](files.md)).
- **Right-click** an empty spot on the board for the same kinds as
  **Add**, as a plain menu, adding right where you clicked. Several
  files fan out from that point. The same menu has Organize…, Undo, Redo,
  Select all and Fit to screen. On a read-only board the add entries are
  greyed out. Right-clicking a block selects it and opens its own menu
  instead (see The block's actions below).

### Select and Hand

The switch at the top left sets what dragging does:

- **Select** (`V`): drag a block to move it; drag on empty board to draw a
  box and select every block it touches.
- **Hand** (`H`): drag anywhere to pan.

In Select mode you can still pan by holding `Space`, dragging with the middle
mouse button, or scrolling.

### Selecting, moving and resizing

- Click a block to select it. `Shift`+click adds or removes a block.
  `⌘/Ctrl+A` selects everything; `Esc` clears the selection.
- Drag a block from anywhere on it to move it, with the rest of the
  selection.
- Arrow keys nudge the selection by 1 pixel, or 10 with `Shift`.
- Resize a block from any corner or edge. Each kind of block has a minimum
  size.

Every change is one step for **Undo** (`⌘/Ctrl+Z`) and **Redo**
(`⌘/Ctrl+Shift+Z`, or `Ctrl+Y`).

### Trees and connectors

A **tree** block shows a hierarchy as an outline: a plan, a breakdown, a map
of a codebase. Each top-level branch has its own colour down to its leaves.
The arrow beside a branch folds it (with the number of nodes folded away) or
unfolds it; that is stored on the block, so everyone sees the same outline. A
node with a link opens what it links to: a block of the board (selected and
shown), a file (in Files) or another board. Agents make trees from a Markdown
outline with `yard-canvas tree`, and update them by running it again.

A workspace's [monitors](monitors.md) can sit on the board too: a **flow**, a **cron
monitor**, an **insight board** or an **environment**, each a block showing
that monitor. An agent puts one there with `yard-canvas monitor <id>` (the
monitor's id, such as `flw_…`, `cmon_…`, `ibrd_…` or `menv_…`); asked again
for the same monitor, it answers the block already there. A connector from an
environment block to a flow block (`yard-canvas connect`) sets that flow's
environment. A block whose monitor no longer exists shows as missing.

### Monitors on the board

**Add**, then **Flow…** (or **Cron monitor…**, **Insight…**, **Environment…**)
asks which of the workspace's monitors to show, or for the name of a new one,
which it creates. An insight board needs a connected database first.

- A **flow** block shows its steps as a pipeline with how each went in the
  last run, what failed in a sentence, the last runs as bars, **Run now** and
  **Runs in**, the environment switcher. While a run is under way its steps
  turn as they finish, for everyone looking. **Open editor** (or a
  double-click) opens the flow in the Monitors view.
- An **environment** block edits that environment's variables in place;
  a secret shows as set, with a button to replace it, never its value.
- A **cron monitor** block shows its status, schedule, last ping and recent
  executions; an **insight** block shows the board's first card.

A flow's environment is set by its switcher or by a connector from an
environment block to the flow block: drawing one (an agent's `yard-canvas
connect`) sets it, and the switcher redraws the connector to match.
Deleting a monitor block asks whether to delete the monitor too; by default
only the block goes and the monitor keeps running.

Lines between blocks are **connectors**. An excerpt is always tied to its
repository's block; agents also connect blocks (`yard-canvas connect`), with
a label on the line, to show how they relate. A connector to a block inside a
group ends at the group, and it goes when either block is deleted.

New blocks are placed so they never cover another one. A board can also have
a **layout** (grid, column, rings around the middle, or a tree from its
connectors or groups), set by an agent with `yard-canvas layout`: the blocks
are arranged once, and new blocks, yours and the agent's, are placed the same
way from then on.

### Zoom and pan

The zoom control at the right end of the toolbar row has **−**, the current percentage (click it to go back to
100%), **+** and **Fit**, which shows every block. `⌘/Ctrl`+scroll or a
trackpad pinch zooms around the pointer, about 15% per notch of a mouse wheel; `Shift`+scroll pans sideways. Zoom
goes from 25% to 200%.

Blocks keep showing their content at every zoom, down to 25%: they get smaller, never replaced by their title.

When you have panned or zoomed away and no block is on screen, a **Nothing in
view** pill appears at the top. **Go to nearest block** (`Shift`+`2`) centres
the block nearest to where you were, at the same zoom unless it would not fit;
**Fit all** (`Shift`+`1`) is the same as **Fit**. Neither selects or changes a
block, and neither is an undo step.

Only the board zooms. In the signed-in app a pinch or `⌘/Ctrl`+scroll over
the top bar, a sidebar, the footer or a menu does not zoom the page, so the
frame always stays in place. The browser's own `⌘/Ctrl` `+` and `−` still
work.

### The block's actions

Select one block and a bar of icons appears above it, such as **Expand** (or
**Edit** on a note) and **Ask the agent**, with a **…** menu for the rest.
The **…** menu lists everything the block offers, the bar's actions first and
**Delete…** last; right-clicking the block opens the same menu where you
clicked.

**Expand** opens the block in a large panel over the board: a note to
write in, a file's full preview, a link's page, a group's contents or a
repository's explorer. Double-click or `Enter` does the same, and so does
the expand button in a block's bottom-right corner, shown while you point at
the block (always there on a touch screen); **Close**,
`Esc` or a click outside the panel puts it away. The left sidebar, the
chat and the footer stay usable while it is open. On a narrow screen the block takes
the whole board instead.

**Pin**, in the **…** menu, keeps a block in the agent's context for this
workspace and for new projects. A pinned block has a ring and a
**Pinned** tag, selected or not; **Unpin** is in the same menu. **Link to
project**, also there, puts the block into an existing project.

### The request field {#the-request-field}

While blocks are selected, a field stands at the bottom of the board. It is
the same field as on Home: you say what you want, and choose what comes
back. It is centred on the board; on a window narrower than 900px it is a
strip across the bottom of the board, above the chat button. Press `R` to
open it with nothing selected; its **×**, or `Esc` in the empty field, puts
it away again. Viewers do not get it.

- **Context** lists the selected blocks as chips, each with its kind and
  title. Remove a chip with its **×** and that block is deselected. "and 2
  pinned" after the chips says how many pinned blocks go along, as they do
  with every chat and every new project.
- **Edit context** opens the picker (below) to add blocks from other tabs
  and boards, or to leave pinned ones out of this request.
- **Attach** uploads a file for this request only. It is not put on a
  board. Pasting or dropping files on the field attaches them too; pasted
  text is pasted as text.
- The text field takes what you want, in your own words.
- Under it you choose what you get, with one sentence on each:
  - **Work now**: for a fix or a small change. An agent starts at once in
    its own project and branch. See
    [start without a spec](projects-and-specs.md#start-without-a-spec).
  - **Write a spec**: for a larger task. You get a plan to edit before any
    code is written. See
    [the spec page](projects-and-specs.md#the-spec-page).
  - **Prototype**: for something new. You get screens to review and comment
    on, as a block on this tab. See [prototypes](prototypes.md).
  - **Investigate**: for a question. The answer is posted on a board tab of
    its own, with a chat. See [investigations](investigations.md).
  - **Ask in chat**: for a quick question. Your own board chat opens with
    the selected blocks as its context, and what you typed is sent there. With
    nothing typed, the chat opens ready for you to write.
- The model button chooses the agent and model for this request, and the
  microphone dictates into the text.
- The one filled button follows the choice: **Start work**, **Write spec**,
  **Build prototype**, **Investigate** or **Ask in chat**. `⌘/Ctrl+Enter`
  presses it. It needs some text, except for **Ask in chat**. There is no dialog after it: you land on the project, the
  spec, the prototype block or the investigation's tab.

When the runner is offline, the field says so and nothing can be started.

Over the field, at the right, a line says how many blocks are selected, with
**More** for what else the selection can do:

- **Pin** makes the selection part of every chat message and every new
  project of the workspace. It reads **Unpin** when everything selected is
  pinned already.
- **Frame** puts two or more blocks into a frame (as `⌘/Ctrl+G` does, see
  [frames](groups-and-contexts.md)).
- **Show on sheet** shows the selection on another tab.
- **Draft monitors**, when only repositories are selected, has the agent
  draft checks from them. See [monitors](monitors.md#drafts).

### Edit context: the picker {#context-picker}

**Edit context** opens **Context for this request**, a dialog with two
sides.

- Left, **Boards**: every board, with how many of its blocks you have chosen
  ("2 selected"). Under them, **Whole things**: **Pinned blocks**,
  **Repositories**, **Monitors** and **Insights**. Each lists every block of
  that kind from every tab, with the board it is on, as a row with a
  checkbox.
- Right: the tabs of the chosen board, and the open tab as it is now, small
  and read-only. Click a block to choose it, or drag a box around several.
  **Select all N** takes every block of the tab, and reads **Clear these**
  once they are all chosen. Scroll to pan, and use the zoom buttons or
  **Fit** at the bottom right. A frame is chosen whole.
- The foot lists what is **In context** as chips, each with an **×**, then
  **Cancel** and **Use N blocks**.

Blocks can come from several boards and tabs in one request. A pinned block
you remove here is left out of this request only; it stays pinned.

The same picker adds blocks to a project (**Add from a board** on its
page): blocks already in the project are faded and marked **In project**.

### Specs on the board

A **spec** is a block: a document for one piece of work, with text,
pictures and checklists. **Add**, then **Spec** puts an empty one on the
tab. A workspace can hold many, on any board and tab. To have the agent
write the spec for you, use **Write a spec** in the
[request field](#the-request-field) instead.

The block shows the spec's title, its first paragraph and first picture, a
count ("3 linked blocks, 4 criteria, 1 image") and its state. Click it to
open the whole spec in a panel along the right of the board (the whole
board on a narrow window). There every part of the text is edited in place;
pictures you paste or drop in are uploaded and shown; `[ ]` starts a
checklist item. What you write is saved on the board as the block's
Markdown file, `canvas/<id>.md`.

The blocks a spec is about are its **linked blocks**: thin lines on the
board, without arrow or label, and chips under the text in the panel.
Press a chip to show that block; its **x** unlinks it. To link another,
press **Link a block** and then the block, or drag from the small handle on
the spec block's right edge to it.

A spec is a draft until you press **Write spec**, on the block or in its
panel. Nothing exists on the runner before that: no project, no branch. See
[projects and specs](projects-and-specs.md#create-a-spec) for what happens
then.

### Copying and deleting

`⌘/Ctrl+C`, `⌘/Ctrl+X` and `⌘/Ctrl+V` copy, cut and paste selected blocks.
Into another workspace only notes, links and groups come along; a message
says what was left out.

To delete, press `Delete` or `Backspace`, or choose **Delete…** from the
block's **…** menu. Yard asks first and names what goes, including what is
inside a group. Undo brings it back, and the [history](history.md) keeps every
saved version.

### Archived blocks

When every project that links a block is done, its badge reads
**Done in "<project>"**. Press the badge and choose **Archive note** to put the
block away: it leaves the board at once, is unpinned, and is no longer part
of chat context or of new projects. The toast's **Undo** brings it back.

While anything is archived, the toolbar shows **Archived (N)**. It lists each
archived block with the project it was done in and when it was archived.
**Restore** puts the block back where it was. Viewers see the list but cannot
restore or archive.

### Board tabs

A workspace can have several **boards**: one for Creative, one for Dev, one
for Leadership. The boards are rows of the sidebar, under **Boards**, each
with the number of its tabs; **+** beside the heading adds one, and a
board's menu renames, moves or deletes it and sets who can open it
(**Access**). A lock marks a board only some people can open. The first one, **Board**, is the
board the workspace always had.

**Change icon** in a board's menu opens a grid of 24 icons; pick one and the
board shows it in its row and on the collapsed sidebar, for everyone in the
workspace. The first icon, **Board**, is the one every board starts with.
Workspace owners and whoever made the board can change it, as they can
rename it.

A board has **tabs**, like the sheets of a spreadsheet. They are on a strip
along the bottom of the board, drawn as sheets: the open tab is raised, with
its line on top, and their menus open upwards. The strip stops short of an
open chat panel. On a phone they are a row above the tools instead.

- **+** adds a tab. Double-click a tab to rename it; its menu moves it
  left or right and deletes it.
- A search icon marks an
  [investigation](investigations.md)'s tab; an investigation is also a row
  under its board in the sidebar.
- **Find on all boards** at the right of the tabs searches every board.
- Each tab has its own blocks and its own pins. The chat and the request
  field take their context from the tab that is open.
- The open tab is in the page's address, so a link opens that tab.
- **Canvas** and **List** switch how the tab is shown. The list is the same
  blocks in sections that fold (Specs, Prototypes, Repositories, Groups,
  Notes and files, Links, Stats, Monitors), with the same selection. It is
  what a window narrower than 900px starts with.
- **Show on sheet** in a block's **…** menu (or in **More** over the request
  field) shows the same block on another tab, at a place and size of its own
  there, with a **From <board>** tag. Text written in a note shown this way
  changes it everywhere. Deleting it there only takes it off that tab;
  if the original is deleted, a **Removed** placeholder stays until you
  delete it too.
- **Turn off on this board** hides such a block on one tab only.
  **Show hidden** in the toolbar draws hidden blocks, faded, so you can turn
  one back on.
- A board can be limited to some people, with all its tabs (see [Sharing
  and roles](sharing-and-roles.md#boards)); a tab has no access of its own.
  A block of such a board shown on a tab someone else can open reads **No
  access** to them, without its title.

Under the places, the sidebar lists what is **On this tab** as a tree. A
click selects that block and brings it into view.

Deleting a tab or a board removes it for everyone; its files stay in the
workspace's [history](history.md).

## Working together

Everyone on the board sees the others live:

- Each person's cursor glides with their name, in their own colour (the
  same as their avatar). Panning or zooming your view moves it with the
  board at once.
- While someone drags blocks, you see them move with the drag, before it is
  dropped. If their tab closes mid-drag, the blocks go back to where they
  were.
- Once two or more people have made blocks on a board, each block shows a
  dot in its maker's colour on its bottom-left corner. Hover or select it to
  see their name and an outline in that colour. **Show who made what** in
  the toolbar (`Shift+W`) turns the markers off and on (remembered per
  person). Blocks
  an agent made have no marker.

## When the runner is offline or the connection lags

The board lives on the workspace's runner. When the runner goes offline, a
red **Runner offline, read-only** pill shows at the top of the board. When
only the connection lags (no reply for over 12 seconds, the runner silent
for over 20, or the connection being opened again), a yellow **Connection
lagging, read-only** pill shows instead. Either way you can still look
around, pan and zoom, but changes are refused with a message until it is
back.

The top bar says it too, on every page of the workspace: a red **Runner
offline** chip or a yellow **Connection lagging** chip, each with a
**Read-only** badge and how long it has lasted. Click it for what it means
and **Check again**. A lag usually clears by itself within seconds, and the
chip goes with it.

Edits that were already on their way when the runner went are not lost. The
footer counts them as changes waiting for the runner. When it is back, Yard
applies them, says "Applied N changes made while the runner was away", and
offers **Undo** if you would rather not keep them.

The footer's right end shows one status for the workspace: **Connected**,
**Under load**, **Lagging, read-only**, **Runner offline** or **Not set up**. Click it for the details:
**Connection** (how long a round trip to the API and on to the runner takes,
when the last reply came, and the recent round trips), **Runner** (online or
offline, whether the workspace is read-only, and how busy the runner's
machine is: CPU, memory and the disk the workspaces are on, with a warning
from 75% and "near limit" from 90%; runners older than 0.8.1 do not report
this) and **Storage** (whether
the workspace is saved to storage, and when it last was).

**Under load** (amber) means the workspace is close to a limit while the
connection is fine: the runner's machine is at 90% or more of its CPU,
memory or disk, or one of the workspace's containers uses 90% or more of the
CPU or memory set under Settings, Resources. A short spike does not count:
CPU is averaged over the last 30 seconds (one minute for containers). The
Runner tab names the cause, such as "High CPU" or "At its CPU limit", shows
the workspace's own use against its limits, and links to Resources
in the settings. It is a warning only: nothing becomes read-only. The workspace
list shows the same workspace as **Busy** instead of **Online**. Container
numbers need a runner on Docker, version 0.13.1 or later.

Viewers always see the board read-only. See
[sharing and roles](sharing-and-roles.md).
