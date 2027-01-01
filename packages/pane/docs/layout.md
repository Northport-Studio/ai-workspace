# Layout

## Spacing

| Token | JSON `space` | Value |
|---|---|---|
| `--s-1` | `-1` | 2px |
| `--s0` | `0` | 4px |
| `--s1` | `1` | 6px |
| `--s2` | `2` | 8px |
| `--s3` | `3` | 12px |
| `--s4` | `4` | 16px |
| `--s5` | `5` | 24px |
| `--s6` | `6` | 32px |

Gaps inside controls are 6-8px; between controls in a toolbar 6px; panel padding 12px; main head padding
`0 12px 0 16px`.

## Rows and density

| Token | JSON `row` | Desktop | Phone (`.p-phone`) |
|---|---|---|---|
| `--row` | `md` | 28px (buttons, inputs) | 36px (`controlPhone`) |
| `--row-sm` | `sm` | 24px | - |
| `--row-lg` | `lg` | 32px | - |
| `--row-list` | `list` | 28px (list and table rows) | 48px (`listPhone`) |

Other fixed heights from `web/css`:

| Element | Desktop | Phone |
|---|---|---|
| Menu item `.p-mi` | 26px | 46px in a sheet |
| Button `.p-btn.xl` | 40px | `.p-btn` is 40px inside `.p-phone` |
| Input `.p-input` | 28px | 40px |
| Main head, sidebar head, agent panel head | 44px | - |
| Top bar `.p-topbar` | - | 48px |
| Tall row `.p-row.tall` | - | 64px |
| Tab bar `.p-tabbar` | - | 82px (28px bottom inset) |
| Status line `.p-statusline` | - | 44px |
| Body text | 13px | 15px |

## App shell (desktop)

`.p-shell` is a CSS grid that fills the viewport (`.contained` fills its parent).

| Area | Class | Size | Background |
|---|---|---|---|
| Title bar (optional, `has-title`) | `.p-titlebar` | 34px high | `--panel` |
| Rail | `.p-rail` | 48px wide, 36px buttons (32px `.dense`) | `--panel` |
| Sidebar | `.p-sidebar` | 232px wide | `--panel` |
| Main | `.p-main` | fluid (`minmax(0, 1fr)`) | `--bg` |
| Agent panel (optional, `has-agent`) | `.p-agentpanel` | 360px wide | `--panel` |
| Status bar | `.p-statusbar` | 24px high, full width | `--panel` |

Modifiers: `has-title`, `has-agent`, `no-side` (drops the sidebar), `contained`. Inside main, `.p-split-view` is a
list plus a 380px detail; `.p-inspector` is a side column. The Ask panel (`.p-askpanel`) is 360px at the right edge.

```
+------+-----------+-------------------------------+-------------+
| rail | sidebar   | main head (crumbs, title, Ask) | agent panel |
| 48   | 232       | main body                      | 360         |
+------+-----------+-------------------------------+-------------+
| status bar 24                                                  |
+----------------------------------------------------------------+
```

## Phone shell

`.p-phone` is a flex column: optional `.p-statusline`, `.p-topbar`, `.p-phone-body` (scrolls), `.p-tabbar`. List to
detail uses `.p-push` with two `.p-view`s; actions use a bottom `.p-sheet`. The `.p-fab` sits 16px from the right and
96px from the bottom. Inside `.p-phone`, `--row-list` becomes 48px and `--row` 36px, so every list and control grows
without new classes.

## Breakpoints

There are no `@media` breakpoints in `web/css` or in the round-3 prototypes. Desktop and phone are separate shells,
not one responsive layout:

| Target | Viewport the prototypes are drawn at | Shell |
|---|---|---|
| Desktop app and site | 1440 x 900 | `.p-shell`, `.p-site` |
| Phone | 390 x 844 | `.p-phone` |

The shell columns are fixed widths (48 + 232, plus 360 with the agent panel) with a fluid main column; when the
window is too narrow for them, use the phone shell.

Inside the main column, a list beside what is open in it (and an aside beside that, such as a thread) is `.p-ld`:
`.p-ld-list`, then `.p-ld-detail` holding `.p-ld-main` and an optional `.p-ld-aside`; `.is-open` on `.p-ld` says
something is open. It answers to its own width (container queries, not `@media`), so it fits a tablet window, a
docked sidebar or an open agent panel alike: under 1000px an open aside takes the list's place, under 680px it takes
the main's too, and under 560px one part shows at a time. `.p-ld-main` and `.p-ld-aside` are `p-ld-pane` containers,
so what is in them can fold its own head when it is narrow.
