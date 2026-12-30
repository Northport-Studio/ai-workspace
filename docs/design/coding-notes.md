# Coding notes from the design

Behaviour the first design prototypes (now removed) encoded, and what the build does with it, then how to write
Pane markup, build a settings page and host a view slot. The visual rules are in [README.md](README.md) and
[tokens.md](tokens.md).

## Adopted as-is

| Note from the prototype | Where it lands |
| --- | --- |
| Project branch is `<slug>`, unprefixed (`<slug>-project` for a reserved name like `main`; `ctr/<slug>` for projects made before); slug is the lowercased title, non-alphanumerics → `-`, max 28 chars | `packages/shared/src/slug.ts`, runner worktree creation |
| Project title = first sentence of the instructions, max 42 chars | API container creation |
| Project statuses `creating → draft → ready → done`, shown as WRITING SPEC / DRAFT / WORKING / DONE in the sidebar row (the header shows no stages). The label also follows `agentState`: NEEDS INPUT while the agent asks, ERROR when a run failed, STOPPED when it stopped short, SETUP FAILED when creating failed; WORKING only while the agent runs | `container.status` and `container.agentState`, `containerStatusInfo` (`packages/shared/ui/app/container-status.ts`), read by `SidebarContainerRow`, `ContainerToolbar`, `ContainerBox` and Settings → Projects |
| Stop returns the project to `draft` | container stage machine |
| Done bar steps: Push changes → Open PRs → Merge PRs → Delete project | Done flow |
| Workspace files: `canvas/`, `uploads/`, `contexts/`, `.yard/` | runner filesystem layout |
| Terminal prompt `~/workspace $` for the workspace and `~/<slug> $` for a project | terminal prompts and working directories |
| Autosave 20 s after the last edit; manual Save takes an optional message; history lists commits with Revert | runner commit batching, footer popovers |
| Linking a block to a project keeps it on the workspace canvas; dropping onto a group **moves** it (with a confirm), and dragging it out again asks too | canvas drop handling |
| A chat-log block is created next to the project when the project is created, and survives its deletion | container creation |
| Project canvas edits are local (`LOCAL EDIT`) until "Sync to workspace"; Discard drops them | container canvas |
| Chat context: selected blocks on the workspace, selected cards in a project; with nothing selected nothing is the context on the workspace (unless the account reads the whole workspace), and everything linked to it in a project | chat context builder |
| Worktrees can be `new worktree` or `read-only` per repo in Create spec | `container_repo.mode` |
| Highlights are `dir`, `file` or `lines` with an optional note; they set priority and never restrict | canvas model, agent prompt |
| Runner kinds `OFFICIAL`, `OFFICIAL · PRO`, `ORG`; offline runners cannot be picked; workspaces on an offline runner are read-only | runner registry, workspace cards |
| A workspace can move to another runner ("copies files from persistent storage… containers restart") | workspace settings |
| Retention choices 30 / 90 / 365 days or forever | `org.retention_days` (0 = forever) |
| Storage providers R2, S3, GCS; optional "workspace history remote" to push every workspace commit | `org_storage`, `org.history_remote` |
| Share roles Owner / Editor / Viewer; "Anyone in <org>": can view / can edit / no access | workspace sharing |
| Keys: `V` select, `H` hand, `Esc` clears selection and closes Expand, middle mouse pans | canvas gestures |
| Sidebars 250 / 340px resizable 180–520; spec pane 460px resizable 280–900 | layout state |
| Groups (block type `context`) can be reused from other workspaces ("Billing rules · from Billing workspace") | context import |
| The Repo setup block lists org repos not yet on the canvas and can create a new GitHub repo | repo attach flow |

## Deliberate differences

| Prototype | Build | Why |
| --- | --- | --- |
| The thing a person creates per task is called a "container" | Called a **project** in everything a person reads; code, routes and the API keep `container` | "Container" also means the Docker box it runs in |
| Sign in with GitHub / Google / emailed link | Email + password, with an emailed 6-digit verification code (logged to the console for now) | Product decision; the layout is kept |
| Project path shown as `/containers/<slug>` | `~/<slug>` | Each workspace is a POSIX user whose home is the workspace; a project is a directory in it |
| Integrations step (Luma, Figma, Linear) | Omitted | Out of scope; listed in the roadmap |
| Model list (Opus, Sonnet, GPT, GLM) with org keys | Agent + model picked from the CLIs the user has signed in to (Claude Code, Codex, Cursor) | Agents run as CLIs inside containers with per-user accounts |
| Notes are a flat list of text rows | Rich-text document with nested headings, lists and to-dos, edited collaboratively | Product summary asks for nesting and live collaboration |
| Files tab is a plain textarea on paper | Monaco editor with a file tree, on the same paper-toned pane | Syntax highlighting and real editing |
| Spec "locks" on Start working | Spec stays editable; the agent is told when it changes | Collaborative refinement continues during work |
| Project canvas is a column of small `KIND · LINKED` cards | The same full canvas as the workspace, on the project's own document: blocks can be edited, moved and added, with `LOCAL EDIT` until synced back | The summary asks for content that is edited inside a project and synced back on request; read-only cards could not do that |
| No zoom control, notifications or screenshot button | Zoom / Fit control on the canvas, a notifications bell in the header, Take a screenshot… in a project's menu | Needed by features the prototype does not cover |
| Home / Auth copy ("approve line by line", tags) | Rewritten for canvas → spec → project → PRs | The prototype flags this copy as outdated |

## Writing Pane markup (`.p-*`)

Pane's classes come with `tokens.css` (it imports `@yard/pane/pane.css`), so any component or page can use
them. The class list is Pane's [`markup.md`](../../packages/pane/docs/markup.md); the component API it maps
to is [`component-api.md`](../../packages/pane/docs/component-api.md).

- **Use the shared component first** (`Button`, `Banner`, `Status`, `EmptyState`, `SettingRow`, ...): it draws
  the Pane class and its states. Write a `.p-*` class directly only where no component exists yet, or for
  layout: `.p-hstack`, `.p-vstack`, `.p-ml-auto`, `.p-c3`, `.p-sm`, `.p-titlebar`, `.p-sidebar`,
  `.p-side-label`, `.p-nav` / `.p-nav-item` (`.is-current`, with `aria-current`) / `.p-nav-count`.
- **Tokens in Tailwind are Pane-native**: `bg-(--panel)`, `bg-(--hover)`, `bg-(--press)`, `text-(--text-2)`,
  `border-(--line)`, `rounded-(--r-2)`, `rounded-(--r-3)`, `text-(length:--text-sm)/(--lh)`. Not the old
  names (`bg-surface`, `text-fg-muted`, `rounded-control`, `rounded-panel`, `text-body`, `text-small`,
  `*-gray-N`, `*-brand-*`), not a px text size, not raw hex. See [tokens.md](tokens.md#how-to-use-them).
- **Icons** are Pane's sprite (`Icon name="…"`, names from Pane's [`icons.md`](../../packages/pane/docs/icons.md)),
  never an inline SVG or another icon set.
- **Shared components are stateless**: everything they show comes from props, everything they do goes out
  through callbacks. State and fetching live in a `*.svelte.ts` next to the page (tests use
  `apps/web/src/lib/testing/runes.ts`). A rare piece of local UI state (an open menu) carries a
  `// ui-state:` comment saying why.
- **Checks**: `bun run check:pane` fails on old names and non-sprite icons in `packages/shared/ui` and
  `apps/web/src` outside the baseline (`scripts/pane-baseline.txt`; when you clean a file, delete its line by
  hand). `bun run check:stateless` fails on a shared component that fetches, uses storage or copies a prop into an
  unmarked `$state`. `bun run check:tokens` fails on raw
  values.

## Settings components

Every settings page (You, Org, a project; the desktop window's Settings too) is built from the same pieces in
`packages/shared/ui` (imported from `@yard/shared/ui`; the files are in `settings/`, `controls/` and `layout/`), all
drawing Pane's settings markup:

```html
<section class="p-setgroup">
  <div class="p-setgroup-head"><h2>Organisation</h2></div>
  <div class="p-setgroup-body">
    <div class="p-setting">
      <div class="p-setting-text"><div class="p-setting-label">Name</div><div class="p-setting-desc">…</div></div>
      <div class="p-setting-ctl">…</div>
    </div>
  </div>
</section>
```

| Piece | Draws | Use |
| --- | --- | --- |
| `SettingsLayout` | The page: nav beside the body | One per settings page |
| `SettingsNav` | Grouped `.p-nav` (You / Org / project), counts, alert dots, the "Find a setting" field | The settings sidebar; `groups`, `current`, `onquery`, `onfind` |
| `SettingsSection` | `.p-setgroup` with its head | One per group of settings |
| `SettingRow` (`controls`) | `.p-setting`: label, description, control | One per setting |
| `KeyValue` (`layout`) | A read-only list of facts | Ids, versions, dates |
| `UnsavedBar` | "3 unsaved changes", Discard, Save (disabled with its `reason`), the save failure | Pages that save on a button rather than per field |
| `DangerZone` | `.p-danger-zone`: each action with what it loses and a danger button | Delete, transfer, leave; `onaction(id)` opens `ConfirmDelete` |
| `SettingsForm` (`settings-form.svelte.ts`) | Not markup: `saved`, `draft`, `changed`, `count`, `errors`, `canSave`, `set`, `discard`, `reset`, `save` | The page's draft; feed `count`, `canSave` and `failure` to `UnsavedBar` |

A setting saves on change when it is a single switch or choice; a page with fields that belong together
(names, URLs, limits) uses `SettingsForm` and `UnsavedBar`. Stories for each are under "Settings" in
`/design-system`.

## View slots

A mod's view (`packages/shared/src/view/schema.ts`, `VIEW_SLOTS`) names the slot it fills. Each slot has one
host in the shell, and the host draws the view inside Pane's own container for that place:

| Slot | Host |
| --- | --- |
| `sidebar.section` | A sidebar group below the app's own items |
| `pane.tab` | A tab in the object view's right inspector (`.p-inspector`) |
| `project.tab` | A project sidebar entry under "Mods" |
| `project.overview.card` | A card in the project home grid |
| `home.card` | A card in the org home grid |
| `doc.block` | A block in Docs |
| `chat.card` | A card in the Chat stream |
| `canvas.block` | A block on the canvas (`.ycanvas`) |
| `entity.hover` | The hover card on an `ObjectChip` |
| `settings.section` | The "Mods" group in each settings scope (a `SettingsSection`) |
| `everything.view` | A view inside Files and search |
| `nav.hover` | The rail item's hover card |

A mod's `nav` entries (`mod.json` `nav.where/top/order/badge/phone/hover`) go in the rail's "Apps" overflow
and the project sidebar; `phone: true` puts them in the phone's More sheet. A view never brings its own
chrome or colours: its elements render as Pane components, so a slot looks like the place it sits in.

## Adding a component to the design system

Run `bun run check:catalog`, `bun run check:tokens`, `bun run check:pane` and
`bun run check:stateless` after adding one.

Export it from `packages/shared/ui`, add its name to the section's
`*.covers.ts`, then add a story in `apps/web/src/lib/catalog/stories/` (see
[Stories in the README](README.md#stories)). A component that cannot be
driven by props gets its state exposed as props with defaults, so production
behaviour is unchanged; fixtures go in `apps/web/src/lib/catalog/*-demo.ts`.

## Not built yet (roadmap)

A place with `built: false` in `lib/shell/places.ts` shows the shell's fallback
(`PlaceFallback.svelte`); the Hierarchy sheet tags it "Not built". Beyond that:
Luma, Figma and Linear integrations; approving each AI change to the spec;
multiple chat tabs; dictation; comments;
hosted "apps" for worktrees.

## Overlays in the viewer

The design-system preview frame is marked `data-portal-root`. `Modal` and `Drawer` portal into the nearest such frame (and size themselves to it) instead of `document.body`, so an overlay story stays inside the preview. Anchored panels (`Menu`, `Popover`) still go to the body next to their button. Outside the viewer nothing carries the attribute, so production behaviour is unchanged. The browser test `e2e/overlays.test.ts` opens each overlay story from its control and checks it stays in the frame and closes with Escape.
