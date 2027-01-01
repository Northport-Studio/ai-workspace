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

## Accessibility notes (0.2 data, code and rich)

| Component | Role and names | Notes |
|---|---|---|
| DataGrid | `role="grid"` with `aria-rowcount`/`aria-colcount` (virtual rows keep `aria-rowindex`); headers `role="columnheader"` with `aria-sort`; one roving active cell (`tabindex="0"`) | Selection and the active cell are shown by fill and ring, never colour alone. Resize handles are `role="separator"` labelled "Resize <column>". Edits announce errors via `aria-describedby`. |
| Kanban | each column a `role="group"` labelled "<title>, <n> cards"; cards are `button`-like `article`s | Keyboard move (Space lift, arrows, Space drop) is announced in a polite live region ("Moved to Review, position 2"). WIP over limit says "over limit" in text. |
| Chart | the `svg` has `role="img"` and a summary `aria-label`; the hover column is mirrored in a visually hidden table or `aria-live` tip | Series are told apart by colour plus legend order and line style or labels; `--chart-*` pairs are colour-blind distinct (dE >= 20, `scripts/build-themes.test.ts`). |
| Timeline | lanes are `role="list"` with items labelled with time and label | Zoom buttons labelled; the `now` line is labelled "Now". |
| DiffView | file is a `region` named by the path; lines are a `table` with "Line N added/removed" in hidden text | Added and removed lines carry `+` / `-` markers, not only green/red. Comment gutter button labelled "Comment on line N". |
| ConflictEditor | three `region`s ("Ours", "Theirs", "Result"); accept buttons labelled "Accept ours for conflict 2" | Remaining conflicts counted in a live region; Done is disabled with a reason until all are resolved. |
| BranchPicker, CommitRow, ChangeList, GraphLane | picker as Palette (combobox + listbox); commit rows and changes as `List`/`Tree`; GraphLane `aria-hidden` | Status letters (A M D R U) are text with a full-word `title`/label ("Modified"). |
| Terminal and code themes | - | ANSI and syntax tokens meet 3:1 against `--term-bg`/`--bg` for UI text; comments use `--syn-com`. |
| EditorToolbar, BubbleMenu | `role="toolbar"` with `aria-label`; toggles use `aria-pressed` | Roving tabindex; shortcuts in each button's label/tooltip. The bubble never steals focus from the selection until Alt+F10. |
| SlashMenu | `role="listbox"` driven by `aria-activedescendant` from the editor | The editor keeps focus; Esc leaves the typed text. |
| BlockHandle, TableControls | buttons labelled "Drag block", "Add block below", "Row options" | Every drag has a keyboard command (Mod+Alt+Up/Down, the row menu). |
| Markdown source mode | the editor keeps the same label; mode switch is a labelled toggle | Mode announced on change. |
| CanvasGround | `role="application"` with `aria-label` "Canvas"; blocks are focusable `group`s | Zoom level announced; selection count in a live region; every gesture has a keyboard path. |
| ImageViewer | `role="dialog"`, `aria-modal`, labelled by the image name; compare slider is a labelled `input type="range"` | Alt text required; focus trapped and returned. |
| MediaPlayer | native `audio`/`video` semantics; buttons labelled; scrubber a `slider` with `aria-valuetext` "1:05 of 3:20" | Captions toggle visible when tracks exist; no autoplay with sound. |
| CommentThread | `article` per comment with author and time in the label; thread is a `region` | Resolved is said in text ("Resolved"), not only by dimming. |
| HoverPreview | `role="tooltip"`-like card referenced by `aria-describedby`; never focusable content only | All content is reachable on the opened object's page too. |
| Backlinks | `region` "Backlinks" with a heading and `list` per type | Count in the heading. |
| BulkBar | `role="toolbar"` labelled "<n> selected" | Count announced politely on change. |
| DropTarget | the zone has a label and `aria-dropeffect` is not used; state shown with text in `.p-drop-hint` | Rejected drops say why. |
| UndoToast | `role="status"` (polite) | Timer pauses on hover and focus; the toast stays at least 6s; Undo also available from Mod+Z and the Edit menu. |
