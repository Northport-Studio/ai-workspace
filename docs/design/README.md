# Design

Yard is a calm power tool. The interface stays neutral and quiet so the
work on it stands out: one orange accent for the primary action, the current
place and focus, status colours for status, and everything else in greys.
Hierarchy comes from type size and space, not from decoration.

This folder is the visual contract for `apps/web` and `packages/shared/ui`.

| File | What it holds |
| --- | --- |
| [tokens.md](tokens.md) | Fonts, the type scale, colours, radii, the shadow, spacing and themes. Components use them through `packages/shared/ui/tokens.css`. |
| [screens.md](screens.md) | One section per screen: its layout, states and the components it is made of. |
| [coding-notes.md](coding-notes.md) | Behaviour the screens encode (paths, names, timing) and where the build deliberately differs. |

`/design-system` shows every shared component in light and dark, side by
side. `bun run check:catalog` keeps it complete and `bun run check:tokens`
keeps components on the tokens.

## Principles

1. **Neutral first, one orange accent.** The accent marks the one primary
   button per view, the current item in navigation and tabs, links in
   running text, the focus ring and the logo. Never a background wash, a
   gradient or a glow, and never on more than one button in a view. Status
   has its own colours: green running or done, yellow waiting or needs
   input, red failed or conflict, blue info. Status is never shown by colour
   alone: it always has a word, and often an icon.
2. **Hierarchy from size and space.** No eyebrows, no all caps, no mono for
   labels. Mono is for code, paths, hashes, branches and terminal output.
3. **One look for chrome.** Flat surfaces separated by a 1px border. One
   shadow, only on overlays (menus, dialogs, the palette, the floating chat,
   the projects panel over the board, the selection bar). Inside a menu,
   items are filled tiles, not bordered boxes. Nothing marks state with a
   coloured stripe on one side. Radii: 6px for controls, 10px for panels and
   dialogs.
4. **Labels over icons.** Main actions show text. An icon-only button is
   allowed in dense toolbars only; it has an accessible name, a tooltip with
   its shortcut, and is at least 32px (24px inline in a row).
5. **Plain copy.** Buttons start with a verb ("Write spec", "Start work",
   "Push branch"). Sentence case everywhere. An empty value reads "None".
6. **Motion only when it means something.** 120 to 160ms colour and opacity
   transitions on controls. No entrance animation, hover lift or pulse; a
   running state is a still icon with text. Everything is off under
   `prefers-reduced-motion`.

## Accessibility

- Body text is 16px in the app and 18px for reading (docs, marketing, the
  spec). Nothing is smaller than 14px. The root stays at 100% so browser
  zoom and font settings work; Appearance → Text size → Large scales it to
  112.5%.
- Text meets WCAG 2.2 AA: 4.5:1 for text, muted text included, in both
  themes. There is no fainter text colour than `text-fg-muted`.
- Primary actions are 44px tall; every other target is at least 24px.
- Everything is reachable by keyboard, and focus is always visible: a 2px
  ring in the accent, 2px away from the element.
- Dialogs trap focus, close on Escape and are named by their title. Menus
  open on click, Enter or Space (never on hover), move with the arrow keys
  and return focus to their trigger.
- The floating chat never covers the focused element or the selection bar.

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
