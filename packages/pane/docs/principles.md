# Principles

Pane is the design system for the Yard rebuild and for the connected workspace that grows out of it: one app, many
views over shared objects (items, docs, files, messages, prototypes, runs), organised as org -> projects -> objects.
It is built for one owner and their team first, so it optimises for daily, dense, expert use over first-run
impressions. See [product-vision.md](product-vision.md) for the product and [decisions.md](decisions.md) for what is
decided.

## What Pane is for

- **One shell for every app.** Rail, sidebar, main area, agent panel and status bar. A new app plugs into the shell
  instead of inventing its own frame ([layout.md](layout.md)).
- **Linked objects.** Every object has one chip, one hover preview, one drag source and one drop target, the same in
  every app ([patterns.md](patterns.md)).
- **Agents inside the work.** Runs, chat, tests and prototypes show up next to the object they belong to, not only in
  a chat page. Agents are named models with their own marks; there is no generic house agent.
- **Where things run is visible.** Local, remote or web is always shown, and can be changed in place.
- **Desktop and phone.** Every pattern has a phone form; the phone shell is part of the system, not a later port.
- **Marketing pages** use the same base with room for variation (custom heroes, mega menus).

## The ideas

1. **Old-desktop clarity, made soft.** Take the rules of classic desktop UI (fixed frames, status bars, solid
   selection, right-aligned shortcuts, explicit default buttons, disable instead of hide) and render them with warm
   neutrals, soft shadows and small corners. Take the rules, not the pixels.
2. **Dense, not cramped.** Density comes from row height and padding, not from small text: 28px rows and controls on
   desktop at 13-14px text; 48px list rows and 36px controls on phones ([layout.md](layout.md),
   [typography.md](typography.md)).
3. **Surface steps over borders.** Planes of different lightness separate regions. Hairlines appear only where they
   separate meaning; shadows only on things that float ([shape.md](shape.md)).
4. **One accent, used for action and selection.** Solid accent with white text in the focused list, soft accent
   elsewhere, neutral grey for hover ([color.md](color.md)).
5. **Meaning is fixed.** One icon, one colour and one word per meaning (danger, warning, success, info, each object
   type). Shape alone identifies each one ([icons.md](icons.md)).
6. **Nothing moves the layout.** States change colour and shadow, never size or weight ([states.md](states.md)).
7. **Explicit over automatic.** Moving a card by hand is only a status change; work starts only from Start work.
   Deleting names the thing being deleted.
8. **Everything is a file.** Yard objects are typed folders (.ydoc, .yproto, .item, .flow) in the project's hidden
   `.yard/` folder, in open formats, with a Raw view.
9. **Tokens first.** Every value lives in `tokens/tokens.json`; CSS, React, Svelte and React Native read the same
   names ([platforms.md](platforms.md)).

## Do and do not

| Do | Do not |
|---|---|
| Sentence case for every label, button, menu and heading | Uppercase text or letter-spaced eyebrows |
| Corners from the radius tokens (0, 2, 3, 5px) | Pills (except status dots and avatars) or corners over 5px |
| Weights 400, 500, 600 | 700 or heavier anywhere in the UI |
| Geist for UI, Geist Mono for ids, code and shortcuts | Other faces in product UI |
| Solid accent selection in the focused list, soft elsewhere | Blue hover, or two solid selections on one screen |
| Hairlines between panes and where groups sit side by side | A border on every card |
| Shadows on menus, popovers, dialogs, toasts, drag ghosts | Decorative shadows or glows on static cards |
| Disable a command that does not apply, with a reason in the tooltip | Hide it, or show actions only on hover with no keyboard path |
| Tabular numerals for counts, times and sizes | Proportional digits in columns |
| Name the agent and the account (Claude - Team Max) | A generic agent mark or "the AI" |
| Show where a run happens (Local - ada-mbp, Remote - box-eu-2, Web) | Run things in an unnamed place |
| Name the object in a delete dialog ("Delete YARD-142") | "Are you sure?" |
| Take every value from a token, light and dark | Hard-code a colour or ship light only |
| ASCII in every file: `-`, `->`, `...`, `Cmd+K` | Em dashes, arrows, middle dots, curly quotes, emoji |
