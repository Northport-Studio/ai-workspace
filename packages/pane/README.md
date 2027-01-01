# Pane

Pane is the design system for Yard: one agentic, local-first app built from linked objects (items, docs,
prototypes, files, automations, chat) under an org and its projects, for desktop and phone, plus its
marketing site.

The idea: the plain, explicit rules of classic desktop UIs (solid selection, menus that look like menus,
dense rows, clear title and status bars), rebuilt soft. Hairlines only where they mean something, 3 px
corners, low shadows only for things that float, Geist type, no uppercase.

## What is here

| Path | What |
|---|---|
| [tokens/](tokens) | `tokens.json`, the source of every value, and `index.ts` (typed, for JS and React Native) |
| [web/](web) | `pane.css` (entry), `css/` layers, `pane.js` behaviour for static HTML, `fonts.css` |
| [assets/](assets) | Geist fonts, the icon sprite, the Yard mark and its earlier options |
| [docs/](docs) | Principles, foundations, components, patterns, decisions |
| [examples/html](examples/html) | Static pages: foundations, every component sheet, sample app pages |
| [examples/react](examples/react) | React + Vite + TypeScript: components, gallery, inbox, board, settings |
| [examples/svelte](examples/svelte) | Svelte 5 (runes) + Vite: the same components and pages |
| [examples/react-native](examples/react-native) | Expo: the same components for phones |
| [AGENTS.md](AGENTS.md) | Rules for anyone changing this repository |

## Use it

Web, any framework:

```html
<link rel="stylesheet" href="web/pane.css">
<svg class="p-i"><use href="assets/icons/icons.svg#i-circle-dot"/></svg>
<button class="p-btn primary">Start work</button>
```

Static pages add `<script src="web/pane.js"></script>` for menus, selection and dialogs. React and Svelte
apps import `web/pane.css` and keep behaviour in their own state.

React Native:

```ts
import { palette, space, radius, text } from '../../tokens';
const c = palette('light');
```

## Read first

- [docs/principles.md](docs/principles.md) - what Pane is and its rules
- [docs/component-api.md](docs/component-api.md) - the one component contract for every platform
- [docs/markup.md](docs/markup.md) - every web class and its markup
- [docs/patterns.md](docs/patterns.md) - Yard patterns: hierarchy, bundles, Ask, Start work, accounts
- [docs/decisions.md](docs/decisions.md) - every decision and why

## Run the examples

```sh
cd examples/react && npm install && npm run dev
cd examples/svelte && npm install && npm run dev
cd examples/react-native && npm install && npm run start
```

Open `examples/html/index.html` in a browser for the static pages.
