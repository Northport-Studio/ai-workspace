# Colour

Warm neutrals carry the system; one classic blue does action and selection. Every colour is a token. Light and dark
are both required for anything new. Source: `tokens/tokens.json`, the single source. `bun run build`
(`scripts/build-tokens.ts`) generates `web/css/tokens.css` and `web/tokens.ts` from it; never edit those two by
hand. `bun run check:css` fails on any hex, `rgb()` or `hsl()` literal outside `web/css/tokens.css`.

## Surfaces and text

| Token (CSS) | JSON key | Light | Dark | Use |
|---|---|---|---|---|
| `--bg` | `bg` | `#fbfaf8` | `#141414` | Page, main column |
| `--panel` | `panel` | `#f3f2ef` | `#1b1b1a` | Rail, sidebar, title bar, status bar, toolbars |
| `--sunken` | `sunken` | `#ebe9e5` | `#363634` | Inputs, wells, pressed buttons, muted counts |
| `--raised` | `raised` | `#ffffff` | `#232322` | Buttons, cards, menus, dialogs |
| `--line` | `line` | `#e3e1dc` | `#2c2c2a` | Hairlines with meaning |
| `--line-strong` | `lineStrong` | `#cfccc5` | `#3d3c39` | Control outlines |
| `--text` | `text` | `#1c1b19` | `#ecebe8` | Primary text |
| `--text-2` | `text2` | `#5d5a54` | `#a6a39c` | Secondary text, icons in controls |
| `--text-3` | `text3` | `#67635c` | `#928f87` | Meta, labels, bundle suffixes (AA 4.5:1 on bg, panel and raised; light also on sunken) |
| `--text-inv` | `textInv` | `#ffffff` | `#141414` | Text on inverted fills |

In dark mode sunken is lighter than panel (about 1.3:1), on purpose: wells read as recessed through their inner line.

## Accent and selection

| Token | Light | Dark | Use |
|---|---|---|---|
| `--accent` | `#2f63e0` | `#3366e0` | Primary button, focus ring, links (white on it is AA 4.5:1 in both themes) |
| `--accent-hover` | `#2856c7` | `#3d70ec` | Primary hover |
| `--accent-press` | `#2149ad` | `#2d5bcc` | Primary press, primary outline |
| `--accent-soft` | `#e6edfc` | `#1d2a47` | Soft accent fill |
| `--accent-text` | `#2350c2` | `#8fb0ff` | Accent text, current tab bar item |
| `--select` | `#2f63e0` | `#3366e0` | Solid selection (focused list, menu highlight) |
| `--select-text` | `#ffffff` | `#ffffff` | Text on solid selection |
| `--select-soft` | `#dfe7fb` | `#2a3756` | Selection in an unfocused list, checked rows |

### Selection rules

| Situation | Look |
|---|---|
| Selected row, list has focus (`:focus-within` or `.is-focus`) | `--select` fill, `--select-text` |
| Selected row, list has no focus | `--select-soft` fill, `--text` |
| Hover | `--hover` (neutral grey). Never blue. |
| Press | `--press` |
| Menu item under pointer or keyboard | `--select` fill, white text; danger items `--danger` fill |
| Pressed toggle (`aria-pressed="true"`) | Neutral pressed-in, not blue |

Never hand-colour a selected row: let the list take focus or force `.is-focus`.

## Semantic

| Tone | Solid | Hover | Soft | Text |
|---|---|---|---|---|
| Danger, light | `#cf3426` | `#b92d20` | `#fbe7e4` | `#b02a1e` |
| Danger, dark | `#f0604f` | `#f37565` | `#3a1d19` | `#ff8a7b` |
| Warning, light | `#b97900` | - | `#fbf0d9` | `#8a5a00` |
| Warning, dark | `#e3a531` | - | `#3a2c12` | `#f2c063` |
| Success, light | `#23824f` | - | `#e2f3e9` | `#1b6a40` |
| Success, dark | `#45b97a` | - | `#16301f` | `#6fd59b` |
| Info, light | `#2f63e0` | - | `#e6edfc` | `#2350c2` |
| Info, dark | `#5b8cff` | - | `#1d2a47` | `#8fb0ff` |

Tokens: `--danger`, `--danger-hover`, `--danger-soft`, `--danger-text`, and the same pattern for warning, success,
info. Colour never carries meaning alone: each tone has a fixed icon (see `icons.md`).

## Interaction and utility

| Token | Light | Dark | Use |
|---|---|---|---|
| `--hover` | `rgba(28,27,25,0.055)` | `rgba(236,235,232,0.07)` | Hover fill (CSS: `--text` mixed 5.5% / 7%) |
| `--press` | `rgba(28,27,25,0.10)` | `rgba(236,235,232,0.12)` | Press fill (CSS: `--text` mixed 10% / 12%) |
| `--track` | `#cfccc5` | `#45443f` | Progress, slider, switch-off tracks |
| `--skel` | `#e9e7e2` | `#2e2e2c` | Skeleton blocks |
| `--scrim` | `rgba(20,19,17,0.38)` | `rgba(0,0,0,0.6)` | Behind dialogs and sheets |
| `--tip-bg` / `--tip-text` | `#1c1b19` / `#ffffff` | `#3a3a38` / `#f4f3f0` | Tooltip |

## Object colours

Icon tint only; the chip background stays neutral. Classes `.p-i.o-<type>`, CSS `--o-<type>`, JSON `object`.

| Type | Icon | Light | Dark |
|---|---|---|---|
| issue (item) | `circle-dot` | `#6b4fd8` | `#a08cff` |
| doc | `file-text` | `#2c74d6` | `#6aa5f5` |
| file | `file`, `file-image`, `file-code` | `#5f6b7a` | `#9aa5b3` |
| message | `message-square` | `#198a7b` | `#4cc2b0` |
| prototype | `frame` | `#c2418b` | `#ec7ab8` |
| person | `user` | `#8a5a00` | `#e3b04a` |
| run | `activity` | `#b4532a` | `#f08a5a` |
| test | `flask-conical` | `#23824f` | `#6fd59b` |
| canvas | `frame` | `#3d7d93` | `#6fb8cf` |
| flow | `workflow` | `#8a5a00` | `#e3b04a` |
| app | `app-window` | `#0b7a85` | `#62c9cf` |
| photo | `image` | `#b0560f` | `#e9a46a` |
| folder | `folder` | `#b07a10` | `#d9a43a` |

Bundles map to these: `.ydoc` -> doc, `.yproto` -> prototype, `.item` -> issue, `.flow` -> message.

## Agent colours

Each agent is a named model with its own square mark (`.p-avatar.agent.ag-<key>`) and two-letter glyph. The
colours come from `--provider-*` (`claude`, `openai`, `cursor`, `x`). A data-driven mark sets
`style="--ag-bg: ...; --ag-fg: ..."` on `.p-avatar.agent` (see `AgentMark` in `component-api.md`).

| Agent | Key | Glyph | Light | Dark |
|---|---|---|---|---|
| Claude | `claude` | Cl | `#ad5a35` | `#ad5a35` |
| Codex | `codex` | Cx | `#2f3437` | `#5c6266` |
| Grok | `grok` | Gk | `#5b55a6` | `#5b55a6` |
| Cursor | `cursor` | Cu | `#2a6f6a` | `#2a6f6a` |

## Hues (people and projects)

`.p-hue1` to `.p-hue10` set `--c` from `--label-1..10` for avatars, project dots (`.p-pdot`), label tags and
colour dots. Labels have a lighter dark-theme value; the JSON `hue` group keeps the 8 light values for old code.
Text on a hue fill (a `.p-avatar.p-hueN`) is `--label-ink`: white in light, near black in dark, where the hues are
light; every hue meets 4.5:1 against it.

| Hue | Value | Sample use |
|---|---|---|
| 1 | `#c2418b` | Project Ferry |
| 2 | `#2c74d6` | Ada Lind (AL) |
| 3 | `#16806f` | Mo Berg (MB) |
| 4 | `#6b4fd8` | Ines Ruiz (IR) |
| 5 | `#b4532a` | Project Shed, org mark Northport Studio (NS) |
| 6 | `#23824f` | Project Yard |
| 7 | `#8a5a00` | - |
| 8 | `#5f6b7a` | - |

## Token groups added in 0.2

All in `tokens.json`, light and dark, emitted as CSS variables:

| Group (JSON) | CSS | Use |
|---|---|---|
| `color.onAccent`, `color.onDanger` | `--on-accent`, `--on-danger` | Text and icons on solid accent and danger fills |
| `color.white`, `color.black` | `--white`, `--black` | Overlays on media and accent, mixed with `color-mix(... transparent)` |
| `color.toast*`, `color.inv*`, `color.tipText2` | `--toast-*`, `--inv-*`, `--tip-text-2` | Inverted surfaces (toast, tooltip) |
| `color.media*`, `color.paper*` | `--media-*`, `--paper-*` | Player, lightbox and file preview art |
| `color.segOn`, `color.railOn`, `color.folder*`, `color.avatarBg`, `color.scene` | same, kebab case | Former per-theme literals |
| `effect` | `--focus`, `--shadow-1..3`, `--pop-ring`, `--bevel` | Repeated in the dark block so `.p-dark` subtrees resolve their own `--bg` |
| `label` 1..10 | `--label-1..10` | Label and project hues |
| `chart` 1..8 | `--chart-1..8` | Chart series |
| `syntax`, `gitMark` | `--syn-*`, `--gm-*` | Code highlight and git gutter (moved out of `platform.css`) |
| `ansi` 0..15, `term` | `--ansi-*`, `--term-bg/fg/cursor/selection` | Terminal theme |
| `brand` | `--brand-*` | Yard brand colours (sun, orange, tomato, lichen, turf, pine, cream, ink, dusk) |
| `provider` | `--provider-*` | Agent model marks |
| `avatar` 1..6 + `fg` | `--avatar-*` | Person avatars |
| `art` 1..16 | `--art-*` | Illustration gradient stops in thumbnails |

## Do and do not

| Do | Do not |
|---|---|
| Take every colour from a token | Write a hex value in a component |
| Use the accent for action, focus and selection only | Use blue for hover or decoration |
| Pair a tone with its icon and wording | Rely on colour alone |
| Keep bundle suffixes in `--text-3` | Colour a suffix |
