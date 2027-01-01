# Markup reference (web)

Every class in `web/pane.css`, with the markup it expects. React and Svelte components render exactly this
markup (see `component-api.md`). Working pages: `examples/html/`.

| File | What |
|---|---|
| `web/pane.css` | Tokens and every component, light and dark, with all states. It imports `web/fonts.css` (Geist, Geist Mono from `assets/fonts/`), so do not link the fonts yourself. |
| `web/pane.js` | All behaviour, driven by data attributes. No dependencies, no network. |
| `assets/icons/icons.svg` | The icon sprite (340 symbols, ids `i-<name>`). Append only: add a `<symbol>`, never rename or remove one. |
| `assets/logo/yard-mark.svg` | The Yard mark in use. |

In the markup below `{i:name}` stands for `<svg class="p-i" aria-hidden="true"><use href=".../icons.svg#i-name"/></svg>`
(see `icons.md`).

## 1. Page setup

```html
<!doctype html>
<html lang="en">            <!-- add data-theme="dark" for a dark page -->
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Items - Yard</title>
<link rel="stylesheet" href="../../web/pane.css">
</head>
<body>
  ...
  <script src="../../web/pane.js"></script>   <!-- last thing in body -->
</body>
</html>
```

- Links are relative. A page in `examples/html/` uses `../../web/pane.css`, `../../web/pane.js`,
  `../../assets/icons/icons.svg#i-<name>` and `../../assets/logo/yard-mark.svg`.
- The body has no margin. For an app screen, `.p-shell` fills the viewport.
- pane.js finds the sprite from its own URL (`web/pane.js` -> `assets/icons/icons.svg`), so icons it injects
  (toasts, drop hints) resolve.

## 2. Icons

```html
<svg class="p-i" aria-hidden="true"><use href="../../assets/icons/icons.svg#i-circle-dot"/></svg>
```

- Sizes: default 16; `.p-i.xs` 12, `.sm` 14, `.lg` 20, `.xl` 32.
- Colour is `currentColor`. Object colour: `.o-issue .o-doc .o-file .o-message .o-prototype .o-person .o-run .o-test`,
  for example `class="p-i o-issue"`.
- `.p-i.spin` rotates the icon. Use it only on `loader-circle`.
- List the names: `grep -o 'id="i-[^"]*"' assets/icons/icons.svg`. There is no `more-horizontal`; use `ellipsis`.
- The icon for each meaning is fixed: see the table in `icons.md`.

## 3. Tokens

Custom properties, all defined in `web/css/tokens.css`. Values are in `color.md`, `typography.md`, `layout.md`,
`shape.md`, `motion.md`.

| Group | Tokens |
|---|---|
| Text sizes | `--text-xs` 11, `--text-sm` 12, `--text-md` 13 (body), `--text-lg` 15, `--text-xl` 18, `--text-2xl` 24, `--text-3xl` 32 |
| Weights | `--w-regular` 400, `--w-medium` 500, `--w-strong` 600. Never more than 600. |
| Space | `--s-1` 2, `--s0` 4, `--s1` 6, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 32 |
| Rows | `--row` 28, `--row-sm` 24, `--row-lg` 32, `--row-list` 28 (48 inside `.p-phone`) |
| Radius | `--r-0` 0, `--r-1` 2, `--r-2` 3 (controls), `--r-3` 5 (cards, menus, dialogs) |
| Surfaces | `--bg`, `--panel`, `--raised`, `--sunken`, `--line`, `--line-strong` |
| Text | `--text`, `--text-2`, `--text-3`, `--text-inv` |
| Accent | `--accent`, `--select`, `--select-text`, `--select-soft` |
| Semantic | `--success`, `--warning`, `--danger`, `--info`, each with `-soft` and `-text` |
| Interaction | `--hover` (neutral grey, never blue), `--press` |
| Effects | `--shadow-1`, `--shadow-2`, `--shadow-3`, `--pop-ring`, `--focus`, `--focus-in`, `--bevel` |
| Objects | `--o-issue`, `--o-doc`, `--o-file`, `--o-message`, `--o-prototype`, `--o-person`, `--o-run`, `--o-test` |

Dark theme: `data-theme="dark"` on `<html>` for a dark page, or on any element (or class `.p-dark`) for a dark island.
A `[data-theme-toggle]` button flips `<html>` between the two.

## 4. Text and utilities

- Headings: `.p-h1` (24), `.p-h2` (18), `.p-h3` (15), `.p-h4` (13/600). `.p-label` (12px field label), `.p-link`.
- Labels are sentence case. There is no `text-transform` anywhere.
- `.p-c2` `.p-c3` (secondary, tertiary text), `.p-t-danger` `-warning` `-success` `-info` `-accent`, `.p-mono`, `.p-num`
  (tabular figures), `.p-sm`, `.p-xs`, `.p-medium` (500), `.p-strong` (600), `.p-ell` (truncate).
- Layout: `.p-hstack` (flex row, gap 8), `.p-vstack`, `.p-grow`, `.p-ml-auto`, `.p-sep`, `.p-vsep`.
- Keys: `<span class="p-kbd">Cmd+K</span>`. Shortcuts inside menu items: `<span class="p-shortcut">Shift+Cmd+C</span>`.
- Status dot: `<span class="p-status ok|warning|danger|accent|idle"></span>`.

## 5. States

See `states.md` for the full table of `is-*` classes and `data-force`.

Open things at load (for a static page): add `data-open` to a `.p-menu`, `.p-scrim`, `.p-sheet` or `.p-preview`.

- A menu hangs from the element whose `data-menu="<id>"` matches. With several triggers, put `data-anchor` on the
  one it should hang from.
- A context menu (`data-contextmenu` target) needs a position: `data-at="x,y"` on the menu (viewport px).
- A forced preview anchors to its `[data-preview=id].is-hover` trigger, else to the first trigger.
- `data-editing` on a `.p-inline` shows it in editing mode.
- A forced `.is-focus` on a list or table gives it the focused look until another selectable scope takes real focus.

Selection rule: solid `--select` only in the focused list (`:focus-within` or `.is-focus`); every other list shows
`.is-selected` as `--select-soft`. Hover is neutral grey. Never hand-colour a selected row; give the list
`tabindex="0"` and let it take focus or force `.is-focus`.

## 6. Actions

```html
<button class="p-btn">Cancel</button>
<button class="p-btn primary">{i:plus}New item</button>
<!-- variants: primary ghost danger danger-ghost   sizes: sm (24) default (28) lg (32) xl (40)
     shapes: icon (square) caret block (full width)   state: .is-loading (spinner, keeps width) -->
<button class="p-btn icon" aria-label="Refresh">{i:refresh-cw}</button>

<div class="p-split"><button class="p-btn primary">Run tests</button><button class="p-btn primary caret" data-menu="m-run" aria-label="More run options">{i:chevron-down}</button></div>

<div class="p-btngroup" data-exclusive>      <!-- joined buttons; data-exclusive makes it radio-like -->
  <button class="p-btn" aria-pressed="true">Day</button><button class="p-btn" aria-pressed="false">Week</button>
</div>

<div class="p-seg [sm] [icons]">              <!-- segmented control; pane.js keeps aria-pressed in sync -->
  <button class="p-seg-item" aria-pressed="true">List</button><button class="p-seg-item" aria-pressed="false">Board</button>
</div>

<button class="p-ib [sm|xs]" aria-label="Filter" data-tip="Filter">{i:list-filter}</button>   <!-- icon button -->
<button class="p-ib" data-toggle aria-pressed="false" aria-label="Pin">{i:pin}</button>     <!-- toggle -->

<div class="p-toolbar [sm] [plain]">
  <button class="p-tbtn">{i:bold}</button><span class="p-vsep"></span>
  <button class="p-tbtn">{i:list-filter} Filter</button><span class="p-count muted">3</span>
</div>
```

`.p-count` is a number pill (`.muted`, `.danger`). A `.p-status` dot inside a `.p-ib` sits in its corner.

## 7. Menus, palette, menubar

```html
<button class="p-btn" data-menu="m-item">Actions {i:chevron-down}</button>

<div class="p-menu [wide]" id="m-item" role="menu">          <!-- popup; append near the end of body -->
  <div class="p-menu-search">{i:search}<input placeholder="Filter actions"></div>  <!-- optional -->
  <div class="p-mhead">Item</div>
  <div class="p-mi" role="menuitem" tabindex="-1">{i:copy} Duplicate<span class="p-shortcut">Cmd+D</span></div>
  <div class="p-mi" role="menuitem" tabindex="-1" aria-disabled="true">{i:git-merge} Merge into...<span class="p-mi-meta">no target</span></div>
  <div class="p-mi" role="menuitem" tabindex="-1" data-submenu="m-labels">{i:tag} Labels<span class="p-mi-meta">3</span>{i:chevron-right}.p-sub-caret</div>
  <div class="p-mi" role="menuitemcheckbox" aria-checked="true" data-keep-open><span class="p-mcheck"></span>Show done</div>
  <div class="p-mi" role="menuitemradio" aria-checked="false" data-group="sort"><span class="p-mcheck"></span>Priority</div>
  <div class="p-msep"></div>
  <div class="p-mi danger" role="menuitem" tabindex="-1" data-toast="Deleted YARD-142" data-toast-kind="delete">{i:trash-2} Delete item</div>
</div>
```

- `.p-menu.static` renders a menu inline (specimens, a menu inside a panel). `.p-mi.is-hover` shows hover.
- `data-align="end"` on the trigger right-aligns the menu. Right click: `data-contextmenu="m-id"` on the target area.
- Keyboard: arrows, Home/End, Enter/Space, Right/Left for submenus and menubar, Escape, type-ahead.
- Menubar: `<nav class="p-menubar" role="menubar"><button class="p-mbtn" data-menu="m-file">File</button>...</nav>`.
  Hovering across the menubar switches menus.
- Combobox: `<label class="p-input"><input data-combo="m-assignee" placeholder="Assignee"></label>` with a `.p-menu`
  of `.p-mi` options. Typing filters the menu, arrows move through it.
- Command palette (Cmd+K opens it):

```html
<div class="p-scrim" id="dlg-palette" data-palette-dialog>
  <div class="p-palette">
    <div class="p-palette-input">{i:search}<input placeholder="Search or run a command"><span class="p-kbd">esc</span></div>
    <div class="p-palette-list" role="listbox">
      <div class="p-mhead">Commands</div>
      <div class="p-mi" role="option">{i:play} Run tests<span class="p-shortcut">Cmd+R</span></div>
      <div class="p-mi" role="option">{i:circle-dot} YARD-142 Image crops lose focal point<span class="p-mi-type">Item</span></div>
    </div>
    <div class="p-palette-foot"><span><span class="p-kbd">Up/Down</span> move</span><span><span class="p-kbd">Enter</span> open</span></div>
  </div>
</div>
```

## 8. Inputs

```html
<div class="p-field [row]">
  <label class="p-field-label" for="f1">Title <span class="p-opt">optional</span></label>
  <label class="p-input [is-error] [sm]"><input id="f1" value="Image crops lose focal point"></label>
  <div class="p-field-hint">Shown in the item list.</div>
  <div class="p-field-error">{i:circle-alert} Title is required</div>
</div>

<label class="p-input">{i:search}<input placeholder="Search"><span class="p-affix">.northport.dev</span></label>
<label class="p-input"><textarea rows="3"></textarea></label>

<button class="p-select [ghost]" data-menu="m-prio"><span class="p-select-value">{i:signal} High</span>{i:chevrons-up-down}</button>

<label class="p-check"><input type="checkbox" checked><span class="p-box"></span>Notify watchers</label>   <!-- indeterminate via input.indeterminate -->
<label class="p-radio"><input type="radio" name="vis" checked><span class="p-dot"></span>Org</label>
<label class="p-switch [is-loading]"><input type="checkbox" role="switch" checked><span class="p-track"></span>Auto-run tests</label>
<!-- two-line choices: wrap in .p-choice and add <span class="p-sub">helper line</span> -->

<input type="range" class="p-range" min="0" max="100" value="40">

<div class="p-search [sm]">{i:search}
  <span class="p-token"><span class="p-tk-op">status</span><b>Open</b><button aria-label="Remove">{i:x}</button></span>
  <input placeholder="Filter items"><span class="p-kbd">/</span>
</div>
<button class="p-filter">{i:signal} Priority: High</button><button class="p-filter add">{i:plus} Filter</button>

<span class="p-inline" data-inline-edit tabindex="0">Image crops lose focal point</span><span class="p-inline-hint">Enter to save</span>
```

Forms: `.p-form` (stack), `.p-form-grid` (label column plus field), `.p-fieldset`, `.p-form-actions` (right-aligned
button row). Disabled: put `disabled` on the input; the wrapper picks it up through `:has`.

## 9. Collections

```html
<div class="p-list [lined]" data-selectable tabindex="0" data-bulk="bulk-1" data-count-target="sel-count">
  <div class="p-list-head">Name<span class="p-ml-auto">Updated</span></div>
  <div class="p-group-head">{i:chevron-down} In progress<span class="p-count muted">3</span></div>
  <div class="p-row [tall]" data-obj-label="YARD-142" draggable="true">
    <span class="p-grip">{i:grip-vertical}</span>
    <label class="p-check"><input type="checkbox"><span class="p-box"></span></label>
    {i:circle-dot}.o-issue
    <div class="p-row-main"><span class="p-row-title">Image crops lose focal point</span><span class="p-row-sub">YARD-142 - Yard</span></div>
    <span class="p-badge warning">High</span>
    <span class="p-row-meta">2h</span>
    <span class="p-row-actions"><button class="p-ib sm" aria-label="More">{i:ellipsis}</button></span>
  </div>
</div>

<div class="p-bulkbar float" id="bulk-1" hidden><span class="p-bulk-count" data-bulk-count>0 selected</span>...buttons...</div>
```

- Row states: `.is-selected`, `.is-hover`, `.is-checked`, `.is-disabled`, `.is-dragging`.
- Selection: click, Cmd+click, Shift+click, arrows, Shift+arrows, Cmd+A, Space, Escape. `data-select-all` toggles every row.

```html
<table class="p-table" data-selectable tabindex="0" data-count-target="t-count">
  <thead><tr><th class="chk"><label class="p-check"><input type="checkbox"><span class="p-box"></span></label></th>
    <th data-sort>Item {i:arrow-up}.p-sort</th><th class="r" data-sort>Est.</th></tr></thead>
  <tbody><tr><td class="chk">...check...</td><td>Image crops lose focal point</td><td class="r p-num" data-v="3">3 pts</td></tr></tbody>
</table>
```

Clicking a `th[data-sort]` sorts the table, using `td[data-v]` when present.

Thumbnail grids (files grid, photos) select like lists:

```html
<div class="p-jgrid" data-selectable-grid tabindex="0" data-bulk="ph-bulk" data-count-target="ph-count" data-grid-open="lb">
  <div class="p-jgrid-head">Today<label class="p-check"><input type="checkbox">Select all</label></div>   <!-- selects its group -->
  <div class="p-jrow" style="--jh:176px"><div class="p-photo" style="--ar:1.6">...<label class="p-check"><input type="checkbox"><span class="p-box"></span></label></div>...</div>
</div>
```

- Items are `.p-tile`, `.p-photo` or any `[data-grid-item]`. Click, Cmd+click, Shift+click, the item checkbox, Cmd+A,
  Escape, Left/Right.
- A `.p-photo` with its own controls (`.p-check`, `.p-photo-acts`) is `role="group"`; the photo itself is a
  `button.p-photo-open` laid over the tile under them, so no control sits inside another.
- `data-grid-open` is a dialog id (opened with `Pane.openDialog`) or a URL; double-click or Enter opens it.
- `.p-filmstrip > button` clicks mark the button current and show its picture in the `.p-lb-img` of the same `.p-lb`.

```html
<div class="p-tree" data-selectable tabindex="0">
  <div class="p-row" aria-expanded="true" style="--lvl:0"><span class="p-tw">{i:chevron-right}</span>{i:folder}<span class="p-row-title">src</span></div>
  <div class="p-tree-group">
    <div class="p-row" style="--lvl:1"><span class="p-tw"></span>{i:file-code}<span class="p-row-title">schema.ts</span></div>
  </div>
</div>
```

Badges: `.p-badge` plus `accent`, `success`, `warning`, `danger`, `outline` or `solid`.

## 10. Navigation

```html
<div class="p-tabs"><button class="p-tab" aria-selected="true" aria-controls="pnl-a">Active <span class="p-count">9</span></button><button class="p-tab" aria-controls="pnl-b">Backlog</button></div>
<div class="p-doctabs"><button class="p-doctab" aria-selected="true">{i:file-text} Recorder spec - v2<span class="p-ib xs">{i:x}</span></button></div>
<nav class="p-crumbs"><a href="#">Northport Studio</a>{i:chevron-right}<a href="#">Yard</a>{i:chevron-right}<a href="#">Items</a>{i:chevron-right}<span aria-current="page">YARD-142</span></nav>
<nav class="p-nav">
  <a class="p-nav-item" href="#" aria-current="page">{i:inbox}<span class="p-nav-label">Inbox</span><span class="p-nav-count strong">4</span></a>
  <div class="p-side-label">Views</div>
  <a class="p-nav-item sub" href="#">{i:circle-dot}<span class="p-nav-label">Items</span><span class="p-nav-count">31</span></a>
</nav>
```

A tab with `aria-controls` shows that panel and hides the panels of its sibling tabs. Clicking a nav item, rail
button or tab bar item moves `aria-current`; add `data-no-current` to opt out.

## 11. Feedback

```html
<div class="p-alert danger [edge|bar]">{i:octagon-alert}
  <div class="p-alert-body"><div class="p-alert-title">1 of 42 tests failed</div><div class="p-alert-text">crop.test.ts expected 0.42</div></div>
  <div class="p-alert-actions"><button class="p-btn sm">Open run</button></div>
</div>                                                 <!-- kinds: info success warning danger -->

<button class="p-btn" data-toast="Link copied" data-toast-kind="success" data-toast-action="Open" data-toast-undo="Unlinked">Copy</button>

<div class="p-toasts static">                          <!-- inline specimen; live toasts are created by pane.js -->
  <div class="p-toast danger">{i:trash-2}<div class="p-toast-text">Deleted <b>3 files</b></div>
    <button class="p-toast-action" data-undo="Restored 3 files">Undo</button><button class="p-toast-close" aria-label="Dismiss">{i:x}</button></div>
</div>

<button class="p-btn danger" data-dialog="dlg-del">Delete...</button>
<div class="p-scrim [contained]" id="dlg-del" [data-open] [data-static]>
  <div class="p-dialog [wide]" role="alertdialog" aria-labelledby="dlg-del-t">
    <div class="p-dialog-head"><span class="p-dialog-icon danger">{i:trash-2}</span><h2 class="p-dialog-title" id="dlg-del-t">Delete 3 files?</h2></div>
    <div class="p-dialog-body indent"><p>They are removed from Yard for everyone.</p><ul class="p-objlist"><li>{i:file-image} hero-landing@2x.png</li></ul></div>
    <div class="p-dialog-foot"><button class="p-btn" data-close autofocus>Cancel</button><button class="p-btn danger" data-close data-toast="Deleted 3 files" data-toast-kind="delete">Delete 3 files</button></div>
  </div>
</div>
```

- `.p-scrim.contained` keeps the dialog inside the nearest positioned parent. `data-static` stops a scrim click
  from closing it.
- Toast kinds: `info`, `success`, `warning`, `danger`, `delete` (trash icon, danger colour), `neutral`. A live toast
  shows a timer bar and pauses on hover (6 s, then 2.5 s after the pointer leaves).
- The live stack is fixed bottom left (16px, 36px), clear of the status bar. On a page with `.p-phone` it sits above
  the tab bar. `.p-toasts.center` centres it.
- Empty state: `.p-empty > .p-empty-icon + .p-empty-title + .p-empty-text + .p-empty-actions`.
- Loading: `.p-spinner` (`sm`, `lg`); `.p-skel` with `circle`, `title` or `text`;
  `<div class="p-progress" style="--v:62%"><span></span></div>`; `.p-meter`.
- Tooltip: `data-tip="Filter"`, `data-tip-kbd="F"` for a key, `data-tip-side="right|above"`. pane.js creates the
  `.p-tooltip` after 450 ms.
- Avatars: `<span class="p-avatar [sm|lg|xl] p-hue1...8">AL</span>`, grouped in `.p-avatars`.
- Agents: `<span class="p-avatar agent ag-claude">Cl</span>` (`ag-codex` Cx, `ag-grok` Gk, `ag-cursor` Cu). Square,
  two-letter glyph, own colour. Never colour agent avatars inline and never draw a generic agent.
- Sample cast (use these in examples):

| Who | Markup | Role |
|---|---|---|
| Ada Lind | `.p-avatar.p-hue2` `AL` | signed-in user, org owner |
| Mo Berg | `.p-avatar.p-hue3` `MB` | developer |
| Ines Ruiz | `.p-avatar.p-hue4` `IR` | designer |
| Claude - Team Max, Claude - Personal Pro | `.p-avatar.agent.ag-claude` `Cl` | agent accounts |
| Codex - Team | `.p-avatar.agent.ag-codex` `Cx` | agent account |
| Grok - Personal | `.p-avatar.agent.ag-grok` `Gk` | agent account |
| Cursor - Team | `.p-avatar.agent.ag-cursor` `Cu` | agent account |

  Org: Northport Studio, `<span class="p-avatar sm p-hue5 p-orgmark">NS</span>` (square). Projects: Yard (`p-hue6`,
  key YARD), Shed (`p-hue5`, SHED), Ferry (`p-hue1`, FERRY).
- Other: `.p-label-tag` (coloured label, `--c`), `.p-dot-c` (colour dot).

## 12. Containers

- Card: `.p-card [interactive]` with `.p-card-head`, `.p-card-body`, `.p-card-foot`.
- `.p-panel` (panel background), `.p-section-head` (title row with actions), `.p-kv` (key/value grid of `dt`/`dd`).
- Image placeholder: `<div class="p-scene"><svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid slice">...</svg></div>`
  (or `.p-thumb`). Draw a small SVG scene (UI mock, map, landscape, chart), never a grey box with a cross.

## 13. Objects

Chips. Every linkable thing is a chip:

```html
<a class="p-chip [inline] [lg]" data-type="issue" draggable="true" data-obj-label="YARD-142" data-preview="pv-item" tabindex="0">
  {i:circle-dot}<span class="p-chip-id">YARD-142</span><span class="p-chip-title">Image crops lose focal point</span>
  <button class="p-chip-x" aria-label="Remove">{i:x}</button>      <!-- optional: removable -->
</a>
```

- Types: `issue doc file message prototype person run test` (and bundle types `proto item flow`). The type sets the
  icon colour; the chip background stays neutral.
- States: `.is-hover`, `.is-press`, `.is-focus`, `.is-selected`, `.is-broken` (deleted target, struck through),
  `.is-dragging`, `.is-ghost`.
- `.inline` sits in running text. Wrap several chips in `.p-chips`.
- Cross-project: `.p-chip.xproj` keeps the item key and adds the project dot:
  `<span class="p-chip-id"><span class="p-pdot p-hue5"></span>SHED-41</span>`.
- Bundles: `<span class="p-bundle" data-type="doc">{i:file-text}<span class="p-bundle-name">recorder-spec</span><span class="p-ext">.ydoc</span></span>`;
  `.p-bicon[data-type]` for a tinted square icon. The suffix is always `--text-3`.

Preview. Hovering a chip with `data-preview` shows the card with that id (desktop only):

```html
<div class="p-preview" id="pv-item">
  <div class="p-preview-head">{i:circle-dot}.o-issue<b>YARD-142</b><span class="p-badge warning">High</span></div>
  <div class="p-preview-title">Image crops lose focal point</div>
  <div class="p-preview-body">Crops are stored as a ratio...</div>
  <div class="p-preview-meta"><span class="p-avatar sm p-hue4">IR</span>Ines Ruiz - updated 2h ago</div>
</div>
```

Drag and drop.

- A source is `[draggable="true"]` with `data-obj-label`. A target is any element with `data-drop="<name>"`, plus
  optional `data-drop-verb="Attached"` (toast verb), `data-drop-icon="paperclip"`, `data-drop-hint="Attach 2 files"`,
  `data-drop-list` (the dropped chip is appended).
- During a drag targets get `.is-armed`; the one under the pointer gets `.is-over` and a `.p-drop-hint` (bottom by
  default, `.top` / `.mid`). A drop shows a toast with Undo.
- `.p-drop` gives a box the target styling; `.p-dropzone` is a dashed file well.
- Static drag specimen: `.p-drag-ghost` plus `.p-count.p-drag-badge`.

Comments.

- `.p-thread` holds a `.p-thread-head` and `.p-comment` items. A comment holds an avatar, `.p-comment-meta` and
  `.p-comment-body` (with `.p-comment-quote`, `<p>`, `.p-comment-actions` of `.p-react[.on]` and `.p-tbtn`).
- Variants: `.p-comment.is-agent`, `.p-comment.is-resolved`.
- Composer: `<div class="p-composer [is-focus]"><div contenteditable="true" data-placeholder="Reply, # to link"></div><div class="p-composer-bar">...</div></div>`.
  Attachments sit above the text in `.p-composer-files` as `.p-attach`.
- `.p-pin` is a numbered comment pin on a canvas.

Run card:

```html
<div class="p-run">
  <div class="p-run-head">{i:activity}.o-run<div><div class="p-run-title">Run #1184</div><div class="p-run-sub">Remote - box-eu-2 - 2 min 14 s</div></div><button class="p-ib sm">{i:ellipsis}</button></div>
  <div class="p-run-section"><ol class="p-steps">
    <li class="p-step done|failed|running|pending"><span class="p-step-ic">{i:circle-check|circle-x|loader-circle.spin|circle-dashed}</span>
      <div class="p-step-text"><div>Run tests</div><div class="p-tool">{i:terminal}<span class="p-tool-name">bash</span><span class="p-tool-arg">pnpm test</span><span class="p-tool-res [err]">exit 1</span></div></div>
      <span class="p-step-time">1 min 32 s</span></li>
  </ol></div>
  <div class="p-run-section"><div class="p-tests">
    <div class="p-tests-sum"><b>41 of 42 passed</b><span class="p-c3">1 failed</span></div>
    <div class="p-tests-bar"><span class="pass" style="flex:41"></span><span class="fail" style="flex:1"></span></div>
    <div class="p-test-row fail">{i:circle-x} crop.test.ts - keeps focal point</div>
    <pre class="p-codeblock">Expected 0.42, received 0.5</pre>
  </div></div>
  <div class="p-run-foot"><button class="p-btn sm primary">{i:play} Run tests</button><button class="p-btn sm" data-menu="m-loc">{i:server} Run on remote</button></div>
</div>
```

Run location. Labels: `Local - ada-mbp`, `Remote - box-eu-2`, `Remote - box-us-1`, `Remote - gpu-box`, `Web`. An
offline machine keeps its label and gets a hollow dot:
`<span class="p-where remote off">{i:server} Remote - gpu-box<span class="p-status idle"></span></span>`.

```html
<button class="p-runloc [lg]" data-loc="local" data-menu="m-loc"><span class="p-status"></span>{i:laptop}<span class="p-runloc-label">Local - ada-mbp</span>{i:chevron-up}</button>

<div class="p-menu" id="m-loc" role="menu">
  <div class="p-mi p-loc-mi" role="menuitemradio" aria-checked="true" tabindex="-1" data-loc="local" data-label="Local - ada-mbp" data-icon="laptop"><span class="p-mcheck"></span>{i:laptop}<span class="p-loc-text">Local - ada-mbp<small>This Mac - 3 runs today</small></span></div>
  <div class="p-mi p-loc-mi" role="menuitemradio" aria-checked="false" tabindex="-1" data-loc="remote" data-label="Remote - box-eu-2" data-icon="server">...</div>
  <div class="p-mi p-loc-mi" role="menuitemradio" aria-checked="false" tabindex="-1" data-loc="web" data-label="Web" data-icon="globe">...</div>
  <div class="p-msep"></div><div class="p-mi" role="menuitem">{i:settings} Manage machines...</div>
</div>
```

`data-loc` (`local`, `remote`, `web`) colours the dot. Choosing an item updates every `.p-runloc` on the page and the
checked item, then shows a toast.

Agents in the UI (see `patterns.md`):

```html
<button class="p-btn ghost p-ask" aria-pressed="false"><span class="p-avatar agent ag-claude sm">Cl</span>Ask Claude<kbd class="p-kbd">Cmd+J</kbd></button>
<button class="p-model" data-menu="m-model"><span class="p-avatar agent ag-claude sm">Cl</span>Claude{i:chevron-down}</button>
<div class="p-split sm p-startwork"><button class="p-btn sm">{i:play}Start with Claude<span class="p-acct">- Team Max</span></button><button class="p-btn sm caret" data-menu="m-model" aria-label="Pick a model">{i:chevron-down}</button></div>
```

## 14. App shell (desktop)

```html
<div class="p-shell [has-title] [has-agent] [no-side] [contained]">
  <header class="p-titlebar">...</header>                    <!-- only with has-title: .p-winctl, .p-appmark, title -->
  <nav class="p-rail" aria-label="Apps">...</nav>
  <aside class="p-sidebar">
    <div class="p-side-head"><button class="p-ws" data-menu="m-ws"><span class="p-avatar sm p-hue5 p-orgmark">NS</span>Northport Studio{i:chevrons-up-down}</button><button class="p-ib sm" aria-label="New item" data-tip="New item" data-tip-kbd="C">{i:square-pen}</button></div>
    <div class="p-side-scope"><button class="p-scope" data-menu="m-scope"><span class="p-pdot p-hue6"></span><span class="p-scope-name">Yard</span><span class="p-scope-key">YARD</span>{i:chevron-down}</button></div>
    <div class="p-search sm">{i:search}<input placeholder="Search Yard"><span class="p-kbd">Cmd+K</span></div>
    <nav class="p-nav">...p-nav-item...</nav>
    <div class="p-side-foot">...</div>
  </aside>
  <section class="p-main">
    <div class="p-main-head"><nav class="p-crumbs">...</nav><div class="p-main-title">Items</div><div class="p-main-actions">... Ask button last</div></div>
    <div class="p-main-body"><!-- list + detail: <div class="p-split-view">list | detail</div>, or add <aside class="p-inspector"> --></div>
  </section>
  <aside class="p-agentpanel">                                <!-- only with has-agent -->
    <div class="p-agentpanel-head"><span class="p-avatar sm agent ag-claude">Cl</span><span class="p-agent-name">Claude</span><span class="p-acct">- Team Max</span>...</div>
    <div class="p-agentpanel-body"><div class="p-msg mine"><div class="p-msg-body"><p>...</p></div></div>
      <div class="p-msg"><span class="p-avatar sm agent ag-claude">Cl</span><div class="p-msg-body"><div class="p-msg-meta"><b>Claude</b><span class="p-c3">10:44</span></div><p>...</p></div></div>
      <div class="p-run">...</div></div>
    <div class="p-agentpanel-foot"><div class="p-composer">...</div></div>
  </aside>
  <footer class="p-statusbar">
    <button class="p-status-item ok">{i:circle-check} Synced</button><button class="p-status-item">{i:git-branch} main</button>
    <button class="p-status-item err">{i:circle-x} 1 test failing</button>
    <span class="p-right"><span class="p-status-item">{i:sparkles} 2 agent runs</span><button class="p-runloc" ...>...</button></span>
  </footer>
</div>
```

- Columns: rail 48, sidebar 232, main fluid, agent panel 360; title bar 34 (with `has-title`); status bar 24.
- `.contained` sizes the shell to its parent instead of the viewport. `.p-status-item` takes `.ok`, `.warn`, `.err`.
- The Ask panel is `.p-askpanel` (360px, right edge of the app frame) with `.p-askpanel-head`, `.p-askpanel-ctx`,
  `.p-askpanel-body` and a `.p-composer`.

The rail is the same on every app page. Order, top to bottom:

```html
<nav class="p-rail" aria-label="Apps">
  <a class="p-appmark" href="#" aria-label="Yard"><img src="../../assets/logo/yard-mark.svg" alt=""></a>
  <a class="p-rail-btn" aria-label="Home" data-tip="Home" data-tip-side="right">{i:layout-dashboard}</a>
  <a class="p-rail-btn" aria-label="Inbox" aria-current="page">{i:inbox}<span class="p-count">4</span></a>
  <a class="p-rail-btn" aria-label="Chat">{i:messages-square}</a>
  <span class="p-rail-sep"></span>
  <a class="p-rail-btn" aria-label="Items">{i:circle-dot}</a>
  <a class="p-rail-btn" aria-label="Docs">{i:file-text}</a>
  <a class="p-rail-btn" aria-label="Files">{i:folder}</a>
  <a class="p-rail-btn" aria-label="Photos">{i:images}</a>
  <a class="p-rail-btn" aria-label="Prototypes">{i:frame}</a>
  <a class="p-rail-btn" aria-label="Runs">{i:activity}</a>
  <a class="p-rail-btn" aria-label="Automations">{i:workflow}</a>
  <a class="p-rail-btn" aria-label="Apps">{i:app-window}</a>
  <div class="p-rail-foot">
    <a class="p-rail-btn" aria-label="Settings">{i:settings}</a>
    <span class="p-avatar p-hue2">AL</span>
  </div>
</nav>
```

- The current app gets `aria-current="page"`. `.p-rail.dense` (32px buttons) is for contained shells shorter than
  about 620px. The rail never scrolls.
- Every app sidebar starts with the same org switcher (`.p-side-head`) and project scope (`.p-side-scope`).

## 15. Phone shell

```html
<div class="p-phone">                       <!-- 100vh; inside a fixed frame set height:100% -->
  <div class="p-statusline">9:41 ...</div>  <!-- optional device status line -->
  <div class="p-push" id="ph">              <!-- list -> detail push; .show-detail shows the detail -->
    <div class="p-view list">
      <div class="p-topbar"><button class="p-ib">{i:menu}</button><div class="p-topbar-title">Yard<small>31 items</small></div><button class="p-ib">{i:list-filter}</button></div>
      <div class="p-phone-body">
        <div class="p-largetitle">Items</div>            <!-- optional -->
        <div class="p-list lined"><div class="p-row tall" data-push="ph">...</div></div>  <!-- rows are 48 tall here -->
      </div>
    </div>
    <div class="p-view detail">
      <div class="p-topbar"><button class="p-back" data-pop>{i:chevron-left} Items</button><div class="p-topbar-title"></div><button class="p-ib" data-sheet="sh-1">{i:ellipsis}</button></div>
      <div class="p-phone-body">...</div>
    </div>
  </div>
  <button class="p-fab" aria-label="New item">{i:plus}</button>   <!-- optional -->
  <nav class="p-tabbar">
    <a class="p-tabbar-item">{i:layout-dashboard}<span>Home</span></a>
    <a class="p-tabbar-item" aria-current="page">{i:inbox}<span>Inbox</span><span class="p-count">4</span></a>
    <a class="p-tabbar-item">{i:circle-dot}<span>Items</span></a>
    <a class="p-tabbar-item">{i:messages-square}<span>Chat</span></a>
    <a class="p-tabbar-item">{i:ellipsis}<span>More</span></a>
  </nav>
  <div class="p-sheet-scrim"></div>
  <div class="p-sheet" id="sh-1" role="menu" [data-open]>
    <div class="p-sheet-grab"></div><div class="p-sheet-head"><div class="p-sheet-title">YARD-142</div></div>
    <div class="p-mi" role="menuitem">{i:link} Copy link</div><div class="p-msep"></div><div class="p-mi danger" role="menuitem">{i:trash-2} Delete item</div>
  </div>
</div>
```

- The tab bar always has 5 items: Home, Inbox, Items, Chat, More.
- `data-push="<p-push id>"` slides to the detail, `data-pop` slides back. `data-sheet="<id>"` opens a bottom sheet;
  a tap on the scrim or a `data-close` element closes it.
- No hover previews on phone. To show several phones on one page, wrap each in a fixed-size frame and set
  `.p-phone { height: 100% }` inside it.

## 16. Data attributes

| Attribute | On | Effect |
|---|---|---|
| `data-menu="id"` | button | Toggles a menu. With `data-anchor` it anchors a forced menu. |
| `data-align="end"` | trigger | Right-aligns the menu. |
| `data-submenu="id"` | `.p-mi` | Opens a submenu. |
| `data-contextmenu="id"` | area | Right click opens the menu. |
| `data-at="x,y"` | `.p-menu[data-open]` | Position of a forced context menu. |
| `data-combo="id"` | input | Combobox. |
| `data-keep-open` | `.p-mi` | Clicking does not close the menu. |
| `data-group="name"` | radio `.p-mi` | Radio group inside a menu. |
| `data-open` | menu, scrim, sheet, preview | Open at load. |
| `data-force="hover press focus over tip"` | anything | Forced state classes. |
| `data-editing` | `.p-inline` | Starts in edit mode. |
| `data-dialog="id"` / `data-close` / `data-static` / `data-palette-dialog` | buttons / scrim | Dialogs. |
| `data-toast="text"`, `-kind`, `-action`, `-undo` | button, `.p-mi` | Toast on click. |
| `data-undo="text"` | `.p-toast-action` | Confirms the undo with a toast. |
| `data-tip`, `data-tip-kbd`, `data-tip-side` | anything | Tooltip. |
| `data-preview="id"` | chip | Hover preview. |
| `data-inline-edit` | `.p-inline` | Click, Enter or F2 edits. Enter saves, Escape cancels. |
| `data-selectable`, `data-bulk="id"`, `data-count-target="id"` (bare id), `data-select-all` | list, table, tree | Selection. |
| `data-selectable-grid`, `data-grid-open` (+ `data-bulk`, `data-count-target`) | thumbnail grid | Grid selection, open on double-click. |
| `data-sort`, `data-v` | th, td | Sorting. |
| `data-toggle` (+ `aria-pressed`) | `.p-ib`, `.p-btn` | Toggle. |
| `data-exclusive` | `.p-btngroup` | Radio-like group. |
| `data-theme-toggle` | button | Flips light and dark. |
| `data-no-current` | nav item | Clicking does not move `aria-current`. |
| `draggable="true"`, `data-obj-label` | chip, row | Drag source. |
| `data-drop`, `data-drop-verb`, `-icon`, `-hint`, `data-drop-list` | box | Drop target. |
| `data-loc`, `data-label`, `data-icon` | `.p-runloc`, `.p-loc-mi` | Run location. |
| `data-push`, `data-pop`, `data-sheet` | phone | Phone navigation. |

## 17. JavaScript API

```js
Pane.toast({ kind: 'success', text: 'Linked <b>YARD-142</b>', action: 'Open', undo: 'Unlinked', icon: 'link', timeout: 5000, onAction: fn });
Pane.openDialog('dlg-del');  Pane.closeDialog('dlg-del');
Pane.openMenu('m-item', triggerEl);  Pane.closeMenus();
Pane.openSheet('sh-1');
Pane.startEdit(el);
Pane.icon('trash-2', 'sm');   // returns <svg> markup string
```

## 18. Specimen-only classes

Classes starting with `pk-` (`pk-sheet`, `pk-cell`, `pk-state`, see `web/pane-specimen.css`, loaded separately from `pane.css`) only lay out
component sheets. Do not use them on product pages.

## 19. Known limits

- The sprite is loaded with an external `<use href>`. Some browsers block that on plain `file://`; serve over http.
  Do not inline the sprite. For a new icon, append it to `assets/icons/icons.svg`.
- Menus, previews and tooltips are `position: fixed`. Do not let the page scroll while one is forced open.
- With several triggers for one forced-open menu, mark the anchor with `data-anchor`.
- A forced `.is-focus` scope keeps its solid selection until another `[data-selectable]` gets real focus.
- Choosing a run location syncs every `.p-runloc` on the page. Use one run location per page.
- `.p-phone` defaults to `height: 100vh`.
- In dark mode sunken is lighter than panel (about 1.3:1), on purpose. Inputs and wells read as recessed through
  their inner line, not by being darker.
