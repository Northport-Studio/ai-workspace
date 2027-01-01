# Icons

## The sprite

- One file: `assets/icons/icons.svg`, 340 `<symbol>`s with ids `i-<name>`, Lucide shapes on a 24 x 24 viewBox,
  `fill="none" stroke="currentColor"`, round caps and joins.
- Every platform uses this sprite (see `platforms.md`); web pages reference it with `<use href>`.
- The names are listed once each in `assets/icons/names.json` (`names`, export `@yard/pane/icons/names.json`).
  `assets/icons/icons.test.ts` checks that every id is unique and that `names.json` matches the sprite.
  There is no `more-horizontal`; use `ellipsis`.

```html
<svg class="p-i" aria-hidden="true"><use href="../../assets/icons/icons.svg#i-circle-dot"/></svg>
```

## Sizes and stroke

| Size | Class | JSON `iconSize` | Stroke (`iconStroke`) | Use |
|---|---|---|---|---|
| xs | `.p-i.xs` | 12 | 2 | Chip remove, tool calls, tiny meta |
| sm | `.p-i.sm` | 14 | 1.75 | Dense rows, menu checks |
| md | `.p-i` | 16 | 1.75 | Default: buttons, rows, menus |
| lg | `.p-i.lg` | 20 | 1.6 | Phone top bar, large buttons |
| xl | `.p-i.xl` | 32 | 1.4 | Empty states |

The stroke thins as the icon grows so it keeps the weight of the text next to it. Colour is always `currentColor`;
`.p-i.spin` rotates, and only `loader-circle` spins.

## Icon language (fixed)

Always these icons for these meanings, on every platform.

| Meaning | Icon | Colour |
|---|---|---|
| Delete | `trash-2` | danger |
| Warning | `triangle-alert` | warning |
| Success, passed | `circle-check` | success |
| Info | `info` | info |
| Blocking error | `octagon-alert` | danger |
| Failed (test, run, step) | `circle-x` | danger |
| Field error | `circle-alert` | danger |
| Running | `loader-circle` with `.spin` | accent |
| Waiting, pending | `circle-dashed` | `--text-3` |
| Item (issue) | `circle-dot` | `--o-issue` |
| Doc | `file-text` | `--o-doc` |
| File | `file-image`, `file-code`, `file` | `--o-file` |
| Message | `message-square` | `--o-message` |
| Prototype | `frame` | `--o-prototype` |
| Person | `user` | `--o-person` |
| Run | `activity` | `--o-run` |
| Test | `flask-conical` | `--o-test` |
| Automation (flow) | `workflow` | `--o-message` |
| Agent activity | `sparkles` | - |
| Agent identity | none: the named mark `.p-avatar.agent.ag-<key>` (Cl Cx Gk Cu) | agent colour |
| Run location | `laptop` (local), `server` (remote), `globe` (web) | dot by `data-loc` |
| Attach | `paperclip` | - |
| More actions | `ellipsis` | - |

Shape alone identifies each tone, so colour-blind users lose nothing.

## Adding a symbol

1. Take the Lucide shape (24 x 24, stroke only).
2. Append a `<symbol id="i-<name>" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round"
   stroke-linejoin="round">...</symbol>` at the end of `assets/icons/icons.svg`.
3. Never rename or remove a symbol, and never inline the sprite in a page.
4. Append the name to `names` in `assets/icons/names.json`.
5. If it carries a meaning, add it to the table above.

## Yard names

Yard's own icon set (`packages/shared/ui/icons.ts`, 118 names) maps onto the sprite. Names that are the same in
both are not listed. `names.json` keeps this map as `yard`.

| Yard | Sprite | Yard | Sprite |
|---|---|---|---|
| `close` | `x` | `gear` | `settings` |
| `terminal` | `square-terminal` | `branch` | `git-branch` |
| `expand` | `maximize-2` | `minimize` | `minimize-2` |
| `maximize` | `window-maximize` (Yard-drawn) | `restore` | `window-restore` (Yard-drawn) |
| `steer` | `corner-down-right` | `stop` | `square` |
| `logout` | `log-out` | `refresh` | `refresh-cw` |
| `note` | `sticky-note` | `dots` | `ellipsis` |
| `columns` | `columns-2` | `rows` | `rows-2` |
| `undo` | `undo-2` | `redo` | `redo-2` |
| `grid` | `layout-grid` | `grip` | `grip-vertical` |
| `pointer` | `mouse-pointer-2` | `broom` | `layout-dashboard` |
| `sliders` | `sliders-horizontal` | `issue` | `circle-dot` |
| `commit` | `git-commit-horizontal` | `alert` | `circle-alert` |
| `at` | `at-sign` | `chat` | `message-square` |
| `check-circle` | `circle-check` | `x-circle` | `circle-x` |
| `loader` | `loader-circle` | `board` | `frame` |
| `pull-request` | `git-pull-request` | `merge` | `git-merge` |
| `external` | `external-link` | `repo` | `book-marked` |
| `comment` | `message-circle` | `help` | `circle-help` |
| `question` | `message-circle-question` | `warning` | `triangle-alert` |
| `feedback` | `message-square-text` | `trash` | `trash-2` |

Added in 0.2 for Yard: `target`, `message-square-text`, `megaphone`, `rows-2`, `github`, `book-marked`, `sheet`,
`dot`, `ticket`, `tablet` (Lucide, ISC) and `window-maximize`, `window-restore` (Yard's window buttons).

## The `{i:name}` shorthand

In CSS comments and in `markup.md`, `{i:name}` stands for a full icon:

```
{i:file-text}  =  <svg class="p-i" aria-hidden="true"><use href=".../icons.svg#i-file-text"/></svg>
```

It keeps markup examples short (see the comments in `web/css/components/objects.css`, `storage.css` and
`web/css/patterns/data.css`). It is documentation only; nothing expands it at runtime.
