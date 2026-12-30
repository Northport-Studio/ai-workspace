# Design

Yard is drawn in **Pane**, its design system: one shell for every app (rail, sidebar, main area, agent panel,
status bar), dense rows at a 13px base, warm neutral planes told apart by surface steps rather than borders, one
blue accent for action and selection, and small 2, 3 and 5px corners. The work stays the brightest thing on
screen. Pane replaces the earlier "Lichen and stone" look (granite frame, lichen accent, Backyard '86 trim); none
of that ships any more.

Pane lives in the repository as the workspace package `@yard/pane` ([`packages/pane`](../../packages/pane)). Its
own docs are the reference for every rule; this folder says how Yard uses them.

| File | What it holds |
| --- | --- |
| [tokens.md](tokens.md) | Where the values come from (`@yard/pane`), the 13px type scale, and the bridge from Yard's older Tailwind names. |
| [screens.md](screens.md) | Each Pane prototype screen id and the route that builds it, the route contract and places, the shell, the journeys, then the states and parts of each screen. |
| [coding-notes.md](coding-notes.md) | How to write a component: `.p-*` classes, the settings components, view slots, and behaviour the screens encode. |
| [brand/](brand/) | The logo (decision D-54) as master SVGs. |

| Pane doc | Read it for |
| --- | --- |
| [principles.md](../../packages/pane/docs/principles.md) | The ideas and the do / do not table |
| [layout.md](../../packages/pane/docs/layout.md) | The shell, rows, sizes and breakpoints |
| [typography.md](../../packages/pane/docs/typography.md) | Faces, the scale, the comfortable scale |
| [color.md](../../packages/pane/docs/color.md) / [shape.md](../../packages/pane/docs/shape.md) | Colour roles, surfaces, radii and shadows |
| [states.md](../../packages/pane/docs/states.md) / [motion.md](../../packages/pane/docs/motion.md) | Hover, press, selected, disabled, focus; timing |
| [components.md](../../packages/pane/docs/components.md) / [markup.md](../../packages/pane/docs/markup.md) | Every `.p-*` component and the markup it expects |
| [patterns.md](../../packages/pane/docs/patterns.md) | Object chips, hover previews, drag and drop, settings, run cards |
| [icons.md](../../packages/pane/docs/icons.md) | The Lucide sprite and the one-icon-per-meaning table |
| [logo.md](../../packages/pane/docs/logo.md) | The mark, its sizes and what not to do with it |
| [decisions.md](../../packages/pane/docs/decisions.md) | Every D-nn decision and its state |

`/design-system` is a component viewer: pick a component in the tree, see one live instance and change its props
from the controls panel. See [Stories](#stories) for how to add one. `bun run check:catalog` keeps it complete, the
browser test `e2e/overlays.test.ts` keeps it free of dialogs that open on their own, `bun run check:tokens` keeps
components on the tokens, `bun run check:pane` keeps the list of files still on the old names
(`scripts/pane-baseline.txt`) shrinking, and `bun run check:stateless` keeps shared components free of their own
state.

The catalog's Hierarchy sheet draws the org → scope → app → object hierarchy from the live `PLACES` list
(`apps/web/src/lib/shell/places.ts`), and `e2e/shell.test.ts` walks the shell's journeys (see
[screens.md](screens.md#journeys)).

## Stories

A story is one component plus the props a person can change. It lives in
`apps/web/src/lib/catalog/stories/*.story.ts` and is collected by
`import.meta.glob`, so there is no registry to edit. The shape follows
Storybook's CSF (`args`, `argTypes`, named presets).

```ts
export default [
  defineStory({
    component: "Button",            // the name exported from packages/shared/ui; also ?c=
    title: "Button",
    section: "primitives",          // a registry.ts section id
    render: ButtonStory,            // a Svelte component that receives args as props
    argTypes: {
      text: { control: "text", label: "Label" },
      variant: { control: "select", options: ["primary", "secondary", "ghost", "danger"] },
      loading: { control: "boolean" },
      open: { control: "action", target: "open" },   // overlays open from a control
    },
    args: { text: "Start work", variant: "secondary", loading: false, open: false },
    presets: { Loading: { variant: "primary", loading: true } },  // "All states" tab
  }),
];
```

- Controls: `select`, `boolean`, `text`, `number`, `range`, `icon`, `action`.
- `render` is the component itself when it takes plain props (`Status`,
  `Spinner`), or a small wrapper in `stories/*.svelte` when it needs a
  snippet, a list or an overlay.
- An overlay story takes an `open` arg driven by an `action` control and
  starts closed. Nothing may be open on load; `e2e/overlays.test.ts` fails when it is.
- The viewer keeps the picked component and its args in the URL:
  `/design-system?c=Button&variant=danger&size=sm&theme=dark&vp=phone&bg=paper&tab=states`.
  `?section=<id>` still shows one whole section (used by `bun run capture`).
- A component without a story is listed in the tree and rendered as its
  section's `<Demo name="…">`, filtered to that one demo and to the chosen
  theme. Converting one means adding a story and deleting the demo.
- `bun run check:catalog` accepts a story or a `<Demo>` as coverage; every
  exported component must have a `covers` entry.


## Principles

Pane's [principles.md](../../packages/pane/docs/principles.md) is the full list; these are the ones a Yard screen
gets wrong most often.

1. **One shell.** A page plugs into the shell (`.p-shell`: rail, sidebar, main, agent panel, status bar). It does
   not draw its own frame, top bar or side navigation.
2. **Dense, not cramped.** 28px rows and controls on desktop at 13px text (`--text-md`), 48px rows and 36px
   controls on a phone. Density comes from row height and padding, never from text under 11px.
3. **Surface steps over borders.** `--bg`, `--panel`, `--sunken` and `--raised` separate regions; a hairline
   (`--line`) only where it separates meaning; a shadow only on what floats (menus, popovers, dialogs, toasts,
   drag ghosts).
4. **One accent.** `--accent` is for the one default action and the selection: solid in the focused list, soft
   (`--accent-soft`) elsewhere. Hover is neutral grey (`--hover`), never blue.
5. **Meaning is fixed.** Danger, warning, success and info each have one icon, one colour and one word. Status is
   never colour alone (`Status`, `.p-status` with a label).
6. **Nothing moves the layout.** States change colour and shadow, never size or weight.
7. **Disable with a reason, do not hide.** A command that does not apply is disabled and says why in its tooltip
   (Save changes: "Fix the org URL first").
8. **Explicit over automatic.** Work starts only from Start work; deleting names the thing being deleted, in a
   danger zone at the foot of its settings.
9. **Sentence case, plain words.** Buttons start with a verb. No caps eyebrows, no letter spacing, weights 400, 500
   and 600 only.

## Accessibility

- The base is 13px (`--text-md`) for dense UI; docs and the site read at 15px and up. Nothing is under 11px
  (`--text-xs`, status bar small print and shortcuts only). The root stays at 100% so browser zoom works, and
  Appearance's text size sets Pane's `data-scale="comfortable"` (every size one step up, rows 2px taller).
- Text meets WCAG 2.2 AA (4.5:1) in light and dark, `--text-3` included; `bun run scripts/pane.ts verify` and
  Pane's own token checks hold the pairs.
- No target is under 24px; phone bars use `--row-touch` (44px).
- Focus is always visible: Pane's ring (`--focus`, drawn by the `focus-ring` utility in Yard).
- A button that opens a menu says so (`aria-haspopup`, `aria-expanded`); menus open on click, Enter or Space,
  move with the arrow keys and return focus to their trigger. Dialogs trap focus, close on Escape and are named
  by their title.
- `data-font="atkinson"` and `data-font="opendyslexic"` swap the interface font for reading support.
- Everything is off under `prefers-reduced-motion`.

## Brand: the Yard mark (D-54)

The mark is Pane's: a teal tile with a flat sun in three bands (sun, orange, tomato) behind a light picket fence,
and three grass bands at the bottom. It is the same file on light and dark. The source is
[`packages/pane/assets/logo/yard-mark.svg`](../../packages/pane/assets/logo/yard-mark.svg); the sizes and rules
are in Pane's [logo.md](../../packages/pane/docs/logo.md).

- **The wordmark** is "Yard" in Geist 600, sentence case, 10px after the mark.
- **Files**: [brand/](brand/) has the mark at 64 and 16, the wordmark for light and dark grounds and the two
  lockups. They are copied from Pane's mark; change the mark in `packages/pane`, then copy it here.
- The desktop app's icons are generated from the same mark (`apps/desktop/src-tauri/icons/`).
- **Do not** recolour, outline, stretch, rotate or shadow the mark, put it on a busy photo, or make an inverted or
  one-colour version. Its colours are brand colours used only inside the mark, never tokens for UI.

## Do not

These are the tells of a generated interface, and Pane's do-not list. None of them ship.

- Gradients, glows, blur, grain or grid backdrops; a soft shadow on every card; hover lift, fade-up on scroll,
  pulse.
- Faces other than Geist and Geist Mono in product UI (the reading-support fonts excepted).
- Pills (status dots and avatars excepted), corners over 5px, weights over 600.
- Caps or letter-spaced eyebrows above headings; labels typed in capitals.
- Grids of identical icon cards; numbered step rows; stat banners.
- Sparkle icons, "AI" badges, a generic agent mark: name the agent and the account.
- Arrows on buttons, spaced em dashes, slogans.
- A coloured stripe on one side of a card or row to mark state.
- Raw hex, raw px text sizes, or icons outside Pane's sprite in a component.
