# Architecture

```
 browser ──HTTPS + WS──▶  API  ◀──one outbound WS per runner──  runner ──docker──▶ boxes
    │                      │                                     │
    │                      ├─ Postgres (rows only)               ├─ workspace homes (files, git)
    └── signed PUT ───────▶└─ signs URLs ─▶  R2 / S3 / GCS  ◀────┘ signed PUT/GET
```

## Components

**Web** (`apps/web`) — a static SvelteKit SPA. It calls the API origin
directly with a session cookie; there is no server-side proxy.

**API** (`apps/api`) — connects things and stores rows: auth, orgs,
workspaces, projects, chats, GitHub, signed upload URLs. It relays realtime
frames between browsers and runners, and the requests of private previews of
ports in project boxes ([previews.md](previews.md)). It runs no files, no
git, no containers.

**Runner** (`apps/runner`) — a daemon you start on any machine with Docker.
It dials out to the API, so it needs no inbound port. It owns:

- one **POSIX user per workspace** (in a POSIX group per org) whose home
  directory is the workspace;
- one **box** (Docker container) per workspace and one per project;
- git clones, worktrees, terminals, agent CLIs, the virtual display;
- continuous sync of workspace files to the org's bucket.

With **hosting** on (a feature in the runner's settings), a runner also runs
projects' apps in containers behind its own Traefik proxy, under a verified
domain or a free name on the public edge (`yrd.sh`), reached by a tunnel the
runner opens or by the edge proxying to it. A runner can be hosting-only (no
workspaces). See [hosting.md](hosting.md).

If a runner is offline its workspaces are read-only, served from the bucket.

**Box** (`docker/box`) — the image boxes run: git, gh, ripgrep, node, bun,
chromium, Xvfb, and the agent CLIs. A box runs as the workspace uid with the
workspace home mounted at `/home/<workspace user>`.

## Filesystem on a runner

```
<dataDir>/home/yws-<id>/            ~  (workspace home, a git repo for history)
  canvas/                           block files: notes (.md), link (.json)
  uploads/                          uploaded files and images
  .yard/                           block metadata, Yjs state, attachments
  sheets/<sheet-id>/                a tab kept apart (investigation, docs tab), laid out like ~
    canvas/  .yard/                 (its notes, block metadata, Yjs state)
  .yard/archive/sheets/<sheet-id>/  a deleted sheet, kept in the history
  goals/<slug>/                     legacy: a removed goal agent's files, kept unread
  actions/                          the workspace's actions, a git repo: one folder per action
    <slug>/action.yaml              (its manifest) and its scripts; .toolbox/ holds install scripts
  files/                            folders actions, projects and agents share (files/builds/, …)
  studio/                           the Studio agent's work: clips/, voice/, capture/, graphics/,
    videos/<slug>/                  and one folder per video (plan.md, renders); media is left out of history
  .yard/toolbox/                    programs the toolbox installed (bin/ on every step's PATH)
  .yard/action-runs/<run>/          a run: action/ (its version's files), inputs/, home/
  .yard/action-state/<slug>/<step>/ folders a step keeps between runs (a sign-in)
  repos/<repo>/                     primary clones (reference only)
  <container-slug>/                 one per project, its own git repo
    spec.md
    canvas/  .yard/
    <repo>/                         git worktree on branch <container-slug>
  .archived/<container-slug>/       a closed project, until it is reopened
<dataDir>/run/<boxId>/              per-box runtime dir, mounted at /run/yard
<dataDir>/state/                    uid/gid allocations, runner state
<dataDir>/archive/  trash/          archived workspaces, deleted projects
```

The home's git history tracks only `canvas/`, `uploads/`, `contexts/`,
`sheets/` and `.yard/` (each sheet's live Yjs state and snapshot are left
out, as the home's are). Edits are committed in batches: 20 seconds after the
last change, or on Save.

## Protocols

- **Runner link** (`packages/shared/src/protocol/link.ts`): JSON frames over
  `GET /ws/runner` with a bearer token. `hello` → `welcome`, bidirectional
  `rpc.req` / `rpc.res`, `stream.data` / `stream.end` for terminals, agent
  turns and logins, `event`, `ping` / `pong` (sent by both ends, so an idle
  link is never silent; the runner's pong carries `host`, its machine's CPU,
  memory and disk, which the hub passes on to the health card). Runners reconnect with backoff (1 s → 30 s) and a
  60 s silence watchdog.
  Protocol 3 (`LINK_PROTOCOL_VERSION`) adds hosting: the app methods,
  `hosting.configure` and `edge.labels` (API → runner), `auth.check`,
  `hosting.edgeTicket` and `tunnel.authorize` (runner → API), and the
  `app.status`, `app.log`, `hosting.state` and `edge.usage` events
  (`packages/shared/src/protocol/hosting.ts`).
- **Edge tunnel** (`packages/shared/src/protocol/tunnel.ts`): one WebSocket
  from a customer runner to the public edge, opened with a one-minute ticket
  the API signed, carrying multiplexed HTTP and WebSocket streams for the
  runner's free names.
- **Private previews** ([previews.md](previews.md)): a request for a
  preview host (`PREVIEW_URL`) is relayed by the API to the project's runner
  on a `preview.open` link stream, as edge-tunnel frames, and by the runner
  into the box through a relay it runs there with `docker exec`.
- **Browser hub** (`packages/shared/src/protocol/ws.ts`): one socket per tab
  on `GET /ws`. JSON frames for subscriptions, presence and events; binary
  frames for Yjs sync, tagged with the document id.
- **HTTP**: `/v1/*`, described by `/v1/openapi.json`; types and client are
  generated into `packages/shared/src/generated/openapi.ts` (not committed;
  `bun install` and the web build regenerate it).

## Collaboration

Canvas, notes and specs are Yjs documents. Each has an id, which is also its
realtime channel (`doc:<id>`): `ws:<workspaceId>` for the workspace canvas
(its main canvas), `sheet:<workspaceId>:<sheetId>` for a tab kept apart,
and `ctr:<workspaceId>:<slug>` for a project's canvas (`docIds` and
`parseDocId` in `packages/shared/src/canvas/model.ts`).

**Sheets.** The workspace's own document (`ws:<workspaceId>`, no row) holds
its docs and library. Every other sheet is a `canvas_sheet` row and a
document of its own, kept by the runner under `~/sheets/<id>/`: a document
of docs kept apart from the workspace's
(`kind = tab`: a board's from before boards went, or one that was restricted
before restrictions went in #435, still to be merged by `lib/docs-merge.ts`)
or an investigation (`kind = investigation`). Extra canvases
(`kind = canvas`, still the column's default) are removed: every workspace has
its one main canvas, and old canvas rows, their chats and files are ignored
(`sheetAccess` and `visibleSheets` skip them, so they read as not found). The
table and its rows stay until a migration drops them. A document
is synced to its subscribers whole, and each sheet is a separate document.
Every sheet is open to everyone with access to the workspace, with their
workspace role (`sheetAccess` in `apps/api/src/lib/workspace-scope.ts`;
there is no per-sheet list since migration `0109`), and
`GET /v1/workspaces/{ws}/sheets` lists them all. A chat message beside a doc or sheet is told the page, item and canvas it
was sent from (`ChatPlace`, `whereSection` in `lib/chat/prompt.ts`); with nothing selected it reads only
the message, or, when the sender's account chose the whole workspace, every
document that person may open (`otherTabs` in `lib/sheets.ts`). Canvas
context pins are gone (old documents may still carry an inert `pinned`
flag). Sidebar pins are each person's
bookmarks and never context: no composer adds them by itself, and the agent
reads a pinned item only when someone adds it to a message (`@` offers pins first). A block shown on another sheet is a `mirror` block there: its own place
and size, its content read live from `source` (the source block in its own
document). Restriction stops at the API and the UI: the agent and anyone with
a terminal in the workspace box can read `~/sheets/<id>/` on disk. The API keeps an in-memory replica
per open document and relays updates; the runner holds the authoritative copy,
writes it to plain files, and commits. When an agent edits one of those files,
the runner diffs the change back into the document so open editors follow.

A note is an ordered list of blocks: text (paragraphs, headings, list items,
quotes, code, dividers) and attachments (an image, a file, a link card). The
schema and its markdown form are one definition, used by the editor and by
the runner (`packages/shared/src/doc/`): an attachment is a line of its own,
`![title](uploads/sketch.png)` for an image, `[name](uploads/report.pdf)`
for a file and `[title](https://… "card")` for a link card, so an agent that
writes such a line into a note file attaches something too. Attachment paths
are checked like every path stored in a canvas document (`isWorkspacePath`,
the rules of `BlockPath`) before the browser asks for the file. What the
block handle does (move, turn into, duplicate, delete) is a pure function
from a document to a change (`doc/blocks.ts`): inside one editor it is
applied as a single ProseMirror transaction, and between a note and the
canvas (`apps/web/src/lib/canvas/note-dnd.ts`) as a single transaction on
the collaborative document, which the canvas's undo takes back in one step.

The workspace canvas's Undo and Redo span two histories: this session's own
steps (a `Y.UndoManager`, gone when the canvas is closed) and the saved git
history. Whichever happened last is taken back first, by timestamp
(`apps/web/src/lib/canvas/timeline.ts`). Commits the person made since the
canvas was opened are their own steps, saved, and are skipped. Any other
commit is undone by restoring the canvas to the commit before it, as a new
commit, so nothing in the history is lost.

A spec is the same kind of document, but it points at things instead of
holding them. A reference is written `[[kind:target]](label)`, with `kind`
one of `image`, `file` (a path in the project directory), `link` (a web
address), `block` (the id of a block on the project's canvas: a note, a
context, a code excerpt) and `repo` (the directory name of a repository).
Alone on a line it is a card (`reference` node); inside text it is a chip
(`mention` node). The form cannot be read as an ordinary link, the target is
validated by its kind when the markdown is parsed (`BlockPath` rules,
`isWebUrl`, `BlockId`, the repo-slug pattern) and anything that fails stays
literal text; the grammar is at the top of `doc/schema.ts`. The editor
resolves a reference live against the project's canvas document
(`apps/web/src/lib/container/spec-refs.svelte.ts`): a renamed note is
renamed in the spec, a block that is gone shows as missing with the label it
was given. Dragging a canvas block over the spec inserts a reference and
leaves the block where it is; a workspace block picked from the reference
picker is linked into the project first, so what the spec names is always
in the project directory. Project prompts explain the form and where
each kind lives (`apps/api/src/lib/chat/prompt.ts`).

When two writers change one file from the same starting point (a project
taking a note back, a save over an agent's edit, an agent writing a note
someone is typing in), the runner merges the two line by line against that
base (`packages/shared/src/merge/`, `apps/runner/src/conflicts/`). What
cannot be merged is a conflict: the file keeps its current version, the
other one and the base are kept in `~/.yard/conflicts/<id>/`, and people
settle it on the Conflicts page. Bases of a project's linked blocks and of
files copied into it live in `<slug>/.yard/bases/`.

## Kinds and context

Everything a person can drag, pin or give to an agent is a **kind** of thing,
registered once in `packages/shared/src/entity/` (`kinds.ts`, `builtin.ts`). A
kind is one descriptor of parts: its label and icon, what it `accepts` when
something is dropped on it, whether it is `contextual`, its `title`, the `files`
that are the thing, the `children` it depends on, `generate` for what has no
file of its own, and what it `becomes` when dropped on a canvas, into a doc or
a composer. Every canvas block type is a sub-kind of `block` (`block:note`,
`block:prototype`, …, `parent: "block"`) and inherits every part it leaves out
(`kindOf` resolves them); the parts of the built-in kinds are in
`block-parts.ts`. A new block type registers one descriptor and works on every
surface; `contextual`, `linkable` and `titleOfBlock` (`entity/blocks.ts`) are
the only answers to "may this be context", "may this be linked into a project"
and "what is this called".

**Context is files.** A thing given to an agent (an `EntityRef`, or a file by
its path through `entityOfPath` in `paths.ts`) is resolved by
`resolveContext` (`entity/resolve.ts`) into a `ContextPlan`: every file of it
and of everything it depends on, followed recursively, each once, with which
thing pulled each file in, and what was left out and why (`budget`, `depth`,
`missing`, `no access`). A doc is its file in `docs/` plus everything its text
references or places; a prototype is its manifest, its round's pages and
pictures and its block file with the comments, plus what the comments attach;
a group or a canvas is its blocks; a stat or monitor is a file Yard writes for
the turn under `.yard/run/context/` (untracked by any history; a stat only
through `forAgent`). On the API the host is `DocsHost`
(`lib/chat/context-host.ts`), which reads each sheet's document once and only
those the sender may open. A chat turn's context is `turnContext`
(`lib/chat/context.ts`): the sheet's selection or pins (`givenOfSheet`), the
pins of other tabs, and everything else the message gives (`entitiesOfBody`
reads the older request fields as things), resolved and told as a manifest of
files; nothing is inlined into the prompt.

A **project** gets its context the same way, made or linked later
(`Containers.create`, `Containers.link`): the plan is resolved as the person
making the link may open things, turned into a `ProjectPlan`
(`lib/project-plan.ts`: the blocks to link per sheet, the other files, the
generated ones and the manifest) and applied by the runner's one `applyPlan`
(`apps/runner/src/container/lifecycle.ts`, `container.applyPlan`, and `plan`
on `container.create`): blocks through `copyBlocks` with their files and
bases, other files to the same paths, and `.yard/context.json`, which the
project's row keeps as `container.context` for its page. The repositories the
context reads are checked out (read-only when linked later). `yard context
add <path>` in a project's box links more through the same path.

**One way in, on every surface.** What a dragged thing becomes is its kind's
`becomes`, read in one place per surface: a canvas (`addDropped` in
`canvas.svelte.ts`, through `canvasBlockOf`), a doc (`docNodeOf` in the
editor; a block of another sheet is a link card), a composer (`chipOf`), and a
sidebar row (`acceptedBy`, whose refusal says why). The app's one drag payload
is the item of `packages/shared/ui/dnd`; `refsOfDrop` reads it everywhere. The
context dialog (`ContextDialog`) lists its categories from the registry. Every
composer sends what it holds the same way: `sendContext` (web,
`lib/chat/send-context.ts`) turns its chips and files into `context` (things)
and `contextPaths` (files), and the API folds the older per-kind fields in
with `placeFieldsOf` (`lib/chat/entities/of-body.ts`) — chats, investigations
and project creation alike. Files attached to a message or a comment go
through the one upload loop (`uploadAttachment`, `ComposerAttachments`,
`CommentAttachments`); a comment keeps its attachments (files, docs, blocks) as
references, so the agent reads them as files like anything else.

## Entities, capabilities, systems, components

The web app is built from four layers (decision 25): an **entity** is one ref shape for any resource
(`packages/shared/src/entity`); a **capability** is data on its kind; a **system** in `*.svelte.ts`
holds logic and state and is the only place that calls the API; a **component** in `packages/shared/ui`
takes props and gives callbacks. `scripts/check-stateless.ts` keeps the existing exceptions from growing.

### The entity store (decision 27)

On the server, an entity is a row in `entity` with typed **components** in `component` (one row per
type, jsonb checked against the type's zod schema from `packages/shared/src/entity/components.ts`,
with a `version` for optimistic writes and an optional `visible_to` that narrows it to some people).
Every write appends to `event_outbox` in the same transaction; **systems**
(`apps/api/src/lib/entities/systems.ts`, `SystemDef` in `packages/shared/src/entity/systems.ts`) run
for the events of entities that have the components they read: search indexes `Title`/`Text`, links
follow references in `Text`, the relay sends `entity.changed`. Routes deliver their own entity's events
before they answer; a leader-elected worker delivers the rest every 5 s, in order per entity, and marks
an event dead after five failures. Kinds with a table of their own (projects, tasks) show through
read-only adapters (`adapters.ts`) instead of being copied. Routes: `/v1/workspaces/{ws}/entities`
and `/v1/component-types`.

### Studio (a feature mod on the store)

The Studio (`mods/studio`, feature `studio`) has no tables or routes of its own: its six kinds
(`studio.showcase`, `video`, `output`, `template`, `clip`, `phrase`) are entities, and the core
`Source` component records where footage came from (build, commit, project, recipe). Its actions set
`asks: false`, which a By Yard mod may use only for actions whose steps stay in the store (`query`,
`create`, `set`, `kv`, `fail`, `return`): they run without an approval. The org's Showcase setting
and design brief are mod kv (`scope: org`); `studio.flag` reads the setting and refuses with
Showcase off. Projects link assets by tag (`project:<id>`), never by copy, and the `project.tab`
view lists them. The web page (`apps/web/src/lib/studio`) marks outdated footage when the Library
opens: clips on a build older than the newest get a tag, and the outputs of unpublished videos that
use them need a look, with the reason.

## Links, search, items, inbox and runs

Everything a team makes is an entity (`item:<KEY-n>`, `doc:<id>`, `cycle:<id>`, `calendar-entry:<id>`,
`conversation:<id>`, `conversation-message:<id>`, `inbox:<thread>`, `run:<id>`, `person:<id>`, `date:<yyyy-mm-dd>`,
files, pull requests), and these Postgres tables relate them across apps:

| Table | What it holds | Written by | Read by |
| --- | --- | --- | --- |
| `entity_link` (`db/schema/link.ts`) | One link between two things, with the `relation` (`mentions`, `references`, `attached`, `started_from`) and the `origin_key` where it was made | `lib/links.ts` `replaceLinks` per origin: doc saves (`lib/doc-links.ts`, once writing pauses), comments, messages, items, calendar entries; `POST /links` (Attach) | `GET /links?ref=` (the Linked panel), filtered by what the caller may open |
| `search_document` (`db/schema/search.ts`) | One row per thing: title, plain text (200 KB cap), `visible_to` (null: the project), a weighted `tsvector` and trigram titles | The entity system `core.search` (`lib/entities/systems.ts`), fed by `entityChanged`/`entityRemoved` from docs, comments, messages, items, cycles, calendar entries, monitors, uploads; `lib/search-index.ts` backfills what existed | `GET /entities/search` (`lib/entities/search.ts`), which ⌘K and `yard search` share |
| `item`, `item_relation`, `item_queue` (`db/schema/item.ts`) | The work of a project, numbered `KEY-n` from `project.item_seq`: what was a container and what was a task, as one row; its relations (`blocks`, `relates`, `duplicates`, `follows`, across projects of one org) and its place in the start queue | `v1/items.ts` (make, change, move, trash), `v1/item-relations.ts`, `v1/item-work.ts` (start, queue, stop, hand over, approve the plan, through `lib/items/work.ts`); `lib/items/sync.ts` dual-writes from containers and tasks | Items (`/<org>/<KEY>/items`, `/<org>/all/items`), an item's page, the org and project homes, Ask |
| `inbox_thread`, `inbox_entry`, `inbox_message`, `inbox_source`, `inbox_rule`, `inbox_folder` (`db/schema/inbox.ts`) | One thread per subject (an agent asking, a mention, a review, CI, an automation, client mail), shared by its audience (a person, a project, the org); each person's own copy (read, archived, snoozed, filed); mail sources, rules and folders | `lib/inbox/deliver.ts` `deliver`, called by each producer in `lib/inbox/produce.ts` (`notify` hands every notification over); mail through `POST /v1/hooks/mail/<token>` (`v1/inbound-mail.ts`), then the rules (`lib/inbox/rules.ts`) | `v1/inbox.ts`: the Inbox (`/<org>/inbox`) and the bell; `inbox.entry` on each person's topic |
| `run`, `run_annotation` (`db/schema/runs.ts`) | One index row per run of any kind (`agent`, `test`, `deploy`, `automation`, `check`, `remote`, `merge`), pointing back at its own table by `(source_table, source_id)`, with its project, item, machine and why it failed (`diagnose.ts`) | `reportRun` in `lib/runs/ingest.ts`, one writer per source: chat turns (`lib/runs/chat-turns.ts`, `chat_turn` + `<chat>:<turn>`), test runs, remote runs, automation and action runs, merges | `v1/runs.ts`: Runs (`/<org>/<KEY>/runs`, `/<org>/all/runs`: overview, Running, Tests, Merge queue, a run's page), with KPIs and a CSV export |
| `conversation*` (`db/schema/conversation.ts`) | Direct messages, channels, a project's shared conversation and each person's Ask conversation; messages with `seq`, threads, reactions, read position per member | `v1/conversations.ts`, `lib/conversations.ts`, `v1/ask.ts` | Chat (`/<org>/chat`); members only (a project conversation: the project); events `conversation.*` go to members |
| `cycle`, `calendar_entry` (`db/schema/{plan,calendar}.ts`) | A project's cycles and each person's calendar | `v1/{cycles,calendar}.ts` | Items › Cycles and Calendar; the calendar adds cycle key dates and my items' due dates without storing them |

Rules: a link, a search row, an inbox thread or a run is never shown to someone who may not open its project or
its other end (private calendar entries, conversations they are not in); a run or an item of a project the caller
cannot open is not found, like one that does not exist. An origin replaces only its own rows, so removing a mention
removes its link; `attached` rows go only through Detach. An item is found by anything people or old links call it
(`lib/items/resolve.ts`: its id, `KEY-n` also under an old project key, `T-42`, an old task or container id or slug);
an identifier only an alias knows comes back as a redirect to the current key. The item's list group
(`needs_you`, `agents_working`, `queued`, `planned`, `done`) is derived from it, its container, its chats' queue and
its conflicts (`lib/items/status.ts`) and kept on the row, so lists filter and group in SQL; a change goes out once
as `item.moved` on the project topic. The API never reads project files for search: text of uploads comes through
the runner, like `fs.grep`. Message files are uploads under `uploads/messages/<conversation id>/`.

**Checkout mode.** A project's repository is a worktree (`container_repo.mode = worktree`, the default) or, with
`workspace.checkout_mode` / `container.checkout_mode` set to `direct`, the primary clone itself: `<slug>/<repo>`
is a link to `repos/<repo>`, on the workspace branch or a `ctr/<slug>` branch made in the same checkout
(`direct_branch`). One open project holds a clone at a time (`workspace_repo.direct_container_id`,
`directHolder` in `lib/containers.ts`); the runner unlocks the clone while it is held and locks it again on
release, and `ensurePrimary` only fetches a held clone, never resets it. Yard never pushes a direct checkout on
the workspace branch by itself.

### Ask and its "Looking at" context

Ask (⌘J, the right panel's Ask tab, plan W39) is the person's own conversation with their agent about what the page
shows. The panel never asks a page what it shows: pages tell it, through one registry,
`askContext` (`apps/web/src/lib/ask/ask-context.svelte.ts`). A page (or a system it owns) registers chips under a
source name of its own and takes them back when it goes:

```ts
import { askContext } from "#lib/ask/ask-context.svelte.ts";

$effect(() => {
	const chips = item ? [{ ref: `item:${item.key}`, label: item.title, id: item.key }] : [];
	return untrack(() => askContext.set("items.detail", chips)); // set() returns the unregister
});
```

- `ref` is an entity key (`item:ENG-12`, `file:<path>`, `inbox:<thread id>`, `run:<id>`); `label` is what the chip
  says and `id` the short key shown before it. Up to 20 go with a question.
- The source names in use: `inbox.thread` (the open thread and its links, `lib/inbox/inbox.svelte.ts`),
  `files.selection` (the selected files, else the open folder, `lib/files/ask-feed.ts`), `items.detail` (the item's
  page), `runs.detail` and `runs.overview` (a run, the overview's called-out runs, `lib/runs/ask-chips.ts`),
  `chat.conversation` (the open Chat conversation). Name a new source
  `<app>.<what>`; registering the same source again replaces its chips, and the newest source's chips come first.
- The person can drop a chip for the next question (struck through in the "Looking at" row, restorable); dropped
  chips come back once the question is sent.
- The question goes to `POST /v1/orgs/{org}/ask` (`apps/api/src/v1/ask.ts`) with the chips as `lookingAt`: it finds
  or makes the caller's Ask conversation (an org channel named `ask` with only its owner in it) and stores the refs
  as the conversation's links; the message names them (`About [[item:ENG-12]](Fix login)`). **Open in Chat**
  (`POST /v1/ask/{id}/promote`) names the conversation after its first question and it becomes an ordinary Chat
  conversation; the next question starts a new Ask.
- Nothing else is needed for a page to be askable: no dock, no page chat. Components stay stateless; the
  registration lives in the route or the page's system.

## Agents and items

An agent is a CLI that runs inside a box. Work reaches it in two ways: a chat turn (Chat, Ask, an item's
conversation) and an item's work. The API queues chat messages, builds the prompt for a turn and opens an
`agent.turn` stream to the project's runner; the runner starts the CLI in the project's or the item's box, converts
its output to common events, and streams them back. Credentials for the sender's own agent account travel with the
turn and are removed from the box when it ends. Every turn is reported to the run index as it starts and ends
(`reportTurnRun`), so Runs and an item's **Runs** tab show it without asking the chat.

**An item's work.** Start work (`POST /v1/items/{id}/start`, `lib/items/work.ts`) is the one path that starts an
agent on an item; moving an item by hand never does. An item with no box yet gets a container made
(`Containers.create`), which the item adopts; with the plan first, its first turn is a spec turn and the item waits
on **Approve plan and run** (`plan_state = waiting_approval`). Queue puts an `item_queue` entry that waits for
another item, a free slot or an account's usage limit; the leader's dispatcher starts it. The next step bar of an
item's page (push, open a pull request, queue to merge, close) goes through the container's routes, and Items ›
Ready to ship and Runs › Merge queue are two views of the project's merge queue (`lib/merge-queue`), which merges
one item at a time and closes it. In code, routes and the API the box is still a `container`; the old
`/v1/containers/{id}/…` routes keep working beside the item routes until the dual-write ends (DM44).

Every chat belongs to one person (`chat.user_id`) and runs on their agent
account: providers do not allow one chat session to be shared. Everyone in
the workspace reads everyone's chats live (all `chat.*` events go to the
workspace channel, `chat.created` included). Anyone who may edit writes in
any open chat: every turn starts a fresh agent process on its sender's
account anyway, so nothing is shared but the message log. When the sender
differs from whoever wrote last, Yard posts a handover line and the turn
gets a longer history (`HANDOVER_MESSAGES`, within a character budget,
following `forked_from_id` up every ancestor). Retry and resume are for the
sender of the turn; close and clear stay with the owner. "Start my own
chat" (`POST /v1/chats/{id}/fork`) makes a new
chat of the writer's own in the same place, with `forked_from_id` and
`forked_seq`: its turns quote that chat's messages up to `forked_seq` as
text history, never a shared session. A project's spec is drafted in its
creator's chat and "Work" runs in the chat of whoever pressed it.

A person can have several chats in one place (`POST
/v1/workspaces/{ws}/chats`), each its own agent session. Closing one
(`DELETE /v1/chats/{id}`) sets `chat.closed_at`: it leaves the tabs
(`chat.closed` on the workspace channel), accepts no more messages, and
keeps its rows. Clearing (`POST /v1/chats/{id}/clear`) closes the chat and
returns a new empty one, so the agent starts without the old session.
Both are the owner's only, and refused while a turn runs.

A chat is the workspace's, a project's (`chat.container_id`), a block's own
(`block_id` and `sheet_id`: a stat, a prototype) or a tab's (`sheet_id`
alone). The last is an **investigation**: a `canvas_sheet` row of kind
`investigation` with its `question`, `chat_id`, `state` (`running`,
`finished`, `failed`), `error` and `blocks_posted`. `POST
/v1/workspaces/{ws}/investigations` makes the tab, the chat bound to it and
the repository blocks to read, and sends the question as the chat's first
turn. That turn's prompt is written in mode `investigate`
(`investigateSection` in `lib/chat/prompt.ts`): work in `sheets/<id>/`, read
the repositories, change no code, post notes and excerpts onto the tab, end
with `next` cards. To the runner it is an ordinary chat turn. The end of a
turn sets the state (`Investigations.onTurnEnd`, hooked into the engine's
`turnEnded`): `finished` when it ended well with something on the tab,
`failed` otherwise; a follow-up message sets it back to `running`. Each
change is told as `sheets.changed`, so the sidebar, Home and the bar over
the tab follow. `POST /v1/investigations/{id}/continue` makes a project (or
a prototype block on the tab) with every block of the tab as context.
Deleting the tab closes its chat.

Goals were removed. Migration `0140` dropped `goal_change`, `goal_iteration`, `goal_stage` and `container.goal_stage_id`; the `goal` table and `container.goal_id` stay, since a goal's title, slug, state and chat are still read.

**Extra canvases (sheets) are removed.** They were `canvas_sheet` rows of kind
`canvas`, each its own Yjs document. A workspace now has one canvas, its own
document (`ws:<workspaceId>`), opened as a page (`CanvasHead`). Old canvas rows
stay in the table (and `chat.context_canvases` stays as a column) until a drop
migration the owner approves; the API skips them everywhere (`sheetAccess`,
`visibleSheets`), so they, their chats and files read as not found, and a
`[[canvas:<id>]]` reference or `canvas` thing in a stored doc resolves to
nothing. Monitor drafts, `yard insight add` and confirmed monitor proposals
land in the workspace's (or the project's) own document.

**What a model may read of a stat.** Each column of an insight source has an
access, `ai` or `people` (`insight_source.table_structure`; columns that
look personal are detected by `packages/monitors/src/personal.ts` and start
as `people`), and a stat can set its own per result column
(`insight_card.column_access`). The rule is enforced in one function on the
API, `forAgent` in `lib/monitors/insights.ts`: it returns the stat with the
values of every column that is not `ai` left out, and the column's name and
type kept. Everything that reaches a model goes through it: the stat section
of a prompt, stats given as context of a chat message
(`lib/monitors/context.ts`, which also writes the "Read: … Not read: …"
line under the answer), and the `insights.list` box operation behind `yard
insight list` (`lib/monitors/box-ops.ts`). The browser gets the full result
from `mods/insights/api/insights.ts`. Queries are not checked for the columns they name: a
person approves every query before it runs.

Nothing waits for a browser. Turns run between the API and the runner;
closing the page changes nothing. Queued messages are kept in `chat_queue`
and wait while the runner is offline; when it connects (also after an API
restart) they run (`ChatEngine.resume`), and a project whose setup a restart
cut off is set up again by itself. Pull requests merged or closed on GitHub
are noticed by the `pull_request` webhook and a sweep every 10 minutes, not
only when someone opens the project. Chats from before chats had owners
were given one at boot: a project's to its creator, the workspace's to the
workspace's creator.

A project is one task: a directory in the workspace home with its own box
and one worktree per repository on `<slug>`; its status moves
`creating → draft → ready → done`. The UI calls it a project; code, routes
and the API keep the name `container`. Details: [agents.md](agents.md).

Where the code is:

| Concern | API | Runner |
| --- | --- | --- |
| Agent accounts, sign-in | `lib/agents.ts`, `v1/agent-accounts.ts` | `agent/login/*`, `agent/creds.ts` |
| Chat turns | `lib/chat/{engine,prompt,context,context-host}.ts`, `v1/chats.ts` | `agent/turn.ts`, `agent/adapters/*` |
| Investigations | `lib/chat/investigations.ts`, `v1/investigations.ts` | none of its own: a chat turn in `sheets/<id>/` |
| Projects | `lib/containers.ts`, `v1/containers.ts` | `container/lifecycle.ts` |
| GitHub | `lib/github/*`, `v1/{github,repos,fs}.ts` | `git/*` |
| Screenshots | `v1/screens.ts` | `screen.capture` in `runner.ts`, `docker/box/yard-shot.ts` |
| Retention | `lib/retention.ts` | `trash.ts` |
| Apps and hosting | `lib/apps/*`, `lib/hosting.ts`, `lib/hosting-domains.ts`, `v1/{apps,app-config,runners,public-hosting}.ts` | `hosting/*`, `cli/hosting.ts` |

## Storage

Each org sets its own R2, S3 or GCS bucket (or uses the platform default).
The API only signs URLs. Browsers upload straight to the bucket, then the
runner pulls the file into the workspace. Runners push changed files, git
bundles and a manifest. Archived workspaces and deleted projects lose their
runtime immediately; their files stay in the bucket for the org's retention
period.

## Security boundaries

| Boundary | Enforced by |
| --- | --- |
| Tenant (org / workspace) | every handler resolves scope from the row (`apps/api/src/lib/scope.ts`, `workspace-scope.ts`); checked route by route in `v1/authz.test.ts` |
| Browser → API | session cookie, CORS allowlist, origin guard on writes and WS upgrades |
| API → runner | runner token (stored hashed); each RPC checks the workspace lives on that runner |
| Workspace → workspace | distinct POSIX uid per workspace, home mode 0700 |
| Code → host | boxes: non-root uid, all capabilities dropped, no `docker.sock`, no privileged mode |
| Paths | symlink-aware jail on every wire path |
| Browser → a preview of a box port | the API checks a host-only cookie (from a five-minute ticket) and the person's access on every request; Yard's cookies never cross; nothing listens on the runner ([previews.md](previews.md)) |
| Internet → hosted apps | a runner's Traefik routes only hosts under its verified domain or its edge names; `team` apps behind forward-auth with a host-only cookie; app containers only on their project's network; the edge forwards only, rate-limits, and strips Yard's session cookie |
| Customer secrets | sealed in the browser or on a runner to the org vault (X25519 + AES-256-GCM, decision 22); the API stores envelopes it cannot open, runners open them per call; redacted from logs |
| Yard's own secrets, GitHub tokens | sealed at rest under the master key (AES-256-GCM), passed per call, redacted from logs |
| Stat values → models | `forAgent` (`apps/api/src/lib/monitors/insights.ts`): values of "Only people" columns are left out of every prompt and box operation; proven in `v1/field-access.test.ts` |

More in [security.md](security.md).
