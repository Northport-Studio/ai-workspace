# Patterns

How the pieces combine into the product. Markup for every class named here is in [markup.md](markup.md); the
decisions behind them are in [decisions.md](decisions.md) (D-numbers below).

## Org -> projects -> objects (D-53)

- The **org** (Northport Studio) owns the linked GitHub org, members, machines, agents, integrations, named secrets
  and billing. Inbox, Chat, People, Agents and Machines are shared across the whole org.
- **Projects** (Yard hue 6, Shed hue 5, Ferry hue 1, and client projects) group everything else. Each has a key
  (YARD, SHED, FERRY), a colour dot `.p-pdot.p-hueN`, and any number of repos (0..n). Repos are one part of a
  project, not its core.
- **Objects** carry their project key: YARD-142, SHED-41, FERRY-7.
- Breadcrumbs always start at the org: Northport Studio / Yard / Items / YARD-142.

### The project switcher

- Every app sidebar starts with the same two rows: the org switcher (`.p-side-head` with `.p-orgmark`) and, under it,
  the project scope (`.p-side-scope` > `.p-scope`, showing dot, name and key).
- The scope is not a place, it is a filter that persists. Pick Shed once and Items, Docs, Files, Automations and Apps
  all stay on Shed until it is changed (Cmd+P).
- "All projects" (`.p-pdot.all`, a four-colour dot) groups every list by project with a `.p-pgroup` head (dot,
  name, key, count).
- `.p-proj` is the small project tag (dot plus key) for rows and headers that need to say which project they are in.

## Linked objects and chips

- Every linkable thing renders as one `.p-chip` with `data-type` (`issue doc file message prototype person run test`,
  plus bundle types `proto item flow`). The type sets the icon colour (`--o-*`); the chip background stays neutral.
- The same chip is the hover preview trigger (`data-preview`, desktop only), the drag source (`draggable`,
  `data-obj-label`) and the thing that lands in a drop target (`data-drop`). A drop shows a toast with Undo.
- A chip whose target was deleted gets `.is-broken` and is struck through.
- Comments (`.p-thread`, `.p-comment`) attach to any object, and agent comments are marked `.is-agent`.

## Mentions across projects

- Typing `#` in a composer links an object ("Reply, # to link"). The matched query is highlighted with
  `.p-mention-q`.
- Mentioning another project's item is normal. The chip keeps the full key and adds that project's dot inside
  `.p-chip-id` (`.p-chip.xproj` marks it in markup), so SHED-41 inside a Yard doc reads as Shed's.


## Bundles and the hidden .yard folder (D-55, D-60)

- Each Yard object is a typed folder, in an open format:

  | Object | Suffix | Example | Holds |
  |---|---|---|---|
  | Doc | `.ydoc` | `.yard/docs/recorder-spec.ydoc/` | Markdown |
  | Prototype | `.yproto` | `.yard/prototypes/onboarding.yproto/` | HTML pages, images, video or audio |
  | Item | `.item` | `.yard/items/SHED-41.item/` | Markdown, attachments, worktree link |
  | Automation | `.flow` | `.yard/automations/nightly-playtest.flow/` | `flow.yaml` plus scripts |

  Never `.doc` (Word) or `.proto` (Protocol Buffers).
- Bundles live in the project's hidden `.yard/` folder, next to `.yard/repos/`. Plain files (recordings, assets,
  builds) stay at the project root.
- Each bundle keeps its own meta (chat, runs, comments) in `.meta/`.
- Files shows a bundle as one object (`.p-bundle`: icon, name, suffix in `--text-3`, never coloured) and opens its
  own view. The Hidden files toggle (Shift+Cmd+.) shows `.yard/` and `.meta/` rows dimmed as `.p-row.is-meta`.
- **Raw** (a View - Raw switch in the bundle's view) shows the folder's files and lets you edit them.

## Ask: button and right panel (D-56)

- Every app's top bar ends with the same Ask button: `.p-btn.ghost.p-ask` with the agent mark, "Ask Claude" and
  `Cmd+J`. It is always the last action.
- It toggles `.p-askpanel` at the right edge of the app frame (360px, full height under the top bar). The panel head
  names the agent and account, `.p-askpanel-ctx` lists what it can see on the page as chips, and a `.p-composer` sits
  at the foot.
- On phones the Ask button collapses to the mark plus "Ask".

## Start work vs moving by hand (D-57, proposed)

- Moving a card between columns, or changing status in a menu, is only a status change. It never starts an agent.
- Work starts only from the explicit **Start work** split button (`.p-split.p-startwork`): the main part says
  "Start with Claude - Team Max", the caret opens the model menu. It appears on planned items and on docs.
- Items are grouped by agent state: Needs you, Agents working, Queued, Planned, Done. An item opens
  conversation-first: plan, outputs (diff, preview, recording) and chat.

## Agent accounts and the model picker (D-56)

- Agents are named models, each with its own square mark and colour: Claude `Cl`, Codex `Cx`, Grok `Gk`, Cursor
  `Cu` (`.p-avatar.agent.ag-*`). There is no generic house agent.
- An org can connect several accounts of one model. The account is shown after the model with `.p-acct`:
  Claude - Team Max, Claude - Personal Pro, Codex - Team, Grok - Personal, Cursor - Team.
- The model picker (`.p-model`) sits in composer bars and toolbars; its menu lists one radio row per account with
  the owner in `.p-mi-meta`. The choice is per run.

## Run cards

- A run is a `.p-run` card that can appear anywhere: in an item, a chat, a doc, the inbox.
- Head: run number, where it ran and how long ("Remote - box-eu-2 - 2 min 14 s"). Sections: steps (`.p-step`
  done, failed, running, pending, each with its tool call `.p-tool`), tests (`.p-tests` summary, bar and failing
  rows). Foot: actions such as Run tests or Run on remote.

## Where things run

- The status bar ends with the run location button `.p-runloc` ("Local - ada-mbp"); it opens a radio menu of
  Local, Remote and Web machines. Choosing one updates every `.p-runloc` on the page.
- Read-only labels use `.p-where` (Local - ada-mbp, Remote - box-eu-2, Remote - box-us-1, Remote - gpu-box, Web).
  An offline machine keeps its label and gets a hollow dot.

## Machines and sync roles (D-58, proposed)

- Storage syncs between the org's machines. Each machine row (`.p-syncrow`) shows its sync role:
  - **Primary** (`.p-badge.primary`): always keeps a full copy, unless it runs out of space.
  - **On demand** (text in `--text-3`): keeps files only when opened.
  - An offline or paused machine is `.p-syncrow.is-off`.
- Each person links their own GitHub; repos are added through it. A repo can be limited to people whose own GitHub
  account has access. Public repos can be added read only, or to contribute through a fork.

## Yard Cloud

- Sync between your own machines is free. **Yard Cloud** backup is a paid add-on.
- On the site it is shown as an add-on row under the plans (`.p-site-addon`: name, text, price), never as a plan of
  its own.
- `.p-where.cloud` marks a file or folder stored in the cloud.
