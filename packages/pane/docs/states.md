# States

Every interactive component has real states (`:hover`, `:active`, `:focus-visible`, `[disabled]`) and the same
states as classes, so a static page can show them. No state changes size or layout.

## Interaction states

| State | Look | Real | Class | Forced by |
|---|---|---|---|---|
| Hover | `--hover` neutral grey (buttons: raised mixed 7% with text) | `:hover` | `.is-hover` | `data-force="hover"` |
| Press | `--press`, or sunken with an inner shadow; buttons move 0.5px down | `:active` | `.is-press` | `data-force="press"` |
| Focus | `--focus` ring (controls) or `--focus-in` (inputs) | `:focus-visible`, `:focus-within` | `.is-focus` | `data-force="focus"` |
| Selected (focused list) | `--select` fill, white text | `.is-selected` in `:focus-within` | `.is-selected` + list `.is-focus` | - |
| Selected (unfocused) | `--select-soft` fill | - | `.is-selected` | - |
| Checked row | `--select-soft` | - | `.is-checked` | - |
| Current nav | raised fill, accent text, 3px accent bar (rail) | `aria-current="page"` | `.is-current` | - |
| Pressed toggle | neutral pressed-in, not blue | `aria-pressed="true"` | - | - |
| Disabled | 45% opacity, no pointer events; menu items `--text-3` | `[disabled]`, `aria-disabled="true"` | `.is-disabled` | - |
| Loading | spinner in place of the label, width kept | - | `.is-loading` (buttons, switch) | - |
| Error | danger ring and `.p-field-error` with `circle-alert` | - | `.is-error` (inputs) | - |
| Editing | inline edit box drawn with a shadow | `data-inline-edit` | `.is-editing` | `data-editing` |
| Open | menu or popover shown | `aria-expanded="true"` | `.is-open` | `data-open` |
| Tooltip | `.p-tooltip` after 450ms | `data-tip` | - | `data-force="tip"` |

Forced states combine: `data-force="hover focus"`.

## Drag and drop

| State | Where | Class | Forced by |
|---|---|---|---|
| Being dragged | source chip or row, 40% opacity | `.is-dragging` | - |
| Drag ghost | the chip under the pointer, `--shadow-2` | `.is-ghost` / `.p-drag-ghost` | - |
| Armed | every drop target while a drag is on, accent ring at 45% | `.is-armed` | - |
| Over | the target under the pointer, accent-soft fill, 2px accent ring, `.p-drop-hint` | `.is-over` | `data-force="over"` |
| Broken link | chip whose target was deleted, struck through | `.is-broken` | - |

A drop always ends with a toast that has Undo.

## Other state classes in `web/css`

| Class | Meaning |
|---|---|
| `.is-active` | Keyboard-active menu item |
| `.is-meta` | Hidden `.yard/` row, shown only with Hidden files |
| `.is-off` | Offline machine (sync row) |
| `.is-running` `.is-done` `.is-failed` | Run card status |
| `.is-agent` `.is-resolved` | Comment from an agent, resolved comment |
| `.is-unread` | Sidebar nav item with unread content (600 weight) |
| `.is-readonly` | Read-only input (panel fill, line ring) |
| `.is-uploading` | Attachment in progress |
| `.is-leaving` | Toast on its way out |
| `.is-editing` `.is-saving` `.is-error` `.is-empty` | Inline edit |
| `.is-context` | Row a context menu was opened on |
| `.is-today` `.is-range` `.is-start` `.is-end` `.is-out` | Calendar days |
| `.is-dragging` (`.p-resize`) `.is-focus-pane` | Resize handle in use, focused split pane |
| `.is-max` `.is-collapsed` | Bottom panel and right panel size |
| `data-state` (`missing`, `no-access`, `archived`, `loading`) | Object chip state |

## Accessibility notes (0.2 primitives and layout)

| Component | Role and names | Notes |
|---|---|---|
| Popover | `role="dialog"` with `aria-labelledby` the head, or `aria-label`; the anchor has `aria-expanded` and `aria-controls` | Not modal by default: Tab past the end closes it and moves on. Modal popovers trap focus. Always return focus to the anchor on close. |
| Kbd | `<kbd>` per key inside one `<kbd>`; screen readers get the full name via `aria-label` ("Command K") | Never the only way to learn a shortcut; menus and tooltips show it too. |
| Banner | `role="status"` (info, success, neutral) or `role="alert"` (warning, danger raised by a failure) | Tone icon plus wording, never colour alone. Dismiss button labelled "Dismiss". |
| Radio, RadioGroup, RadioCard | native `input type="radio"` in a `role="radiogroup"` with a label (`fieldset`/`legend` or `aria-labelledby`) | One Tab stop for the group. RadioCard: the whole card is the label; the description is `aria-describedby`. |
| Slider | native `input type="range"`, labelled; `aria-valuetext` from `format` ("40 percent") | Live value in `output`; ticks are decorative (`aria-hidden`). |
| DatePicker | input with `aria-haspopup="dialog"`; calendar is `role="grid"` with `aria-label` "Month Year"; days are buttons with full date labels; today has `aria-current="date"`; selected days `aria-selected` | Typed input always works; the grid is an aid. Disabled days use `aria-disabled`, not removal. |
| InlineEdit | at rest a `button`-like span with `role="button"` and `aria-label` "Edit <field>"; editing swaps in a labelled `input` | Errors go to `aria-describedby` with `aria-invalid="true"`. Esc must restore the old value. |
| Sheet (phone and side) | `role="dialog"`, `aria-modal="true"`, labelled by the title | Focus trap; return focus; the grab handle is a button labelled "Close" for screen readers. |
| ContextMenu | `role="menu"` like `Menu`; opened from Shift+F10 and the Menu key, not only right click | Every action in a context menu also exists elsewhere (toolbar, palette). |
| MenuBar | `role="menubar"`, buttons `role="menuitem"` with `aria-haspopup="menu"` and `aria-expanded` | Roving tabindex: one Tab stop for the bar. |
| Palette, FileFinder | `role="dialog"` holding a `combobox` input (`aria-expanded`, `aria-controls`, `aria-activedescendant`) and a `listbox` | Result count announced in a polite live region. Matches are bold and in the label, not colour only. |
| SplitView, Resize | handle is `role="separator"` with `aria-orientation`, `aria-valuenow/min/max` and `aria-controls` the pane it sizes, `tabindex="0"` | Keyboard steps as listed in the API; panes are `region`s with names. |
| DocTabs | `role="tablist"`, `role="tab"`, `aria-selected`; close buttons labelled "Close <title>"; dirty tabs say "unsaved" in the label | Pinned and dirty are shown by icon and label, not colour only. |
| BottomPanel, RightPanel | `role="complementary"` (right) or `region` (bottom) with a name; tabs as DocTabs | Toggle shortcuts listed in menus; focus moves in on open and back on close. |
| Inspector, KeyValue | `details/summary` sections; `dl` with `dt`/`dd` | Keys are text, not placeholders; editable values follow InlineEdit. |

## Rules

- Hover is never blue. Selection is solid only in the focused list.
- Disable, do not hide: commands that do not apply stay in place, dimmed, with a tooltip saying why.
- Never hand-colour a selected row; give the list `tabindex="0"` and let it take focus, or force `.is-focus`.
- A forced `.is-focus` scope keeps its look until another `[data-selectable]` gets real focus.
