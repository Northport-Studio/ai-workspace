# Tokens

Every value lives in [`packages/shared/ui/tokens.css`](../../packages/shared/ui/tokens.css).
Components use the Tailwind utilities it generates (`bg-surface`,
`text-fg-muted`, `border-line`, `rounded-control`, `text-small`, …) or, in a
`<style>` block, the theme variables (`var(--surface)`). They never use raw
hex, arbitrary sizes (`text-[13px]`) or arbitrary radii (`rounded-[8px]`):
`bun run check:tokens` fails on them, and `--fix` maps old values onto the
tokens.

## Fonts

| Use | Family | Weights |
| --- | --- | --- |
| Interface and reading | Atkinson Hyperlegible Next | 400, 500, 700 |
| Code, paths, hashes, branches, terminal | Atkinson Hyperlegible Mono | 400, 500, 700 |

Both are self-hosted through `@fontsource`. The Braille Institute designed
them so similar characters (I, l and 1; 0 and O) are easy to tell apart.
The fallback is `system-ui` and `ui-monospace`. `font-semibold` renders as
700.

## Type scale

| Utility | Size / line height | Use |
| --- | --- | --- |
| `text-small` | 14 / 20 | The minimum: meta, code, table cells, tags |
| `text-body` | 16 / 24 | App default |
| `text-reading` | 18 / 28 | Docs, marketing, the spec |
| `text-h3` | 20 / 28 | Section headings |
| `text-h2` | 24 / 32 | Page sections |
| `text-h1` | 32 / 40 | Page titles |
| `text-display` | 44 / 52 | The landing hero only |

Sizes are in rem, the root stays at 100%, and tracking is always normal. No
size below 14px exists. Long text keeps a measure of about 72ch.

## Colour

Two neutral 12-step scales, light and dark (`--gray-1` … `--gray-12`, Radix
semantics: 1–2 backgrounds, 3–5 component fills, 5–8 borders, 11 muted
text, 12 text), one orange accent and four status colours. Components use
the semantic aliases:

| Alias | Utility | Use |
| --- | --- | --- |
| `--bg` | `bg-bg` | Page background |
| `--bg-subtle` | `bg-bg-subtle` | Sidebars, code blocks, quiet areas |
| `--surface` | `bg-surface` | Panels, cards, fields, menus |
| `--surface-hover` | `bg-surface-hover` | Hover fill; menu tiles |
| `--surface-active` | `bg-surface-active` | Pressed, selected tile |
| `--line` | `border-line` | Dividers and panel borders |
| `--line-strong` | `border-line-strong` | Control borders |
| `--text` | `text-fg` | Text |
| `--text-muted` | `text-fg-muted` | Secondary text, at least 4.5:1 on every surface |
| `--accent` | `bg-accent` | The primary button, the current item, the logo |
| `--accent-hover` | `bg-accent-hover` | Its hover |
| `--accent-contrast` | `text-accent-contrast` | Text on the accent |
| `--accent-text` | `text-accent-text` | Accent-coloured text and links on surfaces |
| `--accent-subtle` | `bg-accent-subtle` | The current item's background in lists |
| `--focus` | `outline-focus` | The focus ring and a selection outline |
| `--ok`, `--warn`, `--danger`, `--info` | `bg-ok`, … | Status icons and dots |
| `--ok-bg`, … | `bg-ok-bg`, … | Status backgrounds |
| `--ok-text`, … | `text-ok-text`, … | Status words |

Accent values, checked for WCAG contrast:

| Theme | `--accent` | `--accent-hover` | `--accent-contrast` | `--accent-text` |
| --- | --- | --- | --- | --- |
| Light | `#C2410C` (white on it 5.2:1) | `#9A3412` | `#FFFFFF` | `#AD3A0B` (6.2:1 on white, 5:1 on the darkest light fill) |
| Dark | `#FB923C` (8.1:1 on `#141414`) | `#FDBA74` | `#141414` | `#FB923C` (8.1:1) |

In light mode white text sits on a deep orange; in dark mode near-black text
sits on a bright orange, because white on bright orange fails 4.5:1. Yellow
(not amber) means "needs input", so it never reads as the accent, and red is
a crimson so "failed" never reads as brand.

Dark starts at `#141414`: never pure black, never tinted. Avatars use soft
tints with dark text in both themes; they are for people only.

Syntax colours for code (`--code-comment`, `--code-keyword`,
`--code-string`, `--code-number`, `--code-title`, `--code-tag`) feed
highlight.js, Monaco and the terminal, so code reads in both themes.

## Radius, shadow, space

| Token | Value | Use |
| --- | --- | --- |
| `rounded-control` | 6px | Buttons, fields, tags, tiles |
| `rounded-panel` | 10px | Panels, cards, dialogs, menus |
| `rounded-full` | 9999px | Avatars and status dots only |
| `shadow-overlay` | one soft shadow | Overlays only: menus, dialogs, the palette, the floating chat, the projects panel over the board, the selection bar |
| `shadow-selected` | 2px `--focus` outline | A selected block |

Spacing follows a 4px grid (Tailwind's `1` = 4px). There is no other
shadow, no gradient, no glow and no blur.

## Themes

`:root` carries the light values; `[data-theme="dark"]` the dark ones; and
`@media (prefers-color-scheme: dark)` applies dark when no theme is chosen.
`.theme-light` and `.theme-dark` set a theme on part of a page (the
`/design-system` samples).

The choice (System, Light or Dark) and the text size (Default or Large) are
kept per browser in `localStorage` (`yard:theme`, `yard:text-size`) by
`apps/web/src/lib/state/appearance.svelte.ts`, not on the account. An inline
script in `app.html` applies them before the first paint, so a reload never
flashes the other theme.

## Focus and motion

- `:focus-visible` draws a 2px `--focus` outline 2px away from every
  element. It is never removed.
- Transitions are 120 to 160ms, on colour and opacity, on controls only.
- `prefers-reduced-motion: reduce` turns off every transition and animation.
