# Screens and states

Each section names the states to build and the components (from
`packages/shared/ui`) it is made of. The principles in [README.md](README.md)
apply to every screen.

The app says **project** for the one thing a person creates, and **doc**,
**upload**, **repository** and **sheet** for what a project holds, **item** for a piece of
work and **run** for an agent's session on it. Some older component names still say `Container`.

## Pane screens and their routes

The Pane demo screens (the design-system worktree, and the HTML samples in
[`packages/pane/examples/html`](../../packages/pane/examples/html)) are the visual reference. Each screen id
maps to the route that builds it. Places live at `/:org/:scope/<app>`, where `:scope` is `all` or a project
key (see `apps/web/src/lib/shell/places.ts`). Settings is a page: the You and Org sections at
`/:org/settings/<section>`, a project's at `/:org/<KEY>/settings/<section>` (`apps/web/src/lib/settings/registry.ts`).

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
| `settings` | `/:org/settings/<section>` | The `.p-settings` page with its own sidebar |
| `settings-repos` | `/:org/<KEY>/settings/repos` | An org-wide list at `/:org/settings/repos` |
| `settings-machines` | `/:org/settings/machines` (one machine at `?machine=<id>`) | `?runners`, `/:org/runners` redirect here |
| `site-home`, `site-home-phone`, `site-mega` | `/` | `site-mega` is the header's mega menu |
| `site-home-alt` | `templates/client-website/`, served by Apps hosting | The Northport Studio sample, the "Client website" template's seed (O45) |
| `site-pricing` | `/pricing` | |
| `site-docs` | `/docs`, `/docs/[...slug]` | |

Pages with no Pane screen follow the nearest one: `/signin`, `/signup`, `/verify`, `/early-access`,
`/invite/[token]` follows `site-home`'s chrome with a centred card; `/legal/[slug]`, `/privacy`,
`/terms` and `/status/[slug]` follow `site-docs`; `/admin/*` follows `settings`. Old addresses
redirect to these through the table in `packages/shared/src/redirects.ts` (applied by `lib/shell/legacy.ts`). The desktop window
(`apps/desktop`) follows `settings` and `settings-machines`.

## Marketing (`/`)

One column, at most 1080px wide, 18px text, on the canvas's ground
(`--panel`) under a dark hero band (`.p-dark`).

- Header (`--panel`): logo, Docs, Security; Sign in and the outlined "Join
  early access". It scrolls with the page; no blur.
- Hero, in the dark band (`.p-dark`): one sentence that says what
  Yard is (the display size `--d-1`, normal tracking), one supporting sentence, "Join
  early access" (the main button) and "Read the docs" (outlined), the early
  access note. Under them a real screenshot of the app, in the page's theme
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

- Header (`--panel`): logo with "Docs", the search field (`/` opens it; Pane's
  `Palette` over an index built with the site, `lib/docs/DocsPalette.svelte`), API reference,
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
- Older addresses redirect through `lib/shell/legacy.ts` and the table in
  `packages/shared/src/redirects.ts`; no page is built at them.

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

## Commands and the palette

Every action is a command in `lib/commands` (`registry.svelte.ts`, the defaults in `defaults.ts`), mounted once
by `CommandsRoot` in `routes/+layout.svelte`. One palette serves them all: `⌘K` Search, `⌘⇧P` Commands, `⌘P`
Switch project, `⌘O` Go to file (in a project). `?` opens the shortcuts sheet (`ShortcutsSheet`). A page adds
its own commands to the registry; it never listens for keys itself. In a text field only chords fire.

## Org home (`/{org}/all`)

The `all` scope's Home: a card per project (key, name, what needs you, last
activity, "New project" as the last card), the org's shared tiles, agents,
the next runs, machines and recent activity. "Needs you" leads when it has
anything; archived projects sit in a disclosure at the end.

## Project home (`/{org}/{KEY}`)

`lib/project-home/ProjectHome.svelte`: the project's name and key, Start work (`lib/patterns/start-work.svelte.ts`), what
needs you, the running and recent runs, its repositories and storage, and the links to its apps. New project
(`⌘⌥N`) is a dialog over any place (`lib/project-new/NewProjectDialog.svelte`).

## Items (`/{org}/{scope}/items`)

The list (`ItemsList`) and the board (`ItemsBoard`) of one route; the sidebar's views are My items, Active,
Backlog, Cycles, Projects, Ready to ship and Conflicts (`?view=`). `?new=1` opens a new item. At `all` the
rows carry their project's key.

A list's rows are a grid, so their cells line up like a table's. Every cell is drawn, also when it is empty, and the
columns follow the width of the list, not of the window:

- `ItemsList` sets one template for all its groups (`--items-cols`): checkbox, agent, item, labels, next step,
  changed lines, priority, updated. The next step is one thing: the action button, the progress bar, the note or the
  agent. Start work replaces the note on hover, focus and selection; a row with an action has none. Labels are hidden
  up to 860px, changed lines up to 460px. On a phone the row is checkbox, item, next step and priority.
- `AllItems` builds its template from the fields chosen under Display (`rowTemplate`): a field that is off has no
  column. Up to 720px the fields are on a second line, and up to 480px the parent item is hidden.

An item (`…/items/{KEY-12}`, `ItemDetail`): the title, status and fields, then tabs (`lib/items/tabs.ts`):
Conversation, Plan, Changes, Outputs, Preview (while the feature is on), Terminals, Runs, Canvas and More
(Context, Files, Screens, Children, Crew, Mods). A mod's tab is `?tab=mod:<key>`. The next step bar
(`ItemNextStep`) sits under the tabs while the item waits on someone.

## Object pages

Docs (`…/docs/{doc}`, a live doc with `DocAside` and comments), prototypes (`…/prototypes/{proto}`, the player and
Present mode), canvases (`…/canvas/{canvas}`) and the other objects are drawn on `lib/objects/ObjectPage.svelte`:
crumbs, the object's menu, Share, and View raw (`⌥R`, `RawView`). Any object can be commented on (the right
panel's Comments tab) and chipped elsewhere (`lib/shell/chip`, with its hover preview).

## Files, Code and Photos

- Files (`…/files/{...path}`): `FilesToolbar`, list, grid and raw views, the open file, `~history` and `~trash`;
  repositories show as folders. `⌘O` Go to file, `⌘⇧F` Search in files.
- Code (`…/code`): the file column (`CodeColumn`), the editor (`FileEditor`), `CodeBar`, and the bottom panel
  with Terminal and Git.
- Photos (`…/photos`): the grid and the lightbox with pins and crop.

## Runs, Automations and Apps

- Runs (`…/runs`): the overview, Running, Tests and Merge queue (`RunsTabs`), and a run (`…/runs/{run}`,
  `RunDetailView`) with its outputs, diagnosis and comments.
- Automations (`…/automations`): the list, the inspector, checks, heartbeats and the health summary; an
  automation's editor at `…/automations/{id}`.
- Apps (`…/apps`): the list, an app's panel with Deploy, Move, logs and recent deploys.

## Inbox and Chat

- Inbox (`/{org}/inbox`): `InboxList` and `ThreadPane`, the views from `PLACES` (Mentions, Review requests,
  Agent messages, Client mail, Tests and CI, …), New message.
- Chat (`/{org}/chat`, `…/chat/{conversation}`, an agent's DM at `…/chat/agent/{chat}`): `ChatSidebar` and the
  conversation. Every box a person writes in is the one composer, `lib/composer/Composer.svelte` (chat, the
  item conversation, the inbox, Ask, the mod editor).

## Settings (`/{org}/settings/{section}`)

One page (`lib/settings/SettingsPage.svelte`) with its own nav: You, Organization, and the project's sections at
`/{org}/{KEY}/settings/{section}`. The sections are listed in `lib/settings/registry.ts`; "Find a setting"
searches them. A section with a form registers it: the page head shows the changed count, Discard and Save.
Destructive actions sit in the Danger zone at the end. Machines, People, Agents and Mods have pages of their
own (`/{org}/settings/machines`, `/{org}/people`, `/{org}/agents`, `/{org}/mods`).

## Journeys

`e2e/shell.test.ts` walks the shell end to end: sign in, switch org, switch
scope, the rail's counts, a saved view in the sidebar, the palette, Ask, the
run location, and on a phone the tab bar, More and the dark theme. Run it with
the other e2e tests (`e2e/`); keep it passing when the shell changes.
