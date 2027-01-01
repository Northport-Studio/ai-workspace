# AGENTS.md

Rules for any agent (or person) that changes this repository.

## Hard rules

- ASCII only. Every tracked text file (code, CSS, SVG, Markdown, JSON, commit messages) uses ASCII
  characters only: no em dashes, middle dots, arrows, ellipsis characters, curly quotes, Unicode symbols
  or emoji. Write `-`, `->`, `...`, `'`, `"`, `Cmd+K`. Check before committing:
  `LC_ALL=C grep -rnP '[^\x00-\x7F]' --exclude-dir=node_modules --exclude-dir=.git --exclude='*.woff2' .`
  must print nothing.
- Reuse existing components. Before writing a new class or component, look in `web/css/` and
  `docs/component-api.md`. Extend an existing one with a modifier instead of adding a parallel one.
- Comments only for constraints the code cannot express (why a value is fixed, an ordering rule, a
  platform quirk). No comments that restate the code.
- Commit messages are short and plain (one line, no type prefix). No agent or tool attribution anywhere:
  not in commits, not in files, not in pull requests.

## Design rules (do not break)

- No uppercase text and no letter-spaced labels. Sentence case everywhere.
- Corners: 0, 2, 3 or 5 px. Never more than 5 px. No pill shapes except status dots and avatars.
- Font weights 400, 500, 600 only. Fonts: Geist and Geist Mono.
- Dense: 28 px rows and controls on desktop, 48 px list rows and 36 px controls on phones.
- Selection is solid accent blue with white text when the list has focus, soft blue when it does not.
  Hover is neutral grey, never blue.
- Hairlines only where they separate meaning. Shadows only on things that float (menus, dialogs, toasts).
- Every colour comes from a token. Light and dark are both required for anything new.
- Icons: the sprite in `assets/icons/icons.svg` (Lucide shapes, 1.75 stroke). Append symbols, never rename
  or remove one. The icon for a meaning is fixed: see `docs/icons.md`.
- Agents are named models (Claude, Codex, Grok, Cursor), each with its own mark and colour, and a person can
  have several accounts of one model. Never draw a generic "Yard agent".
- Moving an item by hand never starts an agent. Work starts only from an explicit Start work button.
- Yard object files use `.ydoc` `.yproto` `.item` `.flow`. Never `.doc` (Word) or `.proto` (Protocol Buffers).

## Layout of the repository

| Path | What |
|---|---|
| `tokens/tokens.json` | Source of truth for every value. `tokens/index.ts` re-exports it typed. |
| `web/pane.css` | Web entry. Imports `web/css/` layers in order: tokens, base, components, layout, patterns. |
| `web/pane.js` | Vanilla behaviour for static HTML (menus, selection, dialogs), driven by data attributes. |
| `assets/` | Fonts, icon sprite, logo. Shared by every platform. |
| `docs/` | Principles, foundations, components, patterns, decisions. |
| `examples/html` | Static pages using `web/pane.css` and `web/pane.js`. |
| `examples/react` | React 18 + Vite + TypeScript. |
| `examples/svelte` | Svelte 5 (runes) + Vite + TypeScript. |
| `examples/react-native` | Expo + React Native + TypeScript. |

## When you change something

1. Change the token or the CSS layer first, then every example that shows it.
2. Keep `tokens/tokens.json` and `web/css/tokens.css` in step (same names, same values).
3. Keep `docs/component-api.md` the single contract: the three framework examples expose the same props.
4. Run the checks of each example you touched (`npm run check` and `npm run build` inside it) and the
   ASCII check above.
