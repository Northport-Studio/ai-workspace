# Components

An index of every component. The props contract is [component-api.md](component-api.md); the web markup is
[markup.md](markup.md) (section numbers below). Every path is under `web/css/`. All files load through
`web/pane.css` in this order: `tokens.css`, `base.css`, `components/`, `layout/`, `patterns/`.

When a class is also styled in a later file, the first file listed owns it and the later file only adapts it to a
context (for example `.p-topbar .p-ask` in `patterns/platform.css`).

## Components in the API

### Actions

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `Icon` | `svg.p-i` (+ `.xs` `.sm` `.lg`, `.spin`, `.o-<type>` tint) | `base.css` (size, stroke, tints), `components/actions.css` (`.spin`) | 2 |
| `Button` | `.p-btn` (`.primary` `.ghost` `.danger`, `.sm` `.lg`) | `components/actions.css` | 6 |
| `Button` icon only | `.p-ib` | `components/actions.css` | 6 |
| `SplitButton` | `.p-split` | `components/actions.css` | 6 |
| `Segmented` | `.p-seg` | `components/actions.css` | 6 |
| `Toolbar`, `ToolbarButton` | `.p-toolbar`, `.p-tbtn` | `components/actions.css` | 6 |

### Menus

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `Menu` | `.p-menu` | `components/menus.css` | 7 |
| `MenuItem` | `.p-mi` (+ `.p-mcheck`, `.p-msep`, `.p-mhead`) | `components/menus.css` | 7 |

### Inputs

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `TextField` | `.p-field` with `.p-field-label`, `.p-input`, `.p-field-hint`, `.p-field-error` | `components/inputs.css` | 8 |
| `Select` | `.p-select` | `components/inputs.css` | 8 |
| `Checkbox` | `.p-check` | `components/inputs.css` | 8 |
| `Switch` | `.p-switch` | `components/inputs.css` | 8 |
| `SearchField` | `.p-search` (+ `.p-token`) | `components/inputs.css` | 8 |

### Collections

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `List` | `.p-list` | `components/collections.css` | 9 |
| `ListRow` | `.p-row` | `components/collections.css` | 9 |
| `Table` | `.p-table` | `components/collections.css` | 9 |
| `Tree` | `.p-tree` (+ `.p-tw` twisty) | `components/collections.css` | 9 |

### Navigation

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `Tabs` | `.p-tabs` > `.p-tab` | `components/navigation.css` | 10 |
| `SidebarItem` | `.p-nav` > `.p-nav-item` | `components/navigation.css` | 10 |
| `Breadcrumbs` | `.p-crumbs` | `components/navigation.css` | 10 |

### Feedback

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `Badge` | `.p-badge` | `components/feedback.css` | 11 |
| `Count` | `.p-count` | `components/feedback.css` | 11 |
| `StatusDot` | `.p-status` (`.ok` `.warning` `.danger` `.accent` `.idle`) | `components/feedback.css` | 4, 11 |
| `Avatar` | `.p-avatar` + `.p-hue1`..`.p-hue8` | `components/feedback.css` | 11 |
| `AgentMark` | `.p-avatar.agent.ag-claude` / `ag-codex` / `ag-grok` / `ag-cursor` | `components/feedback.css` | 11 |
| `Alert` | `.p-alert` | `components/feedback.css` | 11 |
| `Toast` | `.p-toast` in `.p-toasts` | `components/feedback.css` | 11 |
| `Dialog` | `.p-dialog` (`-head`, `-body`, `-foot`, `-icon`) + `.p-scrim` | `components/feedback.css` | 11 |
| `ConfirmDelete` | `.p-dialog` with a `.p-btn.danger` | `components/feedback.css` | 11 |
| `EmptyState` | `.p-empty` (`-icon`, `-title`, `-text`, `-actions`) | `components/feedback.css` | 11 |
| `Spinner` | `.p-spinner` | `components/feedback.css` | 11 |
| `Skeleton` | `.p-skel` | `components/feedback.css` | 11 |
| `Progress` | `.p-progress` | `components/feedback.css` | 11 |
| `Tooltip` | `.p-tooltip` (shown from `data-tip`) | `components/feedback.css` | 11, 16 |

### Objects and agents

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `Card` | `.p-card` (`-head`, `-body`, `-foot`) | `components/containers.css` | 12 |
| `ObjectChip` | `.p-chip` (+ `.p-chips`) | `components/objects.css` | 13 |
| `BundleName` | `.p-bundle` > `.p-bundle-name` + `.p-ext` | `components/storage.css` | 13 |
| `AskButton` | `.p-btn.ghost.p-ask` | `layout/shell.css` | 13, 14 |
| `StartWork` | `.p-split.p-startwork` (+ `.p-acct`) | `patterns/platform.css` (`.p-acct` in `components/storage.css`) | 13 |
| `ModelPicker` | `.p-model` | `components/storage.css` | 13 |
| `RunCard` | `.p-run` (`-head`, `-section`, `-foot`, `.p-steps`, `.p-tests`) | `components/agents.css` | 13 |

### Layout

| Component | Web class | CSS file | Markup |
|---|---|---|---|
| `AppShell` | `.p-shell` > `.p-rail`, `.p-sidebar`, `.p-main`, `.p-agentpanel`, `.p-statusbar` | `layout/shell.css` | 14 |
| `TopBar` (desktop) | `.p-main-head` | `layout/shell.css` | 14 |
| `TopBar` (phone) | `.p-topbar` | `layout/phone.css` | 15 |
| `StatusBar` | `.p-statusbar` > `.p-status-item` | `layout/shell.css` | 14 |
| `YardMark` | `.p-appmark` with `assets/logo/yard-mark.svg` | `layout/shell.css` | 14 |
| `PhoneShell` | `.p-phone` > `.p-topbar`, `.p-phone-body`, `.p-tabbar` | `layout/phone.css` | 15 |

## CSS-only classes

These have no component in the API yet. Use the class directly; add a component (and an API row) when a framework
example needs one.

### base.css

Text and layout utilities: `.p-h1`..`.p-h4`, `.p-label`, `.p-sm`, `.p-mono`, `.p-medium`, `.p-c2`, `.p-ell`,
`.p-link`, `.p-kbd`, `.p-shortcut`, `.p-hstack`, `.p-vstack`, `.p-grow`, `.p-sep`, `.p-vsep`, `.p-t-danger`,
`.p-t-success`, `.p-theme`.

### components/

| File | Classes |
|---|---|
| `actions.css` | `.p-btngroup` |
| `menus.css` | `.p-palette` (command palette), `.p-menubar`, `.p-mbtn` |
| `inputs.css` | `.p-radio`, `.p-choice`, `.p-fieldset`, `.p-form`, `.p-form-grid`, `.p-form-actions`, `.p-inline` (inline edit), `.p-range`, `.p-filter`, `.p-box` |
| `collections.css` | `.p-bulkbar`, `.p-list-head`, `.p-group-head`, `.p-tree-group` |
| `navigation.css` | `.p-doctabs` > `.p-doctab`, `.p-side-label` |
| `feedback.css` | `.p-avatars` (stack), `.p-label-tag`, `.p-meter`, `.p-objlist`, `.p-dot-c` |
| `containers.css` | `.p-panel`, `.p-section-head`, `.p-kv`, `.p-scene`, `.p-thumb` |
| `objects.css` | `.p-preview` (hover card), `.p-drop`, `.p-dropzone`, `.p-drop-hint`, `.p-drag-ghost`, `.p-drag-badge`, `.p-thread`, `.p-comment`, `.p-react`, `.p-composer`, `.p-attach`, `.p-pin` |
| `storage.css` | `.p-bicon`, `.p-ext`, `.p-syncrow` (machine sync role), `.p-row.is-meta` (hidden `.yard/` rows) |
| `agents.css` | `.p-runloc` (run location button), `.p-loc-mi`, `.p-step`, `.p-tool`, `.p-tests`, `.p-codeblock` |

### layout/

| File | Classes |
|---|---|
| `shell.css` | `.p-titlebar`, `.p-orgmark`, `.p-side-head`, `.p-side-scope`, `.p-scope` (project switcher), `.p-pdot` (project dot), `.p-proj`, `.p-crumb-proj`, `.p-pgroup` (project group head), `.p-split-view`, `.p-inspector`, `.p-askpanel`, `.p-msg` |
| `phone.css` | `.p-largetitle`, `.p-tabbar-item`, `.p-sheet`, `.p-push`, `.p-fab` |
| `../pane-specimen.css` (own file, `@yard/pane/specimen.css`) | `.pk-*` classes for component sheets only, never in product pages (markup 18) |

### patterns/

| File | What it holds | Main classes |
|---|---|---|
| `work.css` | Inbox, items, board, docs | `.p-board`, `.p-col`, `.p-kcard`, `.p-doc`, `.p-floatbar`, `.p-letter`, `.p-itemchat`, `.p-iteminfo`, `.p-suggest`, `.p-prio`, `.p-activity`, `.p-presence`, `.p-diffstat`, `.p-unread` |
| `data.css` | Files, photos, dashboards, settings, media | `.p-where` (run location label), `.p-tiles`, `.p-jgrid`, `.p-lightbox`, `.p-shots`, `.p-filmstrip`, `.p-stat`, `.p-chart`, `.p-spark`, `.p-gauge`, `.p-legend`, `.p-settings`, `.p-setgroup`, `.p-setting`, `.p-danger-zone`, `.p-player`, `.p-wave`, `.p-machine` |
| `platform.css` | Projects, code, automations, chat, runners | `.p-projcard`, `.p-projhead`, `.p-projstore`, `.p-editor`, `.p-term`, `.p-codebar`, `.p-diffbar`, `.p-minimap`, `.p-chat`, `.p-askbar`, `.p-mrun`, `.p-plan`, `.p-pstep`, `.p-runner`, `.p-deploy`, `.p-reporow`, `.p-proto`, `.p-embed`, `.p-cl`, `.p-optcard`, `.p-formsec`, `.p-objtile`, `.p-mention-q` |
| `site.css` | Marketing site and docs site | `.p-site`, `.p-site-nav`, `.p-site-mega`, `.p-site-hero`, `.p-site-display`, `.p-site-plans`, `.p-site-addon`, `.p-site-docs`, `.p-site-footer` and the other `.p-site-*` parts |

## Known gaps

- `.p-chip.xproj` (cross-project chip) keeps the project key in full text colour; the project dot inside
  `.p-chip-id` does the visual work, and without one the chip draws a dot in its `--o-*` type colour.
- The legacy `.p-avatar.agent.scout` and `.builder` colours were removed in 0.2.
