# Design tokens

Transcribed from the prototypes in `reference/`. The CSS variable names are
the ones defined in `packages/shared/ui/tokens.css`.

## Type

- Sans: **Geist** 400 / 500 / 600 / 700. Mono: **Geist Mono** 400 / 500 / 600.
- Mono is used for: labels in caps, paths, hashes, branch names, runner
  names, counters, status pills, terminal, code.

| Use | Size / weight | Notes |
| --- | --- | --- |
| Hero h1 (home) | 72px / 600, line 1.02, tracking −0.04em | `text-wrap: balance` |
| Section h2 (home) | 40px / 600, tracking −0.03em | |
| Page title (org, auth) | 28px / 600, tracking −0.02em | |
| Wizard / spec h1 | 22–26px / 600 | |
| Dialog title | 17px / 600 | confirm dialog 16px |
| Card title | 15.5px / 600 | |
| Body | 13.5–14px, line 1.5–1.55 | |
| UI text, buttons | 12–13.5px | chat 12.5px |
| Caps label (mono) | 10–11px / 500, tracking 0.05–0.08em | `SELECTION · 2 BLOCKS` |
| Kind badge (mono) | 9–9.5px / 600 | `REPO`, `PROJECT`, `FILE · RO` |
| Footer (mono) | 11px | |

## Dark surfaces

| Variable | Value | Use |
| --- | --- | --- |
| `--bg-deep` | `#0b0a0f` | left sidebar, footer, bottom panel, home/auth page |
| `--bg` | `#0d0c11` | app background, canvas |
| `--bg-input` | `#0f0e13` | inputs, inset rows, highlights column |
| `--bg-header` | `#111016` | top header |
| `--surface` | `#121117` | chat sidebar, wizard card, file block |
| `--surface-2` | `#141319` | cards, dialogs, project toolbar, expand overlay |
| `--surface-3` | `#17161d` | canvas blocks, toolbars, popovers in footer |
| `--surface-4` | `#1b1a22` | floating menus, block action bar |
| `--hover` | `#1d1c24` | active nav row, pills, linked card |
| `--hover-2` | `#24232c` | user chat bubble, active tab, small badges |
| `--hover-3` | `#2c2a36` | button hover, kind badge, secondary button |
| `--toggle-off` | `#3a3842` | toggle track off, disabled primary |

## Borders

White at low alpha: `.06`, `.07` (dividers), `.08` (cards), `.1` (blocks),
`.12` (buttons, dialogs), `.14` (inputs, menus), `.16` (outline buttons),
`.25` (checkbox off).

Variables: `--border-faint` .07, `--border` .08, `--border-2` .12,
`--border-3` .14, `--border-strong` .16.

## Text on dark

| Variable | Value |
| --- | --- |
| `--text` | `#ecebf2` |
| `--text-2` | `#c4c2cd` |
| `--text-3` | `#a3a1ae` |
| `--text-4` | `#8e8c99` |
| `--text-5` | `#76747f` |
| `--text-6` | `#6f6d7a` |
| `--text-7` | `#5a5866` |

## Accent (violet)

| Variable | Value | Use |
| --- | --- | --- |
| `--accent` | `#9d7cff` | primary buttons, selection ring, active dots |
| `--accent-strong` | `#7c5cf0` | primary on paper, progress fill, commit hash on paper |
| `--accent-text` | `#c8b8ff` | accent text on dark, `GROUP` badge background |
| `--accent-link` | `#b49cff` | links in the workspace (`#d4c7ff` hover) |
| `--accent-a06` … `--accent-a20` | `rgba(157,124,255, .06 / .08 / .12 / .16 / .2)` | selected rows, chips, status pills |
| accent borders | `rgba(157,124,255, .3 / .35 / .45 / .55)` | file block, chat log, project frame, setup block |

Hero glow: `radial-gradient(1200px 600px at 70% -10%, rgba(124,92,240,.22), transparent 60%)`.

## Status

| Variable | Value | Use |
| --- | --- | --- |
| `--green` | `oklch(0.8 0.15 150)` | online, additions, done |
| `--green-bg` | `rgba(74,222,128,.12)` | online pill (`.14` done pill, `.1` diff add row) |
| `--amber` | `oklch(0.85 0.12 85)` | read-only, draft, unsaved |
| `--amber-bg` | `rgba(255,214,120,.14)` | amber pills (`.12` unsaved, `.16` draft) |
| `--amber-solid` | `oklch(0.82 0.13 75)` | `LOCAL EDIT` badge, "Sync to workspace" button |
| `--red` | `oklch(0.72 0.16 25)` | offline, deletions |
| `--red-text` | `oklch(0.75 0.16 25)` | destructive menu items |
| `--red-solid` | `oklch(0.6 0.19 25)` | destructive confirm button |
| red borders | `rgba(248,113,113,.3 / .4)`, text `#fca5a5` | Stop button, Archive |
| `--star` | `#f5c451` | highlighted file star |
| done bar | `#14532d` bg, `#d1fae5` text | project "Done" action bar |

Avatar colours: `oklch(0.74 0.13 H)` with H = 30, 150, 250, 330; text `#111`.

## Paper (documents)

Notes, the spec, the files and git panes are sheets of paper. Yard is dark, so
the paper is too: a dark sheet with light ink, one step lighter than the
canvas. The design's light paper (right column) is kept as the `.paper-light`
scope, used where something must stay light in every theme (a QR code) and
ready for a light theme. Components only ever name the tokens.

| Variable | Dark (default) | Light (`.paper-light`) | Use |
| --- | --- | --- | --- |
| `--paper` | `#18171e` | `#fbfaf8` | notes, spec, files/git pane |
| `--paper-white` | `#1d1c24` | `#ffffff` | git card, file editor, cards on paper |
| `--ink` | `#ecebf2` | `#1b1a20` | headings |
| `--ink-2` | `#c4c2cd` | `#3a3842` | body |
| `--ink-3` / `--ink-4` | `#a3a1ae` / `#8e8c99` | `#55525e` / `#6a6774` | secondary |
| `--ink-5` | `#76747f` | `#9a97a3` | labels, muted, placeholders |
| `--paper-line` (`-2`, `-3`) | white at 8 / 10 / 13% | `#ebe8e3` / `#e6e3dd` / `#e1ded8` | dividers |
| `--paper-fill` | white at 7% | `#ece9e4` | inline code, skeleton bars, progress track |
| `--paper-check` | white at 28% | `#c9c5be` | unchecked criterion border |
| `--paper-selected` | `#26223a` | `#efedf7` | selected file row, active block |
| paper status | `oklch(.78 .15 150)` green, `oklch(.75 .16 25)` red, `oklch(.82 .13 75)` amber | `#15803d`, `#b42318`, `#b45309` | diff counts, A/M badges (text on them is `--paper`) |
| `--paper-panel` | `#0f0e13` | `#1b1a20` | code blocks, agent plan card and action bar, diff lines |
| `--paper-accent` | `#b49cff` | `#7c5cf0` | links and the primary colour on paper |
| `--paper-scroll` | white at 14% | black at 18% | scrollbars on paper |

## Radii

`4` badges · `5–6` small buttons, chips · `7` icon buttons, footer popover
inputs · `8` buttons, menu rows · `9–10` inputs, primary buttons, toolbars ·
`11–12` blocks, cards · `14` dialogs, cards, group/project frames · `16`
hero frame, wizard card · `999` pills, toggles.

## Shadows

| Variable | Value |
| --- | --- |
| `--shadow-block` | `0 14px 30px rgba(0,0,0,.3)` |
| `--shadow-selected` | `0 0 0 2px #9d7cff, 0 18px 36px rgba(0,0,0,.45)` |
| `--shadow-toolbar` | `0 14px 30px rgba(0,0,0,.4)` |
| `--shadow-menu` | `0 16px 36px rgba(0,0,0,.5)` |
| `--shadow-popover` | `0 20px 40px rgba(0,0,0,.5)` |
| `--shadow-dialog` | `0 30px 70px rgba(0,0,0,.6)` |
| `--shadow-toast` | `0 10px 30px rgba(0,0,0,.4)` |

Dialog scrim: `rgba(5,4,8,.72)`.

## Layout

| Thing | Value |
| --- | --- |
| Workspace header | 50px |
| Footer | 32px |
| Bottom panel (terminal / git) | 230px |
| Left sidebar | 250px, resizable 180–520 |
| Right sidebar (chat) | 340px, resizable 180–520 |
| Spec pane | 460px, resizable 280–900, max `100% − 140px` |
| Resize handle | 5–6px, violet on hover |
| Org sidebar | 240px |
| Canvas grid | 1px dots, `rgba(255,255,255,.07)`, 20px pitch (14px inside frames) |
| Icon button | 30×30, radius 7 |
| Toggle | 38×22 track, 16px knob |
| Checkbox | 15–16px, radius 4, 1.5px border |

Responsive behaviour from the prototype: under 1150px the left sidebar starts
closed and the chat narrows to 300px; under 900px the chat starts closed.
