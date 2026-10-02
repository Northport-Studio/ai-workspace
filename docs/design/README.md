# Design reference

The product design is a set of four interactive prototypes. They are the
visual contract for `apps/web` and `packages/shared/ui`.

| Prototype | File | Covers |
| --- | --- | --- |
| Home | [reference/horus-home.dc.html](reference/horus-home.dc.html) | Marketing page |
| Auth | [reference/horus-auth.dc.html](reference/horus-auth.dc.html) | Sign in, 5-step org setup wizard |
| Org | [reference/horus-org.dc.html](reference/horus-org.dc.html) | Workspaces grid, runners, org settings, new-workspace dialog |
| Workspace | [reference/horus-workspace.dc.html](reference/horus-workspace.dc.html) | Canvas, container view, chat, footer, all dialogs |

`reference/support.js` is the prototype runtime (it loads React from a CDN).
Open any `.dc.html` file in a browser to click through it. Nothing in
`reference/` is imported by the app.

The design archive also contained thirteen pasted mood-board screenshots of
other products. They are inspiration only and are not committed.

## How to use this folder

- [tokens.md](tokens.md) — every colour, radius, shadow, size. Components use
  these through `packages/shared/ui/tokens.css`; no raw hex in components.
- [screens.md](screens.md) — one section per screen and state, with the
  components each one needs.
- [coding-notes.md](coding-notes.md) — behaviour the prototype encodes
  (paths, branch names, autosave timing, status names) and where the build
  deliberately differs.
- `parity.md` (written during the parity sweep) — per-screen match status.

## What the prototype simulates

Agent output, git, the terminal and uploads are canned, and nothing survives
a reload. The real app replaces each of those with the runner.

## Known-outdated copy

The Home page and the Auth page describe an earlier flow ("approve a spec
line by line", sign-in links, tags). The layout and styling are current; the
copy is rewritten for the current product in the app.
