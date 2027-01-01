# Decision log

This log tracks every choice for the design system. The research round was a library of concept sheets, one per
category. Each sheet showed two perspectives:

- **A - "Pane"**: Geist, warm greys, solid classic-blue selection, 3px corners, a 1px top bevel on buttons, Lucide
  icons, 28px rows.
- **B - "Tracker"** (an independent second perspective, after BeOS/Haiku and NeXTSTEP): IBM Plex, slate greys, ink
  primary with one teal signal, wash and edge-bar selection, 0px frames and 4px controls, Phosphor icons, 26px rows.

A decision can mix A and B. When a decision is made, its row moves to **Decided** and records the chosen option and
the reason. The research findings are in [research.md](research.md).

| Status | Meaning |
|---|---|
| Open | Not decided yet |
| Leaning | A direction is preferred, but details are still open |
| Proposed | Shown in a prototype round, waiting for the owner to confirm |
| Decided | Final |

## What the system is for

The owner's answer (2026-12-29): one design system for every product they build, mainly for their own use. The first
target is a rebuild of **Yard**; after that, one connected "everything" workspace that merges Yard, Shed and tools they
would otherwise buy (docs editor, chat, CMS, CRM, database viewer, file storage, later a video editor or a code
editor). What follows from that for the system:

- **Linked objects everywhere.** Issues, docs, files, messages and prototypes are objects that can be mentioned,
  dragged from one app into another, commented on and linked. The system needs one object chip, one drag affordance
  and one drop target that every app shares.
- **Agents are first-class.** Chat, agent runs, tests and prototypes appear inside every app, not only in a chat page.
- **Local first, remote when needed.** The app runs locally by default; work can also run on a remote machine or the
  web. Where something runs (local, remote, web) is always visible.
- **Desktop and phone.** Every pattern needs a phone form.
- **Marketing pages** share the base but must allow variation (custom home pages, mega menus).

The full product notes are in [product-vision.md](product-vision.md).

## Foundations

| # | Decision | Options in the library | Status | Choice | Why |
|---|---|---|---|---|---|
| D-01 | Overall direction (or a merge) | A "Pane" - B "Tracker" - a mix | Decided | A "Pane" | The owner's pick, 2026-12-29 |
| D-02 | UI font | Geist, Inter, IBM Plex Sans, Instrument Sans, Public Sans, Hanken Grotesk, Onest... | Open | | |
| D-03 | Mono font | Geist Mono, IBM Plex Mono, JetBrains Mono | Open | | |
| D-04 | Type scale and base size | 13px base (11-24) vs 14px base (12-28) | Open | | |
| D-05 | Weights | 400/500/600 vs 400/450/550 | Open | | |
| D-06 | Neutral temperature | warm, cool slate, pure | Open | | |
| D-07 | Accent colour | classic blue, teal, indigo, green, ink + signal | Open | | |
| D-08 | Selection style | solid highlight - soft tint - wash + edge bar | Open | | |
| D-09 | Dark mode base | charcoal - near-black - blue-black | Open | | |
| D-10 | Corner radius | 0 / 2 / 3 / 4 / 5, or a split (0 for frames, 4 for controls) | Open | | |
| D-11 | Where borders are allowed | hairlines with meaning - tone planes - none | Open | | |
| D-12 | Elevation and shadows | 3-step scale; which shadow style | Open | | |
| D-13 | Density (row height) | 24 - 26 - 28 - 32 | Open | | |
| D-14 | "XP nod" on controls | flat - 1px top bevel - subtle gradient - inset pressed | Open | | |
| D-15 | Icon set and stroke | Lucide, Phosphor, Tabler, Remix; 1.5 / 1.75 / 2 | Open | | |
| D-16 | Semantic language | danger, warning, success and info: icon, colour, wording | Open | | |

Rows D-02 to D-39 are open, but the shipped tokens use A's defaults for them (see "Decided" below), so each can still
be changed.

## Components

| # | Decision | Where | Status | Choice | Why |
|---|---|---|---|---|---|
| D-20 | Button hierarchy and states | actions | Open | | |
| D-21 | Split button style | actions | Open | | |
| D-22 | Toolbar and toggle groups | actions | Open | | |
| D-23 | Menu anatomy | menus | Open | | |
| D-24 | Nested submenu style | menus | Open | | |
| D-25 | Command palette | menus | Open | | |
| D-26 | Text field style | inputs | Open | | |
| D-27 | Inline text edit behaviour | inputs | Open | | |
| D-28 | Checkbox, radio and switch | inputs | Open | | |
| D-29 | Item list row anatomy and density | collections | Open | | |
| D-30 | Multi-select and bulk bar | collections | Open | | |
| D-31 | Table / data grid | collections | Open | | |
| D-32 | Cards | media | Open | | |
| D-33 | Gallery and lightbox | media | Open | | |
| D-34 | Alerts and toasts | feedback | Open | | |
| D-35 | Delete confirmation pattern | feedback | Open | | |
| D-36 | Empty and loading states | feedback | Open | | |
| D-37 | Window chrome and title bar | navigation | Open | | |
| D-38 | Sidebar and tabs | navigation | Open | | |
| D-39 | Website top nav and mega menu | navigation | Open | | |

## Pages and product

| # | Decision | Where | Status | Choice | Why |
|---|---|---|---|---|---|
| D-50 | Which sample pages the next prototype includes | pages | Decided | Component sheet, inbox, file manager, settings, dashboard, issues, photos, marketing + mega menu, docs editor | The owner's pick, 2026-12-29 |
| D-51 | App shell (sidebar, toolbar, status bar) | pages | Open | | |
| D-52 | Marketing site style | pages, references | Open | | |
| D-53 | Product hierarchy in the shell | hierarchy | Decided | Org -> projects -> items; project scope persists across apps; shared org inbox and chat | The owner, 2026-12-29 |
| D-54 | Logo in the app and site | logo marks | Decided | E: D's banded flat sun with grass bands at the bottom, like the current mark. In use on every page and the site | The owner, round 3: "do banded flat with grass though in the bottom (like current)" |
| D-55 | Objects are files | files, hidden files, raw view, open bundle | Decided | Every doc, prototype, item and automation is a typed folder (.ydoc, .yproto, .item, .flow) in project storage, in an open format. Round 3: they live in the project's hidden .yard/ folder (docs, prototypes, items, automations, repos); plain files stay at the project root; each bundle keeps its own meta in .meta/. A bundle opens in its own view; Raw shows the files. A prototype can be pages, images, video or audio. | The owner, round 2 and 3 comments, 2026-12-29 |
| D-56 | Agents are named models | hierarchy, everywhere | Decided | No generic house agent: Claude, Codex, Grok, Cursor, each with its own avatar, picked per run. Round 3: several accounts of one model (for example Claude - Personal Pro and Claude - Team Max); Ask Claude in every app's top bar opens a right chat panel | The owner, 2026-12-29 |
| D-57 | Items are agentic work | issues, issues board | Decided | Items grouped by agent state (Needs you, Agents working, Queued, Planned, Done) and opened conversation-first; the rail says Items; the Code app becomes an item's worktree view plus editing in Files. Round 3: moving a card by hand never starts an agent; Start work (with a model menu) on planned items and on docs does | The owner: "very Jira-like, a bit dated"; round 3: "if you drag it its manual, and on them there is a button to start work" |
| D-58 | Primary machines and per-user GitHub | settings: machines, repos | Decided | Primary machines always keep a full copy unless out of space; each person links their own GitHub and adds repos through it. Round 3: per-repo "edit only with own GitHub access", a link to change the app's access on GitHub, public repos read only or to contribute through a fork. Yard Cloud backup is a paid add-on; sync between your own machines is free | The owner, round 2 and 3 comments |
| D-59 | Attachments in every composer | inputs, all composers | Decided | Paperclip, paste and drop; chips above the text | The owner, 2026-12-29 |
| D-60 | Bundle suffixes | files | Decided | .ydoc / .yproto / .item / .flow. .doc is Word's, .proto is Protocol Buffers' | The owner, round 3: ".doc is a reserved file extension for word docx" |

Note on D-55: in round 2 the suffixes were written .doc and .proto. D-60 replaced them with .ydoc and .yproto; the
row above uses the final suffixes.

## Decided

- **D-01 Direction: A "Pane".** Round 2 was built on A's tokens. Rows D-02 to D-39 stay open: the system uses A's
  defaults for them (and fixes A's flagged weak spots), so each can still be changed by a later decision.
- **D-50 Round 2 contents:** an interactive component sheet plus eight pages (inbox, file manager, settings,
  dashboard, issue tracker, photo gallery, marketing site with mega menu, docs editor).
- **Purpose:** see "What the system is for" above.
- **D-53 Hierarchy:** org (Northport Studio, GitHub linked) -> projects (Yard, Shed, Ferry and client projects) ->
  items with project keys. The Inbox, Chat, people, agents and machines belong to the org. The project scope sits
  under the org switcher and is kept when switching apps, to fix context switching.
- **D-53 note:** a project has any number of repos (0..n). Repos are one part of a project, next to issues, docs,
  prototypes, files, automations and apps, not its core.
- **D-57 Items are agentic work** and **D-58 Primary machines and per-user GitHub:** accepted for 0.2.0, as written
  in the table (Yard's F plan builds on both).
- **Corners (0.2.0):** every radius is a token, `--r-0..3` (0, 2, 3, 5px), nothing above 5px. Controls use
  `--r-2`, floating surfaces and cards `--r-3`; `0`, `50%` and `999px` only for dots, avatars and the switch.
  `check:css` enforces it. D-10 stays open for a different value on the same tokens.
- **Scale (0.2.0):** 13px base (`--text-xs..3xl` 11, 12, 13, 15, 18, 24, 32), weights 400/500/600, row heights
  from the density tokens; `data-scale="comfortable"` adds 1px to text and 2px to rows. D-04, D-05 and D-13 stay
  open.
- **Fonts (0.2.0):** Geist and Geist Mono are the defaults; `data-font="atkinson|opendyslexic"` switches the
  interface font for accessibility (`fonts-a11y.css`). D-02 and D-03 stay open.

## Open decisions and the step waiting on each

Step numbers are Yard's F plan (`F-foundation-shell`). An open decision can still change the tokens or a component
after its step ships; the step then takes the change through a Pane release.

| Decisions | Waiting step |
|---|---|
| D-02 UI font, D-03 mono font | F12 (appearance and data attributes) |
| D-04 type scale, D-05 weights, D-13 density | F12; then F30-F35 (component ports) |
| D-06 neutral, D-07 accent, D-09 dark base | F54 (ratchet; the bridge stays until then) |
| D-08 selection style | F19 (collections) |
| D-10 corners, D-11 borders, D-12 elevation | F30-F35 (component ports) |
| D-14 control "XP nod" | F16 (actions and feedback primitives) |
| D-15 icon set and stroke | F13 (icons switch) |
| D-16 semantic language | F16, F44 (notifications and toasts) |
| D-20 buttons, D-21 split button, D-22 toolbar | F16 |
| D-23 menus, D-24 submenus | F18 (menus and overlays) |
| D-25 command palette | F23, F40 (command registry and palette) |
| D-26 text field, D-27 inline edit, D-28 checkbox/radio/switch | F17 (inputs) |
| D-29 list rows, D-30 multi-select and bulk bar | F19; F52 (bulk bar wired) |
| D-31 table / data grid | F25 (DataGrid) |
| D-32 cards, D-33 gallery and lightbox | F19; F29 (ImageViewer) |
| D-34 alerts and toasts | F16, F44 |
| D-35 delete confirmation, D-36 empty and loading | F16 |
| D-37 window chrome, D-38 sidebar and tabs | F20 (navigation), F36 (shell frame), F38 (rail and sidebar) |
| D-39 website top nav and mega menu | F53 (hierarchy, journeys and design docs) |
| D-51 app shell | F36-F41 (shell frame through status bar) |
| D-52 marketing site style | F53 |

## Change history

- 2026-12-29: The log was created and the research round was started.
- 2026-12-29: D-01 and D-50 decided; the purpose was recorded. Round 2 started on A.
- 2026-12-29: D-53 hierarchy and D-54 logo direction decided from the owner's note; all pages were moved to the new
  shell.
- 2026-12-29: Round 2 of the prototype: D-55 objects are files, D-56 named agents and D-59 attachments decided; D-57
  agentic items and D-58 machines and GitHub proposed; D-60 opened. Shed and a client CMS project left the marketing
  site.
- 2026-12-29: Round 3 of the prototype: D-54 logo decided (E, banded with grass) and D-60 suffixes decided (.ydoc,
  .yproto). D-55 moved objects into the project's .yard/; D-56 added agent accounts and the Ask panel; D-57 added
  Start work and manual moves; D-58 added repo access rules, public repos and paid Yard Cloud backup.
- 2026-12-30: Release 0.2.0: D-57 and D-58 accepted; corner, scale and font choices for 0.2.0 recorded; each open
  decision listed with the F step waiting on it.
