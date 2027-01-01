# HTML examples

Static pages built only from `web/pane.css` and `web/pane.js`. No build step, no dependencies. Open
`index.html` for the list of pages.

## What each page links

| Asset | Path from a page |
|---|---|
| Styles (tokens, fonts, every component) | `../../web/pane.css` |
| Behaviour (menus, selection, dialogs, toasts) | `../../web/pane.js`, last thing in `<body>` |
| Icons | `../../assets/icons/icons.svg#i-<name>` inside `<svg class="p-i"><use href="..."/></svg>` |
| Logo | `../../assets/logo/yard-mark.svg` (options A-D and pixel in `../../assets/logo/options/`) |

`pane.css` loads the Geist fonts itself; do not link them again. `pane.js` finds the sprite from its own
path, so icons it injects resolve too.

## Pages

| Page | Shows |
|---|---|
| `index.html` | Links to every page |
| `foundations.html` | Colour (light and dark), type, space, radius, elevation, icon language, rows, phone shell |
| `logo-marks.html` | Mark E in use, options A-D and pixel for reference |
| `components-actions.html` | Buttons and states, split, segmented, toolbars, Start work, Ask |
| `components-menus.html` | Menubar, cascading menus, context menu, palette, model picker |
| `components-inputs.html` | Fields, select, combobox, choices, inline edit, search tokens, compact form |
| `components-collections.html` | Lists, focus and selection, multi-select with bulk bar, table, tree |
| `components-feedback.html` | Alerts, destructive dialog, empty states, toasts, badges, loading |
| `components-objects.html` | Chips, previews, drag to link, comments, run card, run location |
| `components-dark.html` | The same components in the dark theme |
| `inbox.html` | App shell: rail, sidebar, list, detail, chat in the item |
| `issues-board.html` | Board with agent lanes, Start work, a card moved by hand |
| `docs.html` | A `.ydoc` with comments, linked chips and the doc menu |
| `files.html` | Files with sync roles, the hidden `.yard` folder and an inspector |
| `settings.html` | Org settings, agent accounts, projects, run defaults |
| `site-home.html` | Marketing site home with the product shot |
| `inbox-phone.html` | Phone shell (390 x 844) with the new message sheet |

## Viewing

The sprite is referenced with an external `<use href>`, which some browsers block on `file://`. Serve the
repository root and open the pages over http, for example:

```sh
npx serve .            # from the repository root
# then open http://localhost:3000/examples/html/
```

Screenshots are 1440 x 900 (the phone page 390 x 844). Static states (hover, focus, open menus) are forced
with `data-force`, `is-*` classes and `data-open`; see `docs/states.md` and `docs/markup.md`.

## Rules

- Use the `pane.css` classes as they are. A page's own `<style>` is for its layout (grids, widths) and
  uses tokens; a new component belongs in `web/css/`, not in a page.
- `pk-*` classes lay out the component sheets only. Do not use them on screen pages.
- Sample data: Northport Studio with projects Yard, Shed and Ferry; people Ada Lind, Mo Berg and Ines Ruiz;
  agent accounts such as Claude - Team Max and Codex - Team. No real names or addresses.
- ASCII only, sentence case, no uppercase labels.
