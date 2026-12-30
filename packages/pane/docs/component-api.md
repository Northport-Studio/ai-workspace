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

## Menus

| Component | Props |
|---|---|
| `Menu` | `trigger` (element or snippet), `items: MenuItem[]`, `onSelect(id)`, `align?: start end` |
| `MenuItem` (data) | `{ id, label, icon?, shortcut?, danger?, checked?, disabled?, meta?, separator? }` |

Menus look like menus: solid accent selection on the active row, shortcuts right aligned in mono.

## Inputs

| Component | Props |
|---|---|
| `TextField` | `label?`, `value`, `onChange(value)`, `placeholder?`, `hint?`, `error?`, `icon?`, `disabled?`, `multiline?` |
| `Select` | `label?`, `options: {value,label,icon?}[]`, `value`, `onChange` |
| `Checkbox` | `checked`, `onChange(checked)`, `label?`, `indeterminate?`, `disabled?` |
| `Switch` | `checked`, `onChange(checked)`, `label?`, `disabled?` |
| `SearchField` | `value`, `onChange`, `tokens?: {key,value}[]`, `placeholder?` |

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
| `ConfirmDelete` | `open`, `name`, `onConfirm`, `onCancel`. Names the thing; danger button says "Delete <name>". |
| `EmptyState` | `icon`, `title`, `body?`, `action?` |
| `Spinner` / `Skeleton` / `Progress` | `size` / `width,height` / `value 0-100` |
| `Tooltip` | `label`, `children` |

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
| `DocTabs` | `tabs: {id,title,icon?,dirty?,pinned?,agent?}[]`, `active`, `closable?` | `onSelect(id)`, `onClose(id)`, `onReorder(ids)`, `onPin(id)` | `trailing` | tab: idle, hover, active, dirty, pinned, dragging | Ctrl+Tab / Ctrl+Shift+Tab next and previous; Mod+W closes; Mod+Shift+P pins; arrows move within the tab list, Delete closes the focused tab | `.p-doctabs > .p-doctab` |
| `BottomPanel` | `open`, `tabs: {id,label,count?}[]` (terminal, output, problems), `active`, `height`, `maximized?` | `onSelect(id)`, `onToggle`, `onResize(px)`, `onMaximize` | one per tab, `actions` | open, collapsed, maximized | Ctrl+backtick toggles; focus moves into the panel when it opens and back to the editor when it closes | `.p-bpanel` (+ `.is-max`, `.is-collapsed`) |
| `RightPanel` | `open`, `tabs: {id,label,icon?}[]` (Chat, Info, History), `active`, `width` | `onSelect(id)`, `onToggle`, `onResize(px)` | one per tab, `actions` | open, collapsed | Mod+. opens Chat; Mod+Alt+B toggles; Esc in the panel returns focus to the main area | `.p-rpanel` |
| `Inspector` | `sections: {id,title,open?}[]` | `onToggle(id, open)` | one per section | section open, closed | sections are `details/summary`: Enter or Space toggles | `.p-inspector > details.p-inspector-sec` |
| `KeyValue` | `rows: {key,value,mono?,editable?}[]`, `layout?: grid stack`, `keyWidth?: 96 140` | `onEdit(key, value)` (editable rows use `InlineEdit`) | `value` (custom renderer) | row: idle, editing | as `InlineEdit` for editable rows | `.p-kv` (+ `.wide`, `.stack`) |
