# Typography

Two faces, one scale, three weights. Density comes from line height and padding, not from small type.

## Faces

| Role | Family | Stack (`--font-ui`, `--font-mono`) | File |
|---|---|---|---|
| UI | Geist | `'Geist', 'Inter', system-ui, sans-serif` | `assets/fonts/geist-latin-wght-normal.woff2` |
| Mono | Geist Mono | `'Geist Mono', 'JetBrains Mono', ui-monospace, monospace` | `assets/fonts/geist-mono-latin-wght-normal.woff2` |

Both are variable fonts (weight 100-900) loaded by `web/fonts.css` with `font-display: block`. The body sets
`font-feature-settings: "cv11", "ss01"`.

Mono is for code, paths, shortcuts (`.p-shortcut`, `.p-kbd`), tool calls in run cards and ids where alignment
helps. `.p-mono` sets Geist Mono at 12px.

## Scale

| Token | JSON `text` | Size | Use |
|---|---|---|---|
| `--text-xs` | `xs` | 11px | Status bar small print, shortcuts, tab bar labels |
| `--text-sm` | `sm` | 12px | Meta, labels (`.p-label`), small buttons, row subtitles |
| `--text-md` | `md` | 13px | Body and all dense UI (default) |
| `--text-lg` | `lg` | 15px | `.p-h3`; phone body text |
| `--text-xl` | `xl` | 18px | `.p-h2` |
| `--text-2xl` | `2xl` | 24px | `.p-h1` |
| `--text-3xl` | `3xl` | 32px | Large numbers, specimen titles |

Marketing pages add display sizes in `web/css/patterns/site.css` (`--d-1` 64, `--d-2` 44, `--d-3` 32, `--d-4` 21,
`.p-site-display.xl` 88). They are the only sizes above 32.

### Comfortable scale

`data-scale="comfortable"` on `<html>` (or any subtree) steps every `--text-*` up by 1px and the rows by 2px.
Source: `tokens.json` `scale.comfortable`. It is a user preference, never a per-screen choice.

| Token | Default | Comfortable |
|---|---|---|
| `--text-xs` / `sm` / `md` | 11 / 12 / 13 | 12 / 13 / 14 |
| `--text-lg` / `xl` / `2xl` / `3xl` | 15 / 18 / 24 / 32 | 16 / 19 / 25 / 33 |
| `--row-sm` / `--row` / `--row-lg` / `--row-list` | 24 / 28 / 32 / 28 | 26 / 30 / 34 / 30 |

`--row-touch` (44px) is the minimum touch target on phones and does not change with the scale.

### Reading-support fonts

`data-font="atkinson"` swaps `--font-ui` and `--font-mono` to Atkinson Hyperlegible Next and Mono;
`data-font="opendyslexic"` swaps `--font-ui` to OpenDyslexic and keeps Geist Mono for code. Link
`web/fonts-a11y.css` (`@yard/pane/fonts-a11y.css`) to load the files; pages that never offer the choice do not
need it. Atkinson ships 400, 500 and 600 (latin and latin-ext); OpenDyslexic ships 400 and 700, so 500 renders as
400 and 600 as 700. All are OFL; the licence texts are in `assets/fonts/`.

Geist has extra subsets (latin-ext, cyrillic, greek, vietnamese) wired in `web/fonts.css` with `unicode-range`;
they load only when a page uses those characters.

## Headings

| Class | Size | Weight | Line height |
|---|---|---|---|
| `.p-h1` | 24 | 600 | `--lh-tight` 1.25, letter-spacing -0.01em |
| `.p-h2` | 18 | 600 | 1.25 |
| `.p-h3` | 15 | 600 | 1.25 |
| `.p-h4` | 13 | 600 | body |
| `.p-main-title` | 14 | 600 | - |

## Weights

| Token | JSON `weight` | Value | Use |
|---|---|---|---|
| `--w-regular` | `regular` | 400 | Body, meta |
| `--w-medium` | `medium` | 500 | Buttons, current nav, names in messages |
| `--w-strong` | `strong` | 600 | Headings, titles, counts, default menu item |

Never above 600. No 700, no black weights.

## Line heights

| Token | JSON `lineHeight` | Value | Use |
|---|---|---|---|
| `--lh` | `body` | 1.45 | Body text |
| `--lh-tight` | `tight` | 1.25 | Headings |

Controls set their own line height to 1 and centre text in a fixed row height (see `layout.md`).

## Numerals

- Counts, times, sizes and table numbers use tabular figures: `.p-num` (`font-variant-numeric: tabular-nums`).
  `.p-count`, step times and test sums already do.
- Right-align number columns in tables (`th.r`, `td.r`).

## Case and spacing

| Do | Do not |
|---|---|
| Sentence case for every label, button, menu item and heading | Uppercase text or `text-transform` |
| Plain small labels in `--text-3` | Letter-spaced eyebrows or mono caps labels |
| Truncate with `.p-ell` | Wrap a row title onto a second line |
| `...` for an action that asks for more input ("Delete...") | The ellipsis character |
| Keys written as `Cmd+K`, `Shift+Cmd+C` | Key glyphs |
