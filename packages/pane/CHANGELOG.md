# Changelog

## 0.2.0 - 2026-12-30

Package renamed from `pane` to `@yard/pane`. Consumed by Yard as a workspace package (`workspace:*`); not
published and not tagged.

### Package

- Exports add `./tokens-auto.css` and `./themes/*`. `bun pm pack` ships fonts, icons, `pane.css`, the themes and
  `tokens.ts`, and nothing from `examples/` or `prototypes/`.
- `web/pane.css` imports its parts with quoted relative `@import "./x.css"` (was `@import url(x.css)`), so
  bundlers such as Tailwind inline them.
- `bun run build` runs `build-tokens.ts` and `build-themes.ts`; `bun run test` covers `scripts`, `tokens` and
  `assets` only.

### Themes

- `scripts/build-themes.ts` generates `web/themes/monaco-light.json`, `monaco-dark.json`, `hljs.css` and
  `xterm.ts` from the syntax, ANSI and term tokens; `check:themes` (`--check`) fails when they are stale.
- `web/css/tokens-auto.css`, generated: dark tokens under `prefers-color-scheme: dark` when the root has no
  `data-theme="light"`, and a `.p-light` scope for light inside a dark page.
- Chart palette `chart` 1..8 retuned in both themes: every pair is at least CIEDE2000 20 apart and every colour
  reaches 3:1 on `--bg`.

### Data, code and rich (F9)

- New `web/css/patterns/code.css` and `rich.css`; `patterns/data.css` extended. Specs in
  `docs/component-api.md` ("Data, code and rich added in 0.2"), a11y table in `docs/states.md`, sheets
  `examples/html/round-4/components-{data,code,rich,patterns}.html`.

### Svelte example (F7)

- Every component takes `class` and forwards the rest of its props to its root (`TreeBranch` has no single root).
  `Dialog` traps focus, closes on Escape and restores focus. `AgentMark` takes `{label, bg, fg, icon?}`. Every
  `$state` carries a `// ui-state:` marker.
- Imports through `@yard/pane/...`; Vite 8, `svelte-check`, a bun smoke test that compiles every component with
  `svelte/compiler` and server-renders five, and a vitest spec. `package-lock.json` removed.

### Checks

- `bun run check` runs `check:ascii`, `check:css`, `check:tokens`, `check:themes` and `bun run test`.
- `scripts/check-css.ts` (`bun run check:css`) fails on any hex, `rgb()` or `hsl()` literal outside
  `web/css/tokens.css` and on a `border-radius` that is not `var(--r-0..3)`, `0`, `50%` or `999px`.
  Baseline on the 0.1.0 CSS: 224 colour and 149 radius findings in 21 files. Now: 0 and 0.
- `scripts/build-tokens.ts` (`bun run build`) generates `web/css/tokens.css` and `web/tokens.ts` from
  `tokens/tokens.json`; `--check` fails when they are stale.
- Tests: `scripts/check-css.test.ts`, `tokens/tokens.test.ts` (sync, dark coverage, WCAG AA contrast for text
  tokens on bg, panel and raised in both themes), `assets/icons/icons.test.ts` (unique ids, `names.json`).

### Corners

- Every radius is a token. Controls use `--r-2`, floating surfaces and cards `--r-3`. Phone sheet top corners
  10px -> `--r-3`, sheet items 6px -> `--r-2`, FAB 8px -> `--r-3`, `.p-count` pill -> `--r-3`.

### Colour

- All component, layout and pattern colours come from tokens. New groups: `onAccent`, `onDanger`, `white`,
  `black`, toast and inverted tones, media and paper colours, `effect`, `label` 1..10, `chart` 1..8, `syntax`,
  `gitMark`, `ansi` 0..15, `term`, `brand`, `provider`, `avatar` 1..6, `art` 1..16, `row.touch`.
- `--text-3` darkened to pass 4.5:1 on every surface: light `#75716a` -> `#6e6a63`, dark `#8c8981` -> `#928f87`.
- The dark block repeats every token whose value uses `var()` (focus ring, shadows), so `.p-dark` subtrees
  resolve against their own dark `--bg`. `.p-dark` also sets `color` and `color-scheme`.
- `.p-hue1..10` read `--label-*`, which now have dark values.
- Per-theme literal overrides in `feedback`, `collections`, `data`, `platform`, `actions` and `shell` CSS were
  folded into tokens (`--seg-on`, `--rail-on`, `--folder*`, `--o-flow`, `--o-folder`, ...).

### Components

- `specimen.css` moved to `web/pane-specimen.css`; `pane.css` no longer imports it (`@yard/pane/specimen.css`).
- Removed `.p-avatar.agent.scout` and `.builder`. Agent marks are data-driven (`AgentMark {label, bg, fg, icon?}`,
  `--ag-bg` / `--ag-fg`); colours from `--provider-*`.
- `.p-chip.xproj` rule; chip types `canvas`, `flow`, `app`, `photo`; chip states `data-state` missing,
  no-access, archived, loading.
- New: `.p-popover`, `.p-ctx`, `.p-finder`, `.p-banner`, `.p-radios`, `.p-radiocards`, `.p-slider`,
  `.p-cal` / `.p-datepicker`, `.p-inline-edit`, `.p-sidesheet`, `.p-kv.wide/.stack`, `.p-splitview`,
  `.p-resize`, `.p-rpanel`, `.p-bpanel.is-max/.is-collapsed`, `.p-inspector-sec`. Specs in
  `docs/component-api.md`, a11y notes in `docs/states.md`, sheets in `examples/html/round-4/`.

### Type

- `data-scale="comfortable"` (+1px text, +2px rows) and `data-font="atkinson|opendyslexic"`.
- `web/fonts-a11y.css`: Atkinson Hyperlegible Next and Mono (400/500/600, latin and latin-ext), OpenDyslexic
  (400, 700). Licences in `assets/fonts/`.
- `web/fonts.css` wires Geist latin-ext, cyrillic, greek and vietnamese subsets by `unicode-range`.

### Icons

- 12 symbols appended (340 total): `target`, `message-square-text`, `megaphone`, `rows-2`, `github`,
  `book-marked`, `sheet`, `dot`, `ticket`, `window-maximize`, `window-restore`, `tablet`.
- `assets/icons/names.json` lists every id once plus the Yard name map.
