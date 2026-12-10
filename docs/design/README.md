# Design

Yard is a calm power tool, in **Lichen and stone**: a flat granite frame
(the top bar, the sidebar, the footer bar, the public page's hero band, the
sign-in backdrop, the docs header) around a light, green-tinted working
surface, with one bright lichen accent. The work stays the brightest thing on
screen. Hierarchy comes from type size and space, not from decoration.

This folder is the visual contract for `apps/web` and `packages/shared/ui`.

| File | What it holds |
| --- | --- |
| [tokens.md](tokens.md) | Fonts, the type scale, colours, radii, the shadow, spacing and themes. Components use them through `packages/shared/ui/tokens.css`. |
| [screens.md](screens.md) | One section per screen: its layout, states and the components it is made of. |
| [coding-notes.md](coding-notes.md) | Behaviour the screens encode (paths, names, timing) and where the build deliberately differs. |

`/design-system` is a component viewer: pick a component in the tree, see one
live instance and change its props from the controls panel. See
[Stories](#stories) for how to add one. `bun run check:catalog` keeps it
complete, the browser test `e2e/overlays.test.ts` keeps it free of dialogs
that open on their own, and `bun run check:tokens` keeps components on the
tokens.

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

1. **Lichen is a fill with dark text on it**: the one primary button per
   view, the current place in navigation (sidebar, settings tabs, the docs
   list). Never on more than one button in a view. (The logo's lawn stripe
   is lichen too, but that is the brand, below, not the accent.)
2. **Never lichen text or lichen lines on white** (1.5:1). On light surfaces
   accent text, links, the selected tab's underline, selection outlines,
   toggles and the focus ring are olive (`--accent-text`, `#4F630C`). On
   stone they are lichen itself.
3. **The frame is stone, the work is light.** The board, chat and dialogs
   stay the brightest thing on screen; a menu or dialog opened from the frame
   is light work again.
4. **No lichen in charts, statuses or tags** (one "New" tag at most). Status
   has its own colours: green running or done, yellow waiting or needs
   input, red failed or conflict, blue info. Status is never shown by colour
   alone: it always has a word, and often an icon.
5. **12px panels around 6px controls, flat**; one shadow, for things that
   float.
6. **No gradients, glows or stone textures**: granite is a flat colour. The
   brand's stripes (below) are flat bands with hard edges, not a gradient.
7. **Hierarchy from size and space.** No eyebrows, no all caps, no mono for
   labels. Mono is for code, paths, hashes, branches and terminal output.
8. **One look for chrome.** Flat surfaces separated by a 1px border. One
   shadow, only on overlays (menus, dialogs, the palette, the floating chat,
   the Start work composer and the work composer over a canvas). Inside a menu,
   items are filled tiles, not bordered boxes. Nothing marks state with a
   coloured stripe on one side. Radii: 6px for controls, 12px for panels and
   dialogs.
9. **Labels over icons.** Main actions show text. An icon-only button is
   allowed in dense toolbars only; it has an accessible name, a tooltip with
   its shortcut, and is at least 32px (24px inline in a row).
10. **Plain copy.** Buttons start with a verb ("Write spec", "Start work",
   "Push branch"). Sentence case everywhere. An empty value reads "None".
11. **Motion only when it means something.** Hover, press and select change
   colour only, over 140ms. Menus, popovers, the bulk bar and toasts fade in
   and rise 4px over 120ms and leave at once; nothing else enters with an
   animation. No hover lift or pulse; a running state is a still icon with
   text. Everything is off under `prefers-reduced-motion`.
12. **States look the same everywhere** ([tokens.md](tokens.md#states)).
   Pressed is a fill step with a stronger edge (the main button a lichen step
   with a dark edge, never a shadow). Disabled is the control's own shape and
   colour at half strength, never a hover fill; a disabled main button loses
   its colour (a flat neutral fill), and the reason sits beside it.

## Accessibility

- Body text is 16px in the app and 18px for reading (docs, marketing, the
  spec). Nothing is smaller than 14px. The root stays at 100% so browser
  zoom and font settings work; Appearance → Text size → Large scales it to
  112.5%.
- Text meets WCAG 2.2 AA: 4.5:1 for text, muted text included, in both
  themes and on stone (the checked pairs are in [tokens.md](tokens.md)). There is no fainter text colour than `text-fg-muted`.
- Controls follow one height scale ([tokens.md](tokens.md#heights)): 24px
  inline in a row, 32px in bars, lists and menus, 36px for the composer row
  and page actions (the main button included), 40px list rows, and 44px only
  for a phone's thumb bars. No target is under 24px.
- A button that opens a menu says so (`aria-haspopup`, `aria-expanded`).
- A checkbox has 4px corners, so it never reads as a radio.
- Everything is reachable by keyboard, and focus is always visible: a 2px
  ring, 2px away from the element: olive on light, lichen on stone and in
  dark (at least 3:1 everywhere).
- Dialogs trap focus, close on Escape and are named by their title. Menus
  open on click, Enter or Space (never on hover), move with the arrow keys
  and return focus to their trigger.
- The floating chat never covers the focused element or the work composer
  on a board.

## Brand: Backyard '86

The logo and its trim look like a late-80s corporate mark, drawn for a
backyard: flat screen-print colour, no chrome, no neon, no grid.

- **The mark** ([`logo-art.ts`](../../packages/shared/ui/logo-art.ts)): a
  dusk-blue tile with a setting sun cut by stripes that widen as it sets,
  a picket-fence silhouette on the horizon, and a lawn mown in three stripes
  (lichen, turf, pine). Under 32px the fence is left out.
- **The wordmark**: YARD in heavy, extended, hand-drawn capitals, slanted
  10°, with softened corners and a hard tomato shadow offset down and right.
  Cream on stone and in dark, ink on light (`--logo-word`, `--logo-drop`).
- **The palette** (`--brand-*`, [tokens.md](tokens.md#brand)): sun, orange,
  tomato, lichen, turf, pine, cream, ink, dusk. The same in every theme.
- **Where it goes**: the logo, the landing hero's horizon (a large striped
  sun setting behind lawn stripes), the six-band `.brand-stripes` trim along
  the top of the footer, the icons and the share card. Nowhere in the
  product's work surfaces: buttons, statuses, charts and tags keep their own
  colours.
- **Files**: master SVGs for print and partners in [brand/](brand/) (mark,
  small mark, one-colour mark, wordmarks, lockups). They, the favicons and
  the share card are generated by `bun apps/web/scripts/brand.ts`; edit
  `logo-art.ts`, never the outputs.
- **Do not** add gradients, chrome, glow, a perspective grid or a neon
  outline to it, recolour the sun, set YARD in a font, or put the wordmark
  without its shadow on a coloured ground.

## Do not

These are the tells of a generated interface. None of them ship.

- Purple or indigo accents, gradients, glows, blur, grain or grid backdrops.
- Geist, Inter, Space Grotesk or Instrument Serif.
- Pills or mono caps eyebrows above headings; labels typed in capitals.
- Grids of identical icon cards; numbered 01–04 step rows; stat banners.
- Sparkle icons or "AI" badges.
- The same soft shadow on every card, hover lift, fade-up on scroll, pulse.
- Arrows on buttons ("Create spec →"), "A · B · C" meta lines, spaced em
  dashes, slogans.
- A coloured stripe on one side of a card or row to mark state.
- Fake product moments: presence cursors, placeholder videos.
- Light grey small text.
