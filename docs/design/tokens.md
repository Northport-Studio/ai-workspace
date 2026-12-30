# Tokens

**Pane is the source.** Every colour, size, radius, shadow and duration comes from
[`@yard/pane`](../../packages/pane), the design system vendored as a workspace package (values in
[`packages/pane/tokens/tokens.json`](../../packages/pane/tokens/tokens.json); see its
[`UPSTREAM.md`](../../packages/pane/UPSTREAM.md)). This page says how Yard uses those tokens. The full
reference is in Pane's own docs, and where this page and Pane differ, Pane wins:

| Topic | Pane doc |
| --- | --- |
| Colour, themes, status and avatar colours | [`color.md`](../../packages/pane/docs/color.md) |
| Type faces, scale, headings | [`typography.md`](../../packages/pane/docs/typography.md) |
| Radii, shadows, heights, spacing | [`shape.md`](../../packages/pane/docs/shape.md), [`layout.md`](../../packages/pane/docs/layout.md) |
| Hover, press, focus, disabled, loading | [`states.md`](../../packages/pane/docs/states.md) |
| Durations and easing | [`motion.md`](../../packages/pane/docs/motion.md) |

[`packages/shared/ui/tokens.css`](../../packages/shared/ui/tokens.css) imports `@yard/pane/pane.css` and
`@yard/pane/tokens-auto.css` (which follows the system theme) into the `base` layer. Every app that imports it,
the web app and the desktop window alike, gets Pane's variables and `.p-*` classes. `bun run scripts/pane.ts verify`
checks that the package and its CSS exports are in place.

## How to use them

In order of preference:

1. **A Pane class** (`.p-btn`, `.p-setgroup`, `.p-nav-item`, `.p-status`, `.p-hstack`, ...; see
   [`markup.md`](../../packages/pane/docs/markup.md)). The class carries its own tokens and states.
2. **A Tailwind utility over a Pane variable**: `bg-(--panel)`, `bg-(--hover)`, `bg-(--press)`, `text-(--text-2)`,
   `border-(--line)`, `rounded-(--r-2)`, `rounded-(--r-3)`, `text-(length:--text-sm)/(--lh)`.
3. **The variable in a `<style>` block**: `var(--panel)`, `var(--text-2)`, `var(--r-3)`.

Never raw hex, a px text size (`text-[13px]`) or an arbitrary radius (`rounded-[8px]`): `bun run check:tokens`
fails on them, and `--fix` maps old values onto tokens. The old Yard utility names in the table below are being
retired; new code does not use them, and `bun run check:pane` fails on them outside the baseline
(`scripts/pane-baseline.txt`). A file leaves the baseline once it is on Pane names; never add one to it.

## Type scale (D6)

Pane's 13px scale. Body and all dense UI are 13px; density comes from line height and padding, not small type.

| Token | Size | Comfortable | Use | Write |
| --- | --- | --- | --- | --- |
| `--text-xs` | 11px | 12px | Status bar small print, shortcuts, tab labels | `text-(length:--text-xs)/(--lh)` |
| `--text-sm` | 12px | 13px | Meta, labels, small buttons, row subtitles | `text-(length:--text-sm)/(--lh)` |
| `--text-md` | 13px | 14px | Body and dense UI (the default) | `text-(length:--text-md)/(--lh)` |
| `--text-lg` | 15px | 16px | `.p-h3`, phone body, long reading | `.p-h3` |
| `--text-xl` | 18px | 19px | `.p-h2` | `.p-h2` |
| `--text-2xl` | 24px | 25px | `.p-h1` | `.p-h1` |
| `--text-3xl` | 32px | 33px | Large numbers | `text-(length:--text-3xl)/(--lh-tight)` |

Appearance's text size "Large" sets `data-scale="comfortable"` on `<html>`, which steps every size up 1px and
every row up 2px. It is a user preference, never a per-screen choice. Weights are 400, 500 and 600; tracking is
always normal; long text keeps a measure of about 72ch. Marketing pages alone use Pane's display sizes
(`--d-1` … `--d-4`).

## Fonts

| Use | Family | Weights |
| --- | --- | --- |
| Interface and reading | Geist (`--font-ui`) | 400, 500, 600 |
| Code, paths, hashes, branches, terminal | Geist Mono (`--font-mono`) | 400, 500, 600 |
| Appearance, Font "Atkinson Hyperlegible" | Atkinson Hyperlegible Next and Mono (`data-font="atkinson"`) | 400, 500, 600 |
| Appearance, Font "Dyslexia-friendly" | OpenDyslexic (`data-font="opendyslexic"`, code keeps Geist Mono) | 400, 700 |

Geist comes with `pane.css`; the reading-support fonts come from `@yard/pane/fonts-a11y.css`.

## Themes

Pane's `:root` carries the light values and `[data-theme="dark"]` (or `.p-dark`) the dark ones;
`tokens-auto.css` applies dark under `prefers-color-scheme: dark` when no theme is chosen, and `.p-light` sets
light on part of a dark page. The choice (System, Light or Dark), the text size and the font are kept per browser
in `localStorage` (`yard:theme`, `yard:scale`, `yard:font`) by `apps/web/src/lib/state/appearance.svelte.ts`; an inline
script in `app.html` applies them before the first paint, so a reload never flashes the other theme.

## Radius, shadow, heights, states

- Radii: `--r-1` 2px (a checkbox's box), `--r-2` 3px (controls, tags, tiles), `--r-3` 5px (panels, cards,
  dialogs, menus); `rounded-full` for avatars and status dots only.
- Shadows are for overlays only (`--shadow-2`: menus, dialogs, the palette). No gradient, glow or blur.
- Rows: `--row-sm` 24, `--row` 28, `--row-lg` 32, `--row-list` 28; `--row-touch` 44 is the phone minimum.
- Every control draws hover, pressed, focus, disabled and loading the Pane way; hover and press change colour
  only. `:focus-visible` is never removed. `prefers-reduced-motion: reduce` turns off every transition.
  Details: [`states.md`](../../packages/pane/docs/states.md), [`motion.md`](../../packages/pane/docs/motion.md).

## The bridge (old names, being retired)

Until the ports finish, `tokens.css` maps Yard's older Tailwind names onto Pane variables so unported pages still
render in Pane. Rules: Pane names win (Yard declares none of Pane's own names); `@theme inline` declares only
Yard's utility names and never redeclares a Pane `--text-*`; Yard's colour `--focus` is `--focus-color`. When you
touch a file that uses a name on the left, replace it with the Pane form on the right and remove the file from
`scripts/pane-baseline.txt`.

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

`.frame-stone`, `.theme-light` and `.theme-dark` no longer switch colours; use `.p-light` / `.p-dark`.
