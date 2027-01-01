# Shape

## Radius

| Token | JSON `radius` | Value | Use |
|---|---|---|---|
| `--r-0` | `0` | 0 | Frames, panes, table cells |
| `--r-1` | `1` | 2px | Small marks (project dot, chip remove button) |
| `--r-2` | `2` | 3px | Controls: buttons, inputs, menu items, tooltips, kbd |
| `--r-3` | `3` | 5px | Dialogs, palette, rail app mark |

Never more than 5px. No pills, except status dots and avatars (50%). The `.p-count` number uses `--r-3`.

Every `border-radius` in `web/css` is a token (`var(--r-0)` to `var(--r-3)`), `0`, `50%` or `999px`;
`bun run check:css` fails on anything else. Controls (buttons, rail buttons, tab bar items, kind marks) use
`--r-2`; floating surfaces and cards (menus, run cards, previews, dialogs) use `--r-3`.

Phone rule: no exceptions above 5px. The `.p-sheet` top corners are `var(--r-3) var(--r-3) 0 0`, sheet items
use `--r-2` and the FAB uses `--r-3`, the same scale as desktop.

## Borders and hairlines

- Hairlines (`1px solid var(--line)`) only where they separate meaning: between shell areas, under heads, between
  run card sections, in lined lists.
- Controls draw their outline as a box-shadow ring (`0 0 0 1px var(--line-strong)`), never a border, so states never
  shift layout.
- Cards in apps are flat: `--shadow-1` plus a `--line` ring in light, the ring only in dark.
- Prefer surface steps (bg -> panel -> raised) over borders.

## Elevation

Shadows only on things that float.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--shadow-1` | `0 1px 0 rgba(28,27,25,.04), 0 1px 2px rgba(28,27,25,.06)` | `0 1px 2px rgba(0,0,0,.4)` | Buttons, cards, current rail button |
| `--shadow-2` | `0 2px 4px rgba(28,27,25,.06), 0 8px 24px -6px rgba(28,27,25,.18)` | `0 0 0 1px rgba(255,255,255,.06), 0 8px 24px -4px rgba(0,0,0,.6)` | Menus, previews, drag ghost, FAB |
| `--shadow-3` | `0 4px 8px rgba(28,27,25,.08), 0 24px 56px -12px rgba(28,27,25,.30)` | `0 0 0 1px rgba(255,255,255,.07), 0 24px 64px -8px rgba(0,0,0,.7)` | Dialogs, palette, sheets |
| `--pop-ring` | `0 0 0 1px var(--line)` | none | Hairline on menus and popovers in light |
| `--bevel` | `inset 0 1px 0 rgba(255,255,255,.7)` | `inset 0 1px 0 rgba(255,255,255,.05)` | 1px top highlight on default buttons |

## Focus ring

| Token | Value | Use |
|---|---|---|
| `--focus` | `0 0 0 2px var(--bg), 0 0 0 4px color-mix(in srgb, var(--accent) 70%, transparent)` | Buttons, links, rail, chips (`:focus-visible`) |
| `--focus-in` | `inset 0 0 0 1px var(--accent), 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent)` | Inputs, selects, search (`:focus-within`) |

Danger buttons use the same ring in `--danger` at 60%. Focus shows on keyboard use only (`:focus-visible`), and it
is a shadow, so it never changes size.
