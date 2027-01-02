# Component API

One contract for every platform. React, Svelte and React Native expose the same components with the same
prop names and values, so a screen reads the same in each. Web components render the classes from
`web/pane.css` (see `docs/markup.md`); they never restyle them. React Native maps the same props to
`tokens/` values.

Naming: React and React Native use `onPress`-style callbacks as listed (`onClick` on web is also accepted by
forwarding rest props). Svelte uses the same names as props (`onclick`, `onchange`) in Svelte 5 style, and
`children` / named snippets instead of React children and render props.

## Shared types

| Type | Values |
|---|---|
| `Tone` | `neutral` `accent` `success` `warning` `danger` `info` |
| `Size` | `sm` `md` `lg` (default `md`) |
| `IconSize` | `xs` 12, `sm` 14, `md` 16, `lg` 20, `xl` 32 |
| `ObjectType` | `issue` `doc` `file` `message` `prototype` `person` `run` `test` `canvas` `flow` `app` `photo` (colour `--o-<type>`; icons: `circle-dot` `file-text` `file` `message-square` `frame` `user` `activity` `flask-conical` `frame` `workflow` `app-window` `image`) |
| `ObjectState` | `ok` `missing` `no-access` `archived` `loading` |
| `AgentMark` (data) | `{ label, bg, fg, icon? }`: `label` is the two-letter glyph, `bg`/`fg` are CSS colours (normally `var(--provider-*)` and `var(--on-accent)`), `icon` a sprite id shown instead of the glyph. Replaces `AgentKey`. |
| `AgentKey` (legacy) | `claude` `codex` `grok` `cursor`; still maps to `.ag-<key>` and the `agent` tokens, but new code passes an `AgentMark` |
| `BundleType` | `doc` (.ydoc) `proto` (.yproto) `item` (.item) `flow` (.flow) |

## Actions

| Component | Props | Web markup |
|---|---|---|
| `Icon` | `name` (sprite id without `i-`), `size: IconSize`, `tint?: ObjectType`, `spin?` | `svg.p-i` + `use` |
| `Button` | `variant: default primary ghost danger dangerGhost`, `size`, `icon?`, `iconOnly?` (needs `label` for a11y), `loading?`, `disabled?`, `pressed?` (toggle), `onPress` | `.p-btn` |
| `SplitButton` | `label`, `icon?`, `variant`, `size`, `items: MenuItem[]`, `onPress`, `onSelect(id)` | `.p-split` |
| `Segmented` | `options: {value,label,icon?}[]`, `value`, `onChange` | `.p-seg` |
| `Toolbar` | `children`; `ToolbarButton` = `Button` with `variant="ghost"` | `.p-toolbar` |
| `ButtonGroup` | `items: {value,label,icon?,iconOnly?,keys?,disabled?}[]`, `value?` (set: exclusive, `aria-pressed`), `onPress(value)`, `size?`, `label` (group name) | `.p-btngroup > .p-btn` |

## Menus

| Component | Props |
|---|---|
| `Menu` | `trigger` (element or snippet), `items: MenuItem[]`, `onSelect(id)`, `align?: start end` |
| `MenuItem` (data) | `{ id, label, icon?, shortcut?, danger?, checked?, disabled?, meta?, separator? }` |
| `MenuItem` (row) | `icon?`, `shortcut?`, `onSelect?`, `submenu?` (snippet of rows), `submenuLabel?`. A submenu opens on hover, Right, Enter or Space and closes on Left; Esc closes the whole menu. Markup `.p-mi[aria-haspopup] > .p-sub-caret`, `.p-menu.p-submenu`. |

Menus look like menus: solid accent selection on the active row, shortcuts right aligned in mono.

## Inputs

| Component | Props |
|---|---|
| `TextField` | `label?`, `value`, `onChange(value)`, `placeholder?`, `hint?`, `error?`, `icon?`, `disabled?`, `multiline?` |
| `Select` | `label?`, `options: {value,label,icon?}[]`, `value`, `onChange` |
| `Checkbox` | `checked`, `onChange(checked)`, `label?`, `indeterminate?`, `disabled?` |
| `Switch` | `checked`, `onChange(checked)`, `label?`, `disabled?` |
| `SearchField` | `value`, `onChange`, `tokens?: {key,value}[]`, `placeholder?` |
| `FormGrid` | `children` (fields, two columns, one on a phone), `actions?` (right-aligned buttons). Markup `.p-form-grid` + `.p-form-actions`. |

## Collections

| Component | Props |
|---|---|
| `List` | `children` rows; `selectable?` |
| `ListRow` | `title`, `icon?`, `tint?: ObjectType`, `meta?`, `trailing?`, `selected?`, `focused?` (solid vs soft selection), `checked?`, `onPress` |
| `Table` | `columns: {key,label,width?,align?,sortable?}[]`, `rows`, `selected?: id[]`, `sort?`, `onSort`, `onSelect` |
| `Tree` | `nodes: {id,label,icon?,children?}[]`, `expanded: id[]`, `selected?`, `onToggle`, `onSelect` |

## Navigation

| Component | Props |
|---|---|
| `Tabs` | `items: {value,label,icon?,count?}[]`, `value`, `onChange` |
| `SidebarItem` | `label`, `icon?`, `count?`, `active?`, `dot?: hue 1-8`, `onPress` |
| `Breadcrumbs` | `items: {label,href?}[]` |

## Feedback

| Component | Props |
|---|---|
| `Badge` | `tone: Tone`, `children` |
| `Count` | `value`, `tone?` |
| `StatusDot` | `tone` |
| `Avatar` | `initials`, `hue: 1-8`, `size` |
| `AgentMark` | `mark: AgentMark`, `size`. Square, two-letter glyph or icon, own colour from `mark.bg` / `mark.fg` (web: `style="--ag-bg; --ag-fg"` on `.p-avatar.agent`). `agent: AgentKey` is still accepted. There is no generic "Yard agent". |
| `Alert` | `tone`, `title`, `children?`, `action?`. Icons: info `info`, success `circle-check`, warning `triangle-alert`, danger `octagon-alert`. |
| `Toast` | `tone`, `title`, `action?`, `onDismiss` |
| `Dialog` | `open`, `title`, `children`, `actions`, `onClose` |
| `ConfirmDelete` | `open`, `name`, `onConfirm`, `onCancel`, `objects?: {id,name,icon?,meta?}[]` (what goes with it, `.p-objlist`). Names the thing; danger button says "Delete <name>". |
| `LabelTag` | `color?` (sets `--c`, the dot), `title?`, `children`. Markup `.p-label-tag`. |
| `EmptyState` | `icon`, `title`, `body?`, `action?` |
| `Spinner` / `Skeleton` / `Progress` | `size` / `width,height` / `value 0-100` |
| `Tooltip` | `label`, `children`. A `data-tip-kbd` shortcut renders as `.p-shortcut` after the label. |

## Objects and agents (Yard)

| Component | Props |
|---|---|
| `Card` | `title?`, `children`, `footer?` |
| `ObjectChip` | `type: ObjectType`, `id?` (YARD-142), `title`, `project?: {key,hue}` (sets `.xproj`), `state?: ObjectState` (default `ok`; web `data-state`; missing: struck through, `circle-slash` icon; no-access: `lock` icon, title "No access"; archived: outlined, `archive` icon; loading: skeleton title) |
| `BundleName` | `type: BundleType`, `name`. Suffix always in `text3`, never coloured. |
| `AskButton` | `agent`, `label?` ("Ask Claude"), `pressed`, `onPress`. Same place in every app top bar; shortcut Cmd+J. |
| `StartWork` | `agent`, `account`, `accounts: {agent,account,owner}[]`, `onStart`, `onPick`. Moving a card by hand never starts an agent; this button is the only way. |
| `ModelPicker` | `value: {agent,account}`, `accounts`, `onChange` |
| `RunCard` | `agent`, `title`, `status: running done failed waiting`, `steps?: {label,status}[]` |

## Layout

| Component | Props |
|---|---|
| `AppShell` | `rail`, `sidebar?`, `main`, `agentPanel?`, `statusbar?` (slots / snippets) |
| `TopBar` | `title`, `crumbs?`, `actions?` (Ask goes last) |
| `StatusBar` | `children` |
| `YardMark` | `size` (16 to 64). Uses `assets/logo/yard-mark.svg`. |
| `PhoneShell` (web) / `Screen` (native) | `title`, `children`, `tabs?` |

## Primitives and layout added in 0.2

Each entry lists props, events, slots, states and keys. Sheets: `examples/html/round-4/components-menus.html`,
`components-inputs.html` and `components-layout.html`. Accessibility notes per component are in `docs/states.md`.

### Primitives

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `Popover` | `open`, `anchor` (element or rect), `side?: bottom top left right` (default bottom, flips when it does not fit), `align?: start center end`, `offset?` (4), `modal?`, `title?`, `initialFocus?` | `onOpenChange(open)` | `children`, `head?`, `foot?` | closed, open, flipped (`data-side`) | Esc closes and returns focus to the anchor; Tab stays inside when `modal`; focus moves to `initialFocus` or the first focusable on open | `.p-popover` |
| `Kbd` | `keys: string[]` (`["Mod","K"]`), `platform?: mac pc auto` | - | - | - | - (display only). `Mod` renders `Cmd` on Mac and `Ctrl` on PC; `Alt` renders `Option` on Mac | `kbd.p-kbd` per key |
| `Banner` | `tone: Tone` (default info), `title?`, `dismissible?` | `onDismiss` | `children`, `actions?` | shown, dismissed | Tab reaches actions then the close button; no focus steal on show | `.p-banner.<tone>` |
| `Radio` | `value`, `checked`, `label`, `sub?`, `disabled?` | `onChange(value)` | - | default, hover, focus, checked, disabled | Space checks; inside a group arrows move and check | `.p-radio` |
| `RadioGroup` | `options: {value,label,sub?,disabled?}[]`, `value`, `direction?: column row`, `label` | `onChange(value)` | - | as Radio | one Tab stop; arrows move the selection, wrapping | `.p-radios` |
| `RadioCard` | as `RadioGroup` plus `icon?` and `meta?` per option | `onChange(value)` | `option` (custom body) | default, hover, focus, checked, disabled | as `RadioGroup` | `.p-radiocards > label.p-optcard` |
| `Slider` | `value`, `min` (0), `max` (100), `step` (1), `label`, `format?(v)`, `ticks?: number[]`, `disabled?` | `onChange(v)` (live), `onCommit(v)` (on release) | - | default, hover, focus, dragging, disabled | arrows step, Shift+arrows 10 steps, PageUp/PageDown 10 steps, Home/End min/max | `.p-slider` + `input.p-range` |
| `DatePicker` | `value: Date or {start,end}`, `mode?: single range`, `min?`, `max?`, `presets?: {label,value}[]` (relative, "In 3 days"), `placeholder?`, `weekStart?: 0 1` | `onChange(value)` | - | closed, open, typing, invalid | Enter or Down opens; arrows move a day, PageUp/PageDown a month, Home/End week start and end, Enter picks, Esc closes; the input parses typed dates and phrases ("tomorrow", "in 3 days") | `.p-datepicker` trigger + `.p-popover > .p-cal` + `.p-cal-quick` |
| `InlineEdit` | `value`, `placeholder?`, `multiline?`, `validate?(v) -> string or null`, `disabled?` | `onCommit(value)`, `onCancel` | - | idle, hover, focus, editing, saving, error, empty | Enter or F2 starts; Enter commits (Mod+Enter when multiline); Esc cancels and restores; blur commits | `.p-inline-edit` |
| `Sheet` | `open`, `side?: bottom right` (bottom on phones, right on desktop), `title`, `detents?: medium large` (phone) | `onClose` | `children`, `foot?` | closed, open, dragging (phone) | Esc closes; focus trapped while open and returned to the trigger; phone: drag the grab handle down to close | `.p-sheet` (phone), `.p-sidesheet` (desktop) |
| `ContextMenu` | `items: MenuItem[]`, `target` (element the menu belongs to) | `onSelect(id)`, `onOpenChange` | `children` (the target) | closed, open; the target row gets `.is-context` | right click, Shift+F10 or the Menu key opens at the focused row; then as `Menu` (arrows, Enter, Esc, type to jump) | `.p-menu.p-ctx` |
| `MenuBar` | `menus: {label, items: MenuItem[]}[]` | `onSelect(id)` | - | idle, open (one menu at a time) | Alt or F10 focuses the bar; Left/Right move between menus (and keep the open state); Down opens; Esc closes back to the bar | `.p-menubar > .p-mbtn` |
| `Palette` | `open`, `placeholder?`, `scopes?: {key,label}[]` (prefix chips like `>` commands, `#` items), `items` (async source), `footer?` | `onSelect(item)`, `onQuery(q)`, `onClose` | `item` (row renderer), `empty` | closed, open, loading, empty | Mod+K opens; Up/Down move; Enter runs; Mod+Enter runs in a new tab; Tab or Backspace on empty query switches scope; Esc closes | `.p-palette` |
| `FileFinder` | as `Palette`, `items: {path,name,type,meta?}[]`, `matches?: [start,end][]` | `onOpen(path, {split?})` | - | as `Palette` | Mod+P opens; Mod+Enter opens to the side; matched letters are bold | `.p-palette.p-finder` |

### Layout

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `SplitView` | `direction: row col`, `sizes: number[]` (fractions), `min?: number[]` (px), `collapsible?: boolean[]` | `onResize(sizes)`, `onFocusPane(i)` | one child per pane | per pane: focused (`.is-focus-pane`), collapsed | F6 / Shift+F6 cycles focus between panes | `.p-splitview[data-dir]` |
| `Resize` | `orientation: vertical horizontal`, `value` (px), `min`, `max`, `step?` (8), `bigStep?` (40), `label` | `onChange(px)`, `onReset` | - | idle, hover, focus, dragging | arrows step, Shift+arrows big step, Home/End min/max, Enter or double click resets | `.p-resize` (`role="separator"`) |
| `DocTabs` | `tabs: {id,title,icon?,dirty?,pinned?,preview?,agent?}[]`, `active`, `closable?` | `onSelect(id)`, `onClose(id)`, `onReorder(ids)`, `onPin(id)` | `trailing` | tab: idle, hover, active, dirty, pinned, preview (not kept: slanted title), dragging | Ctrl+Tab / Ctrl+Shift+Tab next and previous; Mod+W closes; Mod+Shift+P pins; arrows move within the tab list, Delete closes the focused tab | `.p-doctabs > .p-doctab` |
| `BottomPanel` | `open`, `tabs: {id,label,count?}[]` (terminal, output, problems), `active`, `height`, `maximized?` | `onSelect(id)`, `onToggle`, `onResize(px)`, `onMaximize` | one per tab, `actions` | open, collapsed, maximized | Ctrl+backtick toggles; focus moves into the panel when it opens and back to the editor when it closes | `.p-bpanel` (+ `.is-max`, `.is-collapsed`) |
| `RightPanel` | `open`, `tabs: {id,label,icon?}[]` (Chat, Info, History), `active`, `width` | `onSelect(id)`, `onToggle`, `onResize(px)` | one per tab, `actions` | open, collapsed | Mod+. opens Chat; Mod+Alt+B toggles; Esc in the panel returns focus to the main area | `.p-rpanel` |
| `Inspector` | `sections: {id,title,open?}[]` | `onToggle(id, open)` | one per section | section open, closed | sections are `details/summary`: Enter or Space toggles | `.p-inspector > details.p-inspector-sec` |
| `KeyValue` | `rows: {key,value,mono?,editable?}[]`, `layout?: grid stack`, `keyWidth?: 96 140` | `onEdit(key, value)` (editable rows use `InlineEdit`) | `value` (custom renderer) | row: idle, editing | as `InlineEdit` for editable rows | `.p-kv` (+ `.wide`, `.stack`) |

## Data, code and rich added in 0.2

Same columns as the primitives above. "Reuses" means the class already existed in 0.1 and the component renders
it; "new" CSS is in `web/css/patterns/data.css` (DataGrid, Chart series, Timeline), `web/css/patterns/code.css`
(DiffView, ConflictEditor, Git UI) and `web/css/patterns/rich.css` (editor chrome, CanvasGround, ImageViewer
controls, Backlinks). Sheets: `examples/html/round-4/components-data.html`, `components-code.html`,
`components-rich.html` and `components-patterns.html`. Accessibility notes are in `docs/states.md`.

### Data

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `DataGrid` | `columns: {id,label,width?,min?,pinned?: left right,sortable?,editable?,align?: start end,type?: text number date chip}[]`, `rows` (virtual: only the visible window renders), `rowHeight?` (`--row`), `sort?: {id,dir: asc desc}[]`, `selection?: ids`, `getId(row)` | `onSort(sort)`, `onResizeColumn(id,px)`, `onReorderColumns(ids)`, `onPin(id,side)`, `onSelect(ids)`, `onEdit(rowId,colId,value)`, `onRangeChange(start,end)` | `cell` (per column renderer), `header`, `empty` | cell: idle, hover, focus (active cell ring), selected row, editing, invalid; column: resizing, dragging, pinned, sorted | grid navigation: arrows move the active cell, Home/End row start and end, Mod+Home/End first and last cell, PageUp/PageDown a page; Enter or F2 edits, Esc cancels, Enter commits and moves down, Tab commits and moves right; Space selects the row, Shift+arrows extend; Mod+A selects all; on a header, Enter sorts and Alt+Left/Right moves the column | new `.p-grid` (`.p-grid-head`, `.p-grid-row`, `.p-grid-cell`, `.is-pinned`, `.p-grid-resize`) |
| `Kanban` | `columns: {id,title,count?,wip?,collapsed?,icon?,note?,hint?}[]`, `cards: {id,column,...}[]`, `canDrop?(card,column)` | `onMove(cardId, column, index)`, `onCollapse(column, collapsed)`, `onOpen(cardId)` | `card` (card body), `columnActions`, `before(card, index)` (sub-header before a card), `columnFoot` | column: idle, armed, over (shows `hint` as `.p-drop-hint`), over WIP (`.is-full`), collapsed; card: idle, hover, focus, selected, dragging, ghost | arrows move focus between cards and columns; Space lifts a card, arrows move it, Space drops, Esc cancels (announced); Enter opens | reuses `.p-board > .p-col > .p-col-head + .p-col-body > .p-kcard` and `.p-kslot`; new `.p-col.is-collapsed`, `.p-col-wip`, `.p-col.is-full` |
| `Chart` | `kind: line bar area sparkline donut`, `series: {id,label,values: number[],color?: 1..8}[]`, `x: (string or Date)[]`, `stacked?`, `yFormat?(v)`, `height?` (160), `legend?` | `onHover(index or null)`, `onSelect(index)` | `tooltip` | idle, hover (column highlight + tip), focus, series dimmed (legend hover), empty, loading | the plot is one Tab stop; Left/Right move the hover column and the tip follows; Home/End first and last; Enter selects | reuses `.p-chart`, `.p-chart-tip`, `.p-legend`, `svg.p-spark`; new series classes `.c1..c8` (stroke/fill from `--chart-1..8`), `.p-chart .area`, `.p-donut` |
| `Timeline` | `lanes: {id,label,icon?}[]`, `events: {id,lane,at,tone?,label}[]`, `ranges: {id,lane,start,end,tone?,label}[]`, `start`, `end`, `now?`, `zoom?: number` | `onZoom(start,end)`, `onSelect(id)`, `onHover(id or null)` | `event` (tooltip body) | idle, hover, selected, live (`now` line), zoomed | Tab enters the lanes; Up/Down lanes, Left/Right items in a lane; +/- zoom, 0 fits; Enter selects | new `.p-timeline` (`.p-tl-axis`, `.p-tl-lane`, `.p-tl-ev`, `.p-tl-range`, `.p-tl-now`) |

### Code

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `DiffView` | `hunks: {header, lines: {kind: ctx add del, old?, new?, text, words?: [start,end][]}[]}[]`, `mode: unified split`, `collapseUnchanged?` (3 lines of context), `comments?: {line,side,threadId}[]`, `path`, `stat?` | `onComment(line, side)`, `onExpand(hunkIndex)`, `onMode(mode)` | `thread` (inline comment thread), `fileActions` | line: ctx, add, del, word change (`<mark>`), hover (comment gutter `+`), commented; hunk: collapsed, expanded | `n`/`p` next and previous change; `c` comments on the focused line; Enter on a collapsed fold expands it; Mod+Shift+M toggles unified/split | new `.p-diff` (`.p-diff-file`, `.p-diff-hunk`, `.p-dl.add/.del/.ctx`, `.p-diff-fold`, `.p-diff-gut`); reuses `.p-diffstat` and `.p-diffbar` |
| `ConflictEditor` | `path`, `ours: string`, `theirs: string`, `base?: string`, `result: string`, `conflicts: {id,oursRange,theirsRange,resultRange,resolved?}[]` | `onAccept(id, side: ours theirs both)`, `onChange(result)`, `onDone` | `toolbar` | per conflict: open, resolved; editor: dirty, all resolved | Alt+Up/Down previous and next conflict; Alt+1 ours, Alt+2 theirs, Alt+3 both; Mod+S marks done when all are resolved | new `.p-conflict` (three `.p-conflict-pane`, `.p-conflict-hunk.ours/.theirs`, `.p-conflict-accept`); panes use `.p-editor` |
| `BranchPicker` | `branches: {name,current?,remote?,ahead?,behind?,updated?}[]`, `value`, `canCreate?` | `onSelect(name)`, `onCreate(name)` | - | as `Menu` + search; current branch has a check | as `Palette` (type to filter, Up/Down, Enter; Mod+Enter creates from the query) | `.p-popover` + `.p-palette-list`; trigger new `.p-branch` |
| `CommitRow` | `sha`, `message`, `author`, `at`, `refs?: string[]`, `stat?`, `lane?` (GraphLane data), `signed?` | `onOpen(sha)`, `onCopySha(sha)` | `actions` | idle, hover, selected, HEAD | in a list: as `List` (arrows, Enter opens) | new `.p-commit` (`.p-commit-sha`, `.p-commit-ref`); reuses `.p-row` |
| `ChangeList` | `staged: Change[]`, `unstaged: Change[]` with `Change = {path, status: A M D R U, add?, del?}` | `onStage(paths)`, `onUnstage(paths)`, `onDiscard(paths)`, `onOpen(path)` | `rowActions` | group open/closed; row: idle, hover, selected, conflicted (`U`) | as `Tree`; Space stages or unstages the focused row; Mod+Enter commits | new `.p-changes` (`.p-change`, `.p-change-st.a/.m/.d/.r/.u`); reuses `.p-group-head`, `.p-diffstat`, `.p-ftree-mark` letters |
| `GraphLane` | `lanes: {col, color: 1..8, kind: commit merge pass start end}[]` per row, `width?` | - | - | - (decorative, beside `CommitRow`) | - | new `svg.p-graph` (`.ln`, `.node`, colour `.c1..c8`) |
| Terminal theme | `--term-bg`, `--term-fg`, `--term-cursor`, `--term-selection`, `--ansi-0..15` | - | - | light, dark | - | `web/themes/xterm.ts` exports `xtermLight` and `xtermDark` (xterm.js `ITheme`); `.p-term` reuses the same tokens |
| Monaco and highlight themes | generated by `scripts/build-themes.ts` from `tokens/tokens.json` | - | - | light, dark | - | `web/themes/monaco-light.json`, `monaco-dark.json` (`IStandaloneThemeData`), `web/themes/hljs.css` (`.hljs-*` on `var(--syn-*)`, so it follows `data-theme` and `.p-dark`) |

### Rich

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `EditorToolbar` | `marks: {id,label,icon,active?,disabled?,shortcut?}[]`, `blockType`, `mode: rich source` | `onCommand(id)`, `onBlockType(type)`, `onMode(mode)` | `trailing` | button: idle, hover, active (`aria-pressed`), disabled; overflow menu when narrow | `role="toolbar"`: one Tab stop, Left/Right move, Home/End; Alt+F10 focuses it from the editor, Esc returns | new `.p-edtoolbar`; reuses `.p-ib`, `.p-tbtn`, `.p-vsep`, `.p-select` |
| `BubbleMenu` | `open`, `anchor` (selection rect), `marks` (as EditorToolbar), `link?` | `onCommand(id)`, `onLink(href)` | - | closed, open, link edit | as EditorToolbar; Mod+K opens the link field; Esc closes and keeps the selection | reuses `.p-floatbar` (on `.p-popover` positioning) |
| `SlashMenu` | `open`, `query`, `items: {id,label,icon,group,hint?,shortcut?}[]` | `onSelect(id)`, `onClose` | - | open, filtered, empty | Up/Down, Enter inserts, Esc closes and leaves the `/query` as text; typing filters | `.p-menu` + `.p-mhead` groups; caret line reuses `.p-doc-slash` |
| `BlockHandle` | `blockId`, `draggable?` | `onAdd(blockId)`, `onMenu(blockId)`, `onDragStart(blockId)` | - | hidden, shown on hover or focus of the block, dragging; drop line `.p-drop-line` | Mod+Alt+Up/Down moves the block; Mod+/ opens the block menu | reuses `.p-blockh`; new `.p-drop-line` |
| `TableControls` | `rows`, `cols`, `active: {row,col}` | `onInsert(kind: rowAbove rowBelow colLeft colRight)`, `onDelete(kind)`, `onHeader(toggle)` | - | idle, row or column hovered (grip shown), selected | Tab / Shift+Tab next and previous cell; Mod+Enter adds a row below; the grip opens a menu with Enter | new `.p-tablectl` (`.p-tablectl-grip.row/.col`, `.p-tablectl-add`) |
| Markdown source mode | `mode: source` on the editor; same document | `onMode(mode)` | - | rich, source | Mod+Shift+M toggles | new `.p-mdsource` (`.md-h`, `.md-mark`, `.md-link`, `.md-code` on `--syn-*`) |
| `CanvasGround` | `zoom` (0.1 to 4), `offset {x,y}`, `grid?: dots none`, `selection?: rect`, `minimap?` | `onZoom(z)`, `onPan(offset)`, `onSelectRect(rect)` | `children` (blocks), `connectors` | idle, panning, box-selecting, connecting; block: selected (handles) | Space+drag pans; Mod+wheel or Mod+=/- zoom; Mod+0 fits, Mod+1 100%; arrows nudge selection 1px (Shift 10px); Esc clears selection | new `.p-canvas` (`.p-canvas-sel`, `.p-canvas-handles`, `.p-canvas-conn`, `.p-canvas-zoom`); reuses `.p-minimap` |
| `ImageViewer` | `images: {src,alt,name}[]`, `index`, `fit?: contain cover actual`, `compare?: {before, after}` | `onIndex(i)`, `onZoom(z)`, `onClose` | `side` (info panel) | fit, zoomed, panning, compare (slider), loading | Left/Right previous and next; +/- zoom; 0 fit; 1 actual size; drag or arrows pan when zoomed; Esc closes | reuses `.p-lightbox`, `.p-lb-*`, `.p-filmstrip`; new `.p-imgzoom` (zoom control) and `.p-compare` (before/after slider) |
| `MediaPlayer` | `src`, `kind: audio video`, `chapters?: {at,label}[]`, `markers?`, `captions?` | `onTime(t)`, `onPlay`, `onPause` | `overlay` | paused, playing, buffering, muted, captions on | Space or K play/pause; J/L back and forward 10s; Left/Right 5s; M mute; C captions; F fullscreen (video) | reuses `.p-player`, `.p-player-bar`, `.p-scrub`, `.p-player-chapters`, `.p-wave` |

### Patterns

| Component | Props | Events | Slots | States | Keyboard | Web |
|---|---|---|---|---|---|---|
| `CommentThread` | `comments: {id,author,at,body,quote?,agent?}[]`, `resolved?`, `anchor?` (quote or line) | `onReply(body)`, `onResolve(resolved)`, `onEdit(id, body)`, `onDelete(id)` | `composer` | open, resolved (dimmed), replying, editing | Mod+Enter sends; Esc cancels the reply; R replies when the thread has focus | reuses `.p-thread`, `.p-thread-head`, `.p-comment` (`.is-resolved`, `.is-agent`) and `.p-mthread` |
| `HoverPreview` | `ref: ObjectRef`, `delay?` (400ms in, 200ms out) | `onOpen(ref)` | `body` | closed, opening, open, missing (`ObjectState`) | focus on the link opens it after the delay; Esc closes; never takes focus | reuses `.p-preview` (`-head`, `-title`, `-body`, `-meta`) |
| `Backlinks` | `groups: {type: ObjectType, items: {ref, title, snippet?}[]}[]`, `collapsed?` | `onOpen(ref)` | - | empty, collapsed, expanded | as `List` | new `.p-backlinks` (`.p-backlink`, `.p-backlink-snip`); reuses `.p-group-head` |
| `BulkBar` | `count`, `actions: {id,label,icon,danger?}[]`, `placement: inline float` | `onAction(id)`, `onClear` | - | hidden (0 selected), shown | Esc clears the selection; actions are one toolbar Tab stop | reuses `.p-bulkbar` (`.inline`, `.float`) |
| `DropTarget` | `accept: string[]` (MIME or object types), `label` | `onDrop(items)` | `children`, `hint` | idle, armed (a drag is on the page), over, rejected | keyboard drops go through BlockHandle / Kanban moves or a "Move to" menu | reuses `.p-drop` (`.is-armed`, `.is-over`), `.p-drop-hint`, `.p-dropzone`; new `.p-drop.is-reject` |
| `UndoToast` | `message`, `action?` ("Undo"), `duration?` (6000ms) | `onUndo`, `onExpire` | - | shown, timer running, paused on hover or focus, leaving | Mod+Z undoes while it shows; Tab reaches Undo; Esc dismisses | reuses `.p-toast` with `.p-toast-action` and `.p-toast-timer` |
