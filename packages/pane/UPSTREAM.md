# Upstream

`packages/pane` is a vendored copy of the Pane design system.

| | |
|---|---|
| Source repo | `Northport-Studio/design-system` |
| Branch | `i-want-to-create-a-new-d` |
| Commit | `1371706` (`13717063ab04464c1a01c87ac46858b39ce6b83e`, "Add Pane design system") |
| Copied | everything except `.git` and `node_modules`: `docs`, `tokens`, `web`, `assets`, `examples`, `README.md`, `AGENTS.md`, `package.json`, `.gitignore` |
| Not copied | `prototypes/`: the commit has no prototypes directory (the round-3 sheets live in `examples/html/`) |

## How to sync

1. In a checkout of the upstream repo at the new commit, list what changed since `1371706`:
   `git diff --stat 1371706 <new>`.
2. Copy the changed files over this directory, excluding `.git` and `node_modules`, for example
   `tar --exclude=.git --exclude=node_modules -cf - . | (cd <ai-workspace>/packages/pane && tar -xf -)`.
3. Re-apply the local changes below that upstream has not taken yet (the files most likely to conflict are
   `tokens/tokens.json`, `web/css/tokens.css`, `package.json` and the CSS touched by the radius and colour work).
4. Run `bun run build` then `bun run check` in this directory, and update the commit above.

## Paths that differ from the F plan

The plan names `web/tokens.json`, `web/components/`, `web/layout/`, `web/patterns/`, `web/fonts/` and
`web/icons/`. Upstream keeps them at `tokens/tokens.json`, `web/css/components/`, `web/css/layout/`,
`web/css/patterns/`, `assets/fonts/` and `assets/icons/`; this copy keeps the upstream layout. So `names.json`
is `assets/icons/names.json`, and the round-4 sheets are in `examples/html/round-4/` (no `prototypes/`).

## Local changes

Marked F for "fundamental": should also go upstream as is.

- (F) `package.json`: name `@yard/pane`, version `0.2.0`, `type: module`, exports `./tokens.ts`,
  `./tokens.css`, `./tokens-auto.css`, `./fonts.css`, `./fonts-a11y.css`, `./specimen.css`, `./themes/*`,
  `./icons/names.json`; scripts `build` (tokens + themes), `check:tokens`, `check:css`, `check:themes`, `test`
  (scoped to `scripts`, `tokens`, `assets`), `check`. `CHANGELOG.md` 0.2.0 entry.
- (F) `web/pane.css` uses quoted relative `@import "./x.css"` instead of `@import url(x.css)`, so Tailwind
  inlines it (Yard imports it into `layer(base)`).
- (F) `scripts/build-tokens.ts` also writes `web/css/tokens-auto.css` (`buildAutoCss`: dark under
  `prefers-color-scheme` when no `data-theme="light"`, plus `.p-light`); `scripts/check-css.ts` exempts it.
- (F) `scripts/build-themes.ts` + `build-themes.test.ts` generate `web/themes/` (Monaco light/dark JSON,
  `hljs.css`, `xterm.ts`).
- (F) `chart` 1..8 retuned in `tokens/tokens.json` (CIEDE2000 >= 20 per pair, >= 3:1 on bg, both themes).
- F9 gap specs: `web/css/patterns/code.css`, `rich.css` (imported in `pane.css`), `patterns/data.css` additions;
  `docs/component-api.md` "Data, code and rich added in 0.2", `docs/states.md` a11y table;
  `examples/html/round-4/components-{data,code,rich,patterns}.html`, nav added to the other round-4 sheets.
- F7 `examples/svelte`: class and rest forwarding, `Dialog` focus trap, data-driven `AgentMark`, `// ui-state:`
  markers, `@yard/pane/...` imports via Vite aliases, Vite 8 / svelte-check / vitest devDeps, `smoke.test.ts`
  (bun, `svelte/compiler`), `components.spec.ts` (vitest), `package-lock.json` removed.
- `docs/decisions.md`: D-57/D-58 accepted, 0.2.0 corner, scale and font choices, open decisions mapped to F steps.
- (F) `scripts/check-css.ts` + `scripts/check-css.test.ts`. Baseline 224 colour, 149 radius findings in 21 files.
- (F) Radius fixes in `web/css/**` (149 declarations), `.p-count` no longer a pill, phone sheet/FAB on the scale;
  `docs/shape.md` phone rule.
- (F) `tokens/tokens.json` extended (see `CHANGELOG.md`); `scripts/build-tokens.ts` generates
  `web/css/tokens.css` and the new `web/tokens.ts`; `tokens/tokens.test.ts` (sync, dark coverage, contrast).
- (F) `--text-3` contrast fix (light `#6e6a63`, dark `#928f87`); light then `#67635c` (AA on `--sunken` too); dark then `#a29f97` (w15, below).
- (F) Contrast for white text on fills: dark `accent` `#3366e0` (hover `#3d70ec`, press `#2d5bcc`) and dark
  `select` `#3366e0`; provider and agent mark `claude` `#ad5a35` in both themes (was `#b8613a`, 4.37:1). `.p-site-navsearch`
  label is `--text-2` (dark `--text-3` on `--sunken` is 3.75:1); `.p-btn.primary > .p-acct` no longer fades (3.9:1).
- (F) `layout/phone.css`: primary buttons (and both halves of a split) are `--row-touch` (44px) tall on a phone.
- (F) Dark block repeats `var()`-based tokens (focus, shadows) so `.p-dark` subtrees are correct; `base.css`
  gives `.p-dark` its text colour and `color-scheme`.
- (F) Every colour literal in `web/css/{components,layout,patterns}` replaced by tokens; `--syn-*` and `--gm-*`
  moved from `patterns/platform.css` into tokens; dark literal overrides removed.
- (F) `web/css/patterns/work.css`: `.p-col-head .p-ib:first-of-type { margin-left: auto }` became
  `.p-col-head > :is(.p-c3, .p-col-wip) { margin-inline-end: auto }`. `:first-of-type` counts element types, not
  classes, so a head that starts with a button (Kanban's collapse toggle) had that button pushed right, taking the
  title with it. Now whatever follows the count goes to the end, in a collapsed (vertical) head too.
- `.p-hue1..10` now follow `--label-*` (lighter in dark; upstream hues were the same in both themes).
- `web/css/layout/specimen.css` moved to `web/pane-specimen.css`; `pane.css` no longer imports it; the 8
  `examples/html/components-*.html` and `foundations.html` pages and `examples/react/src/main.tsx` link it.
- Removed `.p-avatar.agent.scout` / `.builder`; `.p-avatar.agent` takes `--ag-bg` / `--ag-fg`; `tokens/index.ts`
  adds `AgentMark`, `ObjectState`, `agentMark()` and the new token groups.
- `.p-chip.xproj` rule, chip types canvas/flow/app/photo, chip `data-state`.
- `docs/component-api.md`: ObjectType, ObjectState, AgentMark, ObjectChip state, specs for the 20 F8
  components; `docs/states.md` a11y notes; `docs/color.md`, `docs/typography.md`, `docs/icons.md`,
  `docs/components.md`, `docs/markup.md` updated.
- New CSS for the F8 components in `components/{menus,feedback,inputs,containers}.css` and `layout/shell.css`.
- `examples/html/round-4/components-{menus,inputs,layout}.html` (+ `round-4.css`, `round-4.js`, which adds a dark
  copy of each cell).
- Fonts: `web/fonts-a11y.css`; `assets/fonts/` gains Atkinson Hyperlegible Next and Mono (latin, latin-ext,
  400/500/600) and OpenDyslexic (400, 700) from `@fontsource` 5.3.0, with their OFL licence files.
  `web/fonts.css` adds `unicode-range` and Geist subset faces. `data-scale` / `data-font` in `tokens.css`.
- (F) `web/css/patterns/data.css`: settings rows stack in a narrow group. `.p-setgroup-body` is an inline-size
  container (`p-setgroup`); at 600px or less a `.p-setting` is one column (text full width, the control under it,
  left aligned and wrapping), except a row whose only control is a `.p-switch`, which keeps it on the right.
- Icons: 11 symbols appended to `assets/icons/icons.svg` (path data from Yard's `packages/shared/ui/icons.ts`,
  Lucide ISC; `window-maximize` and `window-restore` are Yard's own); `assets/icons/names.json`;
  `assets/icons/icons.test.ts`; `docs/icons.md` Yard name map.
- Contrast (WCAG 2.2 AA, 4.5:1 for text in both themes): `tokens.json` light `label-3` `#198a7b` -> `#16806f`, and
  a new `label.ink` (`--label-ink`: `#ffffff` light, `#141414` dark); the legacy `hue.3` follows `label-3`. Regenerated into `web/css/tokens.css`,
  `tokens-auto.css`, `web/tokens.ts` and `web/themes`. `components/feedback.css`: `.p-avatar[class*="p-hue"]` text
  is `--label-ink`. `layout/shell.css`: `.p-scope-key` and `.p-acct` use `--text-2` (was `--text-3`).
  `components/collections.css`: in a focused list or table, a selected row's text (`.p-c2`, `.p-c3`,
  `.p-row-meta`, `.p-row-sub`, `.p-shortcut`) is full `--select-text` / `--on-accent`; only its icons stay at 82%.
  `components/inputs.css`: `.p-inline-hint` in a focused selected list or table row is `--select-text`.
  `docs/color.md` notes `--label-ink`.
- `patterns/data.css`: `.p-photo > .p-photo-open`, a transparent button over the tile (its open/select target,
  `--focus-in` ring), so the tile is a `role="group"` and its check and actions are not nested in a control;
  they show on `:focus-within`. `.p-photo-acts` buttons are 28px with a 4px gap (were 24px and 2px), the control
  height and clear of the 24px target size.
- (F) No rounded box with a side accent edge (docs review): `patterns/platform.css` `.p-embed` drops its inset 3px
  kind edge (the kind colour moves to the head icon, `--_e`) and its padding is even; `components/feedback.css`
  `.p-alert.edge` is a flat 2px rule with square left corners (`border-radius: 0 r-3 r-3 0`, was 3px on r-3);
  `patterns/work.css` `.p-doc-block-commented::before` has no radius. New `.p-doc-callout` tones
  (`.tip`/`.important`/`.warning`/`.caution`) in `patterns/work.css`, tinted surface only.

- `docs/component-api.md` (w15): `ButtonGroup` (`.p-btngroup`), `FormGrid` (`.p-form-grid` + `.p-form-actions`),
  `LabelTag` (`.p-label-tag`) rows; `MenuItem` row with `submenu?` (cascade, `.p-sub-caret`); `ConfirmDelete`
  `objects?` (`.p-objlist`); `Tooltip` `data-tip-kbd` (`.p-shortcut`). Docs only, the CSS was already upstream;
  Yard positions the open submenu (`.p-menu.p-submenu`) in `MenuItem.svelte`.
- `web/css/layout/phone.css` (w15 phone tap targets): inside `.p-phone`, `.p-btn`, `.p-input`, `.p-tab`,
  `.p-nav-item` and `.p-select:not(.sm)` are `var(--row-touch)` (44px) tall; `.p-search` is 40px. Small
  controls keep their look (`.p-btn.sm/.xs` 32px) but get an invisible `::before` hit area of at least 44px:
  `.p-btn.sm/.xs`, `.p-ib`, `.p-seg` items, `.p-select.sm`, `.p-check`, `.p-radio`, `.p-switch`. Upstream
  candidate: the bundle's phone sheet had 40px buttons and inputs, a 36px search and no larger hit area for
  small controls, which is below the 44px guideline. Both halves of a split also take the phone's 15px label
  (`.p-phone .p-split > .p-btn`), so a split primary reads the same size as the buttons beside it.
- Push views (w15): Yard uses `.p-push` / `.p-view.list|detail` / `.show-detail` as shipped, in
  `PhoneShell.svelte` (shared `detail` + `showDetail` props; the app shell keys one `.p-view` per depth with
  a slide-in animation). Both turn the motion off under `prefers-reduced-motion`; the bundle's CSS does not.
- `web/css/components/objects.css` (w15 patterns): chip tints for the object types Yard added to
  `ObjectType`: `folder` (`--o-folder`), `agent` (`--accent`, an agent is no longer a person chip),
  `channel` (`--o-message`), `branch` (`--o-run`), `paragraph` (`--o-doc`), `screen` (`--o-prototype`).
  Upstream candidate: the bundle's chip list stops at the original object types.
- `tokens/tokens.json` (w15): dark `--text-3` is `#a29f97` (was `#928f87`). The old value was 3.75:1 on dark
  `--sunken` (`#363634`, search fields such as the sidebar's), below AA; the new one is 4.58:1 there and
  stays below `--text-2`. Built into `web/css/tokens*.css`, `web/tokens.ts` and the dark themes. Upstream candidate.
- `web/css/layout/phone.css` (w15): a primary `.p-btn` is at least `--row-touch` (44px) tall on a phone,
  whatever size it was drawn at (`min-height`, so `.sm` and a page's own height do not undo it); also below
  640px outside `.p-phone`, for sheets and dialogs portalled to the body. Upstream candidate.

## Missing binaries and open items

- Geist and Geist Mono `latin-ext`, `cyrillic`, `greek`, `vietnamese` woff2 files are not available offline.
  `web/fonts.css` points at `assets/fonts/geist{,-mono}-<subset>-wght-normal.woff2`; add those files
  (`@fontsource-variable/geist` and `geist-mono`). Until then those characters fall back to the next font.
- The Geist OFL licence file is missing from `assets/fonts/`; add `LICENSE-geist.txt` with the upstream text.
- Lucide icons: every Yard name was sourced; none missing.
- `examples/html` inline `<style>` blocks still hold some literal radii and colours; `check:css` covers
  `web/` only.
