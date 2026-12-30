# Tokens

**Pane is the source.** Every value comes from Pane, the design system, vendored as the workspace package
`@yard/pane` ([`packages/pane`](../../packages/pane), values in `packages/pane/tokens/tokens.json`; see its
`UPSTREAM.md`). [`packages/shared/ui/tokens.css`](../../packages/shared/ui/tokens.css) is the bridge: it imports
`@yard/pane/pane.css` (and `tokens-auto.css`, which follows the system theme) into the `base` layer and maps
Yard's Tailwind names onto Pane variables, so every page renders with Pane colours, the 13px scale and the 2, 3
and 5px radii with no change to the components. `bun run scripts/pane.ts verify` checks the package and its CSS
exports are in place.

Components use the Tailwind utilities (`bg-surface`, `text-fg-muted`, `border-line`, `rounded-control`,
`text-small`, ...) or, in a `<style>` block, Pane's variables (`var(--panel)`, `var(--text-2)`). They never use
raw hex, arbitrary sizes (`text-[13px]`) or arbitrary radii (`rounded-[8px]`): `bun run check:tokens` fails on
them, and `--fix` maps old values onto the tokens.

## The Pane bridge

Rules of the bridge:

- Pane names win. Yard declares none of Pane's names itself; the 15 Yard declarations that clashed (`--bg`
  `--line` `--line-strong` `--accent` `--accent-hover` `--accent-text` `--danger` `--danger-text` `--info`
  `--info-text` `--focus` `--font-ui` `--font-mono` `--scrim` `--text`) are gone, and so are Yard's copies of
  `--brand-*` and `--avatar-*`, which Pane has with the same values.
- Pane's `--text-*` sizes would clash with Tailwind's `--text-*` utility namespace, so `@theme inline` declares
  only Yard's utility names (`text-small`, `text-body`, ...) and never redeclares a Pane variable. The one
  exception is `--font-mono`: the `font-mono` utility needs that key, it is `var(--font-mono)`, and Pane's own
  declaration (base layer) wins over Tailwind's theme layer.
- Yard's colour `--focus` is now `--focus-color` (the accent). Pane's `--focus` is the ring's box-shadow; F12
  moves the focus rings onto it.
- Yard's older variable names (`--surface`, `--text-muted`, `--gray-1..12`, `--ok-*`, `--code-*`, ...) stay as
  aliases onto Pane tokens, declared on every theme scope (`:root`, `[data-theme]`, `.p-dark`, `.p-light`), until
  the codemods and ports retire them (F12-F54).

Utilities:

| Yard utility | Pane variable |
| --- | --- |
| `bg-bg` | `--bg` |
| `bg-surface`, `bg-bg-subtle`, `bg-canvas` | `--panel` |
| `bg-surface-hover` | `--hover` |
| `bg-surface-active` | `--press` |
| `bg-scrim` | `--scrim` |
| `border-line` / `border-line-strong` / `border-line-overlay` | `--line` / `--line-strong` / `--line-strong` |
| `text-fg` / `text-fg-muted` | `--text` / `--text-2` |
| `bg-accent`, `-hover`, `-pressed` | `--accent`, `--accent-hover`, `--accent-press` |
| `text-accent-contrast` | `--on-accent` |
| `text-accent-text` / `bg-accent-subtle` | `--accent-text` / `--accent-soft` |
| `outline-focus` | `--accent` (as `--focus-color`) |
| `*-ok`, `*-ok-bg`, `*-ok-text` | `--success`, `--success-soft`, `--success-text` |
| `*-warn`, `*-warn-bg`, `*-warn-text` | `--warning`, `--warning-soft`, `--warning-text` |
| `*-danger`, `*-danger-bg`, `*-danger-text` | `--danger`, `--danger-soft`, `--danger-text` |
| `*-info`, `*-info-bg`, `*-info-text` | `--info`, `--info-soft`, `--info-text` |
| `*-avatar-1..6`, `*-avatar-fg` | `--avatar-1..6`, `--avatar-fg` |
| `*-logo-claude`, `-openai`, `-cursor`, `-x` | `--provider-claude`, `-openai`, `-cursor`, `-x` |
| `*-logo-word` / `*-logo-drop` | `--brand-ink` (cream in dark) / `--brand-tomato` |
| `*-brand-*` (removed at F54) | `--brand-*` |
| `*-gray-1..12` (removed at F54) | 1 `--bg`, 2 `--panel`, 3-4 `--sunken`, 5 `--line`, 6-7 `--line-strong`, 8 `--track`, 9-10 `--text-3`, 11 `--text-2`, 12 `--text` |
| `text-tiny` (new) / `text-small` / `text-body` | `--text-xs` 11 / `--text-sm` 12 / `--text-md` 13, line height `--lh` |
| `text-reading` / `text-h3` / `text-h2` / `text-h1` / `text-display` | `--text-lg` 15 / `--text-lg` 15 / `--text-xl` 18 / `--text-2xl` 24 / `--text-3xl` 32, headings `--lh-tight` |
| `font-normal` / `font-medium` / `font-semibold`, `font-bold` | 400 / 500 / 600 |
| `font-sans` / `font-mono` | `--font-ui` / `--font-mono` (Geist, Geist Mono) |
| `rounded-control` / `rounded-panel` / `rounded-check` | `--r-2` 3px / `--r-3` 5px / `--r-1` 2px |
| `shadow-overlay` / `shadow-selected` | `--shadow-2` / 2px `--accent` |
| `transition-colors` default, `animate-rise-in` | `--t` 120ms, `--ease` |

Raw variables kept as aliases: `--surface` `--bg-subtle` `--canvas` -> `--panel`; `--surface-hover` -> `--hover`;
`--surface-active` -> `--press`; `--text-muted` -> `--text-2`; `--accent-pressed` -> `--accent-press`;
`--accent-contrast` -> `--on-accent`; `--accent-subtle` -> `--accent-soft`; `--focus-color` -> `--accent`;
`--ok*` `--warn*` `--danger-bg` `--info-bg` -> the Pane status tokens; `--line-overlay` `--grid-dot` ->
`--line-strong`; `--overlay-shadow` -> `--shadow-2`; `--code-comment` `-keyword` `-string` `-number` `-title`
`-tag` -> `--syn-com` `-kw` `-str` `-num` `-fn` `-type`.

Known gaps of the bridge, closed by later steps: `.frame-stone` no longer recolours (Pane has no granite frame;
the frame takes the page's theme until the new shell, F36); the `/design-system` samples' `.theme-light` /
`.theme-dark` classes are not Pane scopes (use `.p-light` / `.p-dark`); Appearance's `data-font="dyslexic"` and
`data-text-size="large"` are bridged in tokens.css until F12 moves them onto Pane's `data-font="opendyslexic"`
and `data-scale="comfortable"`.

The sections below describe the pre-Pane palette (lichen and stone) and the rules that still hold; where a value
differs, the table above and Pane's `docs/` win.

## Fonts

| Use | Family | Weights |
| --- | --- | --- |
| Interface and reading | Geist (Pane `--font-ui`) | 400, 500, 600 |
| Code, paths, hashes, branches, terminal | Geist Mono (Pane `--font-mono`) | 400, 500, 600 |
| Interface, when Appearance, Font is "Dyslexia-friendly" | OpenDyslexic | 400, 700 |

Geist comes with Pane (`@yard/pane/fonts.css`, pulled in by `pane.css`). Atkinson Hyperlegible Next and Mono
and OpenDyslexic stay self-hosted through `@fontsource` for the Appearance choices. The interface font is the
variable `--font-ui` (`font-sans`), which `data-font="dyslexic"` on the root switches; code keeps the mono font.

## Type scale

Pane's 13px scale; see the bridge table for the mapping. Tracking is always normal. Long text keeps a measure
of about 72ch.

## Colour

**Lichen and stone.** Two stone 12-step scales, light and dark (`--gray-1` …
`--gray-12`, Radix semantics: 1–2 backgrounds, 3–5 component fills, 5–8
borders, 11 muted text, 12 text), neutral greys leaning a little toward green;
one lichen accent; four status colours; and a granite frame (`.frame-stone`,
below). Components use the semantic aliases:

| Alias | Utility | Use |
| --- | --- | --- |
| `--bg` | `bg-bg` | Page background |
| `--bg-subtle` | `bg-bg-subtle` | Quiet areas, the public page's ground, code heads |
| `--canvas` | `bg-canvas` | The board's ground under the blocks (`#EEF0EC`, dark `#181D1A`) |
| `--surface` | `bg-surface` | Panels, cards, fields, menus |
| `--surface-hover` | `bg-surface-hover` | Hover fill; menu tiles |
| `--surface-active` | `bg-surface-active` | Pressed, selected tile |
| `--scrim` | `bg-scrim` | Behind a dialog or the phone drawer |
| `--grid-dot` | (CSS only) | The board's dot grid (`canvas-dots`) |
| `--line` | `border-line` | Dividers and panel borders |
| `--line-strong` | `border-line-strong` | Control borders |
| `--line-overlay` | `border-line-overlay` | The edge of what floats (menus, popovers, toasts): the line in light, gray-9 in dark so an overlay keeps an edge (3:1) |
| `--text` | `text-fg` | Text |
| `--text-muted` | `text-fg-muted` | Secondary text, at least 4.5:1 on every surface |
| `--accent` | `bg-accent` | Lichen: the primary button and the current place, always as a fill |
| `--accent-hover` | `bg-accent-hover` | Its hover |
| `--accent-pressed` | `bg-accent-pressed` | Its pressed fill, with a dark edge (`border-accent-contrast`); in dark a step under lichen, so it stays on the lichen palette and still changes visibly |
| `--accent-contrast` | `text-accent-contrast` | Dark text on lichen |
| `--accent-text` | `text-accent-text`, `border-accent-text` | Olive on light (lichen on stone): links, the selected tab's underline, selection outlines, toggles, checkboxes |
| `--accent-subtle` | `bg-accent-subtle` | A lichen wash: a chosen option (the request mode, the connected runner), notes in the docs |
| `--focus` | `outline-focus` | The focus ring and a selection outline |
| `--logo-word` | `text-logo-word` | The wordmark's letters: ink on white, cream on stone and in dark |
| `--logo-drop` | `text-logo-drop` | The wordmark's hard shadow: tomato in every theme |
| `--logo-claude`, `--logo-openai`, `--logo-cursor`, `--logo-x` | `text-logo-claude`, … | The agents' marks, drawn by `AgentLogo` (below) |
| `--ok`, `--warn`, `--danger`, `--info` | `bg-ok`, … | Status icons and dots |
| `--ok-bg`, … | `bg-ok-bg`, … | Status backgrounds |
| `--ok-text`, … | `text-ok-text`, … | Status words |
| `--avatar-1` … `--avatar-6`, `--avatar-fg` | `bg-avatar-1`, … | People's avatar tints and the dark text on them; mention chips mix them into the surface |

Accent values:

| Theme | `--accent` | `--accent-hover` | `--accent-pressed` | `--accent-contrast` | `--accent-text` / `--focus` | `--accent-subtle` |
| --- | --- | --- | --- | --- | --- | --- |
| Light | `#C6DD5E` | `#B4CD45` | `#A8C03A` | `#1B2110` (10.9:1 on lichen) | `#4F630C` (6.7:1 on white) | `#F0F6D6` |
| Dark | `#C6DD5E` | `#D4E87A` | `#B4CD45` | `#1B2110` | `#CFE36F` / `#C6DD5E` | `#262E17` |
| On stone | `#C6DD5E` | | | `#1B2110` | `#C6DD5E` (10.5:1 on granite) | `#2C3520` |

Lichen on white is 1.5:1, so lichen is never text or a line on a light
surface: there the accent's text, lines and focus are olive. Status colours
keep their word and icon and never use lichen; yellow (not amber) means
"needs input", and red is a crimson so "failed" never reads as brand.

Light: white work (`#FFFFFF`) on a `#EEF0EC` board ground, text `#1B211E`,
muted `#515953`, lines `#D9DED5` / `#B6BDB1`. Dark: `#151A17` page, `#1E2420`
surfaces, text `#E7ECE8`, muted `#A5AFA8`, and a green-teal "ok" (`#5FD6B0`).
Avatars use soft tints with dark text in both themes; they are for people
only.

The agents' marks keep their makers' colours and are the only brand colours
in the app. Claude is `#D97757` in both themes (3.1:1 on white, 5.1:1 on the
dark surface); OpenAI (Codex), Cursor and X (Grok) are one-colour marks, so
their tokens are `currentColor` and they follow the text beside them, on stone
too. A mark always has an accessible name and never stands for a status.

Syntax colours for code (`--code-comment`, `--code-keyword`,
`--code-string`, `--code-number`, `--code-title`, `--code-tag`) feed
highlight.js, Monaco and the terminal, so code reads in both themes; on
stone (the docs' code blocks) they take the dark values.

### The stone frame

`.frame-stone` is a scope: it redefines the aliases for everything inside it,
so `bg-surface`, `text-fg` and `border-line` turn granite with no
frame-specific classes. It is on the workspace `Sidebar`, the top bar of organisation and admin pages
(`TopNav`), the phone drawer (`Drawer`), the public header and footer (`MarketingNav`, `SiteFooter`) and
hero band, the sign-in page (`AuthShell`), the docs header and the docs' code
blocks.

| | Light theme | Dark theme |
| --- | --- | --- |
| Granite (`--bg`, `--surface`) | `#1E2421` | `#0F1311` |
| Hover | `#29302C` | `#1B211E` |
| Line / strong line | `#2E3632` / `#3C4540` | `#232A26` / `#2F3833` |
| Text / muted | `#E9EDE9` / `#A9B2AC` | `#E7ECE8` / `#A5AFA8` |

On stone the accent's text and the focus ring are lichen, the status words
take their dark values ("2 need you" reads `#FAD84A`), and the current place
is a lichen fill with dark text. The frame needs no border against the work:
the change of colour is the edge.

Whatever floats out of the frame (anything with `shadow-overlay`, a `dialog`,
or an element marked `work-surface`) gets the page's own theme back, so menus,
popovers and dialogs opened from the sidebar are light work (or
dark in the dark theme), never stone. The sign-in card is a `work-surface`.

### Checked pairs

WCAG 2.2 contrast of every pair the theme uses (text needs 4.5:1, focus rings
and the marks of controls 3:1), computed from the hex values above. Re-check a
pair here when a value changes.

| Where | Pair | Colours | Ratio | Needs |
| --- | --- | --- | --- | --- |
| light | text on white | `#1b211e` on `#ffffff` | 16.4:1 | ≥ 4.5:1 |
| light | muted on white | `#515953` on `#ffffff` | 7.2:1 | ≥ 4.5:1 |
| light | muted on board ground | `#515953` on `#eef0ec` | 6.3:1 | ≥ 4.5:1 |
| light | muted on hover | `#515953` on `#e9ece6` | 6.1:1 | ≥ 4.5:1 |
| light | muted on active | `#515953` on `#dfe3dc` | 5.6:1 | ≥ 4.5:1 |
| light | text on lichen | `#1b2110` on `#c6dd5e` | 10.9:1 | ≥ 4.5:1 |
| light | text on lichen hover | `#1b2110` on `#b4cd45` | 9.2:1 | ≥ 4.5:1 |
| light | text on lichen pressed | `#1b2110` on `#a8c03a` | 8.1:1 | ≥ 4.5:1 |
| light | olive on white | `#4f630c` on `#ffffff` | 6.7:1 | ≥ 4.5:1 |
| light | olive on board ground | `#4f630c` on `#eef0ec` | 5.9:1 | ≥ 4.5:1 |
| light | olive on lichen wash | `#4f630c` on `#f0f6d6` | 6.0:1 | ≥ 4.5:1 |
| light | text on lichen wash | `#1b211e` on `#f0f6d6` | 14.7:1 | ≥ 4.5:1 |
| light | focus ring (olive) on white | `#4f630c` on `#ffffff` | 6.7:1 | ≥ 3:1 |
| light | focus ring (olive) on board ground | `#4f630c` on `#eef0ec` | 5.9:1 | ≥ 3:1 |
| light | field border gray-9 on white | `#7e877e` on `#ffffff` | 3.7:1 | ≥ 3:1 |
| dark | text on bg | `#e7ece8` on `#151a17` | 14.7:1 | ≥ 4.5:1 |
| dark | muted on bg | `#a5afa8` on `#151a17` | 7.8:1 | ≥ 4.5:1 |
| dark | muted on surface | `#a5afa8` on `#1e2420` | 7.0:1 | ≥ 4.5:1 |
| dark | muted on active | `#a5afa8` on `#2e3631` | 5.5:1 | ≥ 4.5:1 |
| dark | muted on board ground | `#a5afa8` on `#181d1a` | 7.6:1 | ≥ 4.5:1 |
| dark | text on lichen | `#1b2110` on `#c6dd5e` | 10.9:1 | ≥ 4.5:1 |
| dark | text on lichen hover | `#1b2110` on `#d4e87a` | 12.3:1 | ≥ 4.5:1 |
| dark | text on lichen pressed | `#1b2110` on `#b4cd45` | 9.2:1 | ≥ 4.5:1 |
| dark | overlay edge gray-9 on bg | `#6f7b73` on `#151a17` | 4.0:1 | ≥ 3:1 |
| dark | accent text on surface | `#cfe36f` on `#1e2420` | 11.2:1 | ≥ 4.5:1 |
| dark | accent text on lichen wash | `#cfe36f` on `#262e17` | 10.0:1 | ≥ 4.5:1 |
| dark | ok text on surface | `#79e0bf` on `#1e2420` | 10.0:1 | ≥ 4.5:1 |
| dark | ok text on ok bg | `#79e0bf` on `#10261f` | 10.0:1 | ≥ 4.5:1 |
| dark | focus ring on surface | `#c6dd5e` on `#1e2420` | 10.5:1 | ≥ 3:1 |
| dark | field border gray-9 on surface | `#6f7b73` on `#1e2420` | 3.6:1 | ≥ 3:1 |
| stone | text on granite | `#e9ede9` on `#1e2421` | 13.4:1 | ≥ 4.5:1 |
| stone | muted on granite | `#a9b2ac` on `#1e2421` | 7.3:1 | ≥ 4.5:1 |
| stone | muted on granite hover | `#a9b2ac` on `#29302c` | 6.2:1 | ≥ 4.5:1 |
| stone | accent text (lichen) on granite | `#c6dd5e` on `#1e2421` | 10.5:1 | ≥ 4.5:1 |
| stone | warn text on granite | `#fad84a` on `#1e2421` | 11.3:1 | ≥ 4.5:1 |
| stone | danger text on granite | `#fd8fa8` on `#1e2421` | 7.3:1 | ≥ 4.5:1 |
| stone | ok text on granite | `#79e0bf` on `#1e2421` | 9.9:1 | ≥ 4.5:1 |
| stone | focus ring (lichen) on granite | `#c6dd5e` on `#1e2421` | 10.5:1 | ≥ 3:1 |
| stone dark | text on granite | `#e7ece8` on `#0f1311` | 15.7:1 | ≥ 4.5:1 |
| stone dark | muted on granite | `#a5afa8` on `#0f1311` | 8.3:1 | ≥ 4.5:1 |
| stone dark | muted on granite hover | `#a5afa8` on `#1b211e` | 7.2:1 | ≥ 4.5:1 |
| stone dark | warn text on granite | `#fad84a` on `#0f1311` | 13.4:1 | ≥ 4.5:1 |
| stone dark | focus ring (lichen) on granite | `#c6dd5e` on `#0f1311` | 12.4:1 | ≥ 3:1 |
| logo | cream wordmark on granite | `#f4ead2` on `#1e2421` | 13.2:1 | ≥ 3:1 |
| logo | cream wordmark on dark granite | `#f4ead2` on `#0f1311` | 15.6:1 | ≥ 3:1 |
| logo | ink wordmark on white | `#1e2421` on `#ffffff` | 15.8:1 | ≥ 3:1 |
| logo | dusk tile on white | `#2b4f5c` on `#ffffff` | 8.8:1 | ≥ 3:1 |
| logo | sun on the dusk tile | `#f7c548` on `#2b4f5c` | 5.5:1 | ≥ 3:1 |
| logo | Claude mark on white | `#d97757` on `#ffffff` | 3.1:1 | ≥ 3:1 |
| logo | Claude mark on dark surface | `#d97757` on `#1e2420` | 5.1:1 | ≥ 3:1 |
| logo | Claude mark on granite | `#d97757` on `#1e2421` | 5.1:1 | ≥ 3:1 |
| rule 2 | lichen on white (never) | `#c6dd5e` on `#ffffff` | 1.5:1 | — |

### Brand

**Backyard '86** ([README](README.md#brand-backyard-86)). Theme-invariant
colours for the logo, the landing hero's horizon, the footer trim, the icons
and the share card only; never for controls, statuses or text.

| Token | Utility | Hex | Use |
| --- | --- | --- | --- |
| `--brand-sun` | `bg-brand-sun` | `#F7C548` | The sun's top band |
| `--brand-orange` | `bg-brand-orange` | `#F28C28` | The sun's middle band |
| `--brand-tomato` | `bg-brand-tomato` | `#E2552E` | The sun's last band; the wordmark's shadow |
| `--brand-lichen` | `bg-brand-lichen` | `#C6DD5E` | The first lawn stripe (the accent's hue) |
| `--brand-turf` | `bg-brand-turf` | `#6BA34A` | The second lawn stripe |
| `--brand-pine` | `bg-brand-pine` | `#2F6B3A` | The last lawn stripe |
| `--brand-cream` | `text-brand-cream` | `#F4EAD2` | The wordmark on stone and in dark |
| `--brand-ink` | — | `#1E2421` | The wordmark on light (granite) |
| `--brand-dusk` | `bg-brand-dusk` | `#2B4F5C` | The mark's tile, the sky |

`.brand-stripes` is the six bands (sun to pine) as one flat, hard-edged trim,
used 12px tall along the top of the footer. The mark's tile is its own ground,
so it keeps an edge on white (8.8:1); on granite (1.8:1) the sun and the lawn
carry its shape.

## Radius, shadow, space

| Token | Value | Use |
| --- | --- | --- |
| `rounded-control` | 3px (`--r-2`) | Buttons, fields, tags, tiles |
| `rounded-panel` | 5px (`--r-3`) | Panels, cards, dialogs, menus |
| `rounded-check` | 2px (`--r-1`) | A checkbox's box |
| `rounded-full` | 9999px | Avatars and status dots only |
| `shadow-overlay` | Pane `--shadow-2` | Overlays only: menus, dialogs, the palette, the floating chat, the projects panel over the board, the selection bar |
| `shadow-selected` | 2px `--accent` outline | A selected block |

Spacing follows a 4px grid (Tailwind's `1` = 4px). There is no other
shadow, no gradient, no glow and no blur.

## Themes

Pane's `:root` carries the light values and `[data-theme="dark"]` (or `.p-dark`) the dark ones;
`@yard/pane/tokens-auto.css` applies dark under `@media (prefers-color-scheme: dark)` when no theme is chosen,
and `.p-light` sets light on part of a dark page. `.theme-light` and `.theme-dark` (the `/design-system`
samples) and `.frame-stone` no longer switch colours (see the bridge's known gaps). `app.html` sets `theme-color` to the granite of the top bar
(`#1E2421`, dark `#0F1311`).

The choice (System, Light or Dark) and the text size (Default or Large) are
kept per browser in `localStorage` (`yard:theme`, `yard:text-size`) by
`apps/web/src/lib/state/appearance.svelte.ts`, not on the account. An inline
script in `app.html` applies them before the first paint, so a reload never
flashes the other theme. Light and dark are the only themes: a stored value
from a theme since removed shows the light or dark it was based on, and is
rewritten.

## Heights

| Height | Used for |
| --- | --- |
| 24px | Inline in a row: remove, overflow, a checkbox's target (`Button size="xs"`, `IconButton size={24}`) |
| 32px | Bars, lists, menus, filters, sidebar rows (`size="sm"`, menu items, `Select size="sm"`) |
| 36px | The composer row and page actions (`Button`'s default `md`, the main button included) |
| 40px | A list row, around its 32px controls; a menu item on a phone |
| 44px | A phone's thumb bars only (`size="lg"`, and the public pages' calls to action) |

## States

Every control draws the same five states. Hover and press change colour only.

| State | Looks like |
| --- | --- |
| Hover | One fill step: `bg-surface-hover`; the main button `bg-accent-hover`; danger `bg-danger-bg` |
| Pressed | A further fill step with a stronger edge: `bg-surface-active` and `border-gray-9`; the main button `bg-accent-pressed` with a dark edge (`border-accent-contrast`), never an inner shadow, since shadows are for overlays. A ghost button stays borderless |
| Focus | The 2px focus ring, 2px away (below). Pane tabs have rounded tops, and their ring is a rounded box |
| Disabled | The control's own shape and colour at half strength (`opacity-50`), as `Checkbox` does: buttons, menu items, chips, segments, tabs, selects and search. A disabled main button also loses its colour: a flat neutral fill (`bg-surface-active`, muted text) in both themes, never a pale lichen. Never a hover or pressed fill. The reason always sits beside it |
| Loading | The button keeps its colour, shows a still spinner and its label in the -ing form ("Starting"); `aria-busy` |

The Tailwind variants `hovered:` and `pressed:` (in `base.css`) are hover and
press of an enabled control only. A primitive's `show` prop
(`show="pressed"`) draws a state still, for the state sheets on
`/design-system`. A checkbox has a mixed state (`mixed`, a dash). A button
that opens a menu says so: `haspopup` and `expanded` (`aria-haspopup`,
`aria-expanded`). A filled current place (`bg-accent`) turns the status
icons and words on it to its dark text colour.

## Focus and motion

- `:focus-visible` draws a 2px `--focus-color` (accent) outline 2px away from every
  element (Pane's base also draws its `--focus` ring until F12 settles on one). It is never removed.
- Hover, press and select change colour only, over 140ms ease-out
  (`transition-colors`; the default duration and easing are tokens).
- Menus, popovers, the bulk bar and toasts fade in and rise 4px over 120ms
  (`animate-rise-in`) and leave at once. Drag answers at once: the ghost
  follows the pointer and the drop target outlines with no fade. Pages and
  tabs swap at once.
- A spinner turns once every 0.8s (`animate-spin-fast`).
- `prefers-reduced-motion: reduce` turns off every transition and animation,
  pseudo-elements included.
