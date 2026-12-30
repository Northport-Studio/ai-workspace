# Platforms

One set of tokens, one component contract, four ways to render it. The contract is
[component-api.md](component-api.md): the same component names, prop names and values on every platform.

| Platform | Tokens come from | Styles come from | Icons | Example |
|---|---|---|---|---|
| Web (static HTML) | `web/css/tokens.css` (custom properties) | `web/pane.css` + `web/pane.js` | `assets/icons/icons.svg` sprite | `examples/html` |
| React | `web/css/tokens.css` through `web/pane.css`; `tokens/index.ts` for values in code | `web/pane.css` classes | the sprite | `examples/react` |
| Svelte 5 | same as React | `web/pane.css` classes | the sprite | `examples/svelte` |
| React Native | `tokens/index.ts` (reads `tokens/tokens.json`) | `StyleSheet` built from tokens | `lucide-react-native` | `examples/react-native` |

## Shared sources

- `tokens/tokens.json` is the source of truth for every value: colours (light and dark), object colours, agent
  colours, hues 1-8, fonts, text sizes, line heights, weights, spacing, rows, radii, motion, icon sizes and stroke.
- `tokens/index.ts` re-exports it typed: `font`, `text`, `lineHeight`, `weight`, `space`, `row`, `radius`, `motion`,
  `color`, `object`, `agent`, `hue`, `iconSize`, `iconStroke`, the types `Theme`, `ColorName`, `ObjectType`,
  `AgentKey`, and `palette(theme)` (the theme's colours plus its object colours).
- `web/css/tokens.css` holds the same names and values as custom properties. Keep the two in step: change both in
  the same commit.
- `assets/` (fonts, icon sprite, logo) is shared by every platform.

## Web

- Link `web/pane.css` in the head and, for behaviour, load `web/pane.js` as the last thing in the body. `pane.css`
  imports `fonts.css` and the layers in order: tokens, base, components, layout, patterns.
- Dark mode: `data-theme="dark"` on `<html>` (or `.p-dark` on a subtree).
- `pane.js` is driven by data attributes (`data-menu`, `data-tip`, `data-preview`, `data-drop`, `data-loc`, ...) and
  finds the sprite next to itself (`web/pane.js` -> `assets/icons/icons.svg`). Full markup: [markup.md](markup.md).
- Static pages in `examples/html` link `../../web/pane.css` and `../../assets/...`.

## React

- React 18 + Vite + TypeScript, in `examples/react`.
- Components render the classes from `web/pane.css`; they never restyle them. `src/main.tsx` imports the CSS once.
- Icons are `<svg class="p-i"><use href="{sprite}#i-name"/></svg>`, with the sprite imported as a URL
  (`assets/icons/icons.svg?url`).
- Values needed in code (sizes, motion) come from `tokens/index.ts`.
- Callbacks use the names in the API (`onPress`, `onChange`, `onSelect`); `onClick` is also accepted on web through
  forwarded props.
- Scripts: `npm run dev`, `npm run check` (`tsc --noEmit`), `npm run build`.

## Svelte 5

- Svelte 5 (runes) + Vite + TypeScript, in `examples/svelte`. One `.svelte` file per component in
  `src/lib/components/`.
- `src/main.ts` imports `web/pane.css` once; components render the same classes as React.
- Props use the API names in Svelte 5 style (`onclick`, `onchange`), with `children` and named snippets instead of
  React children and render props.
- Dark mode sets `data-theme="dark"` on the document element.
- Icons use the sprite the same way as React.
- Scripts: `npm run dev`, `npm run check` (`svelte-check`), `npm run build`.

## React Native

- Expo + React Native + TypeScript, in `examples/react-native`. There is no CSS: a theme provider builds styles from
  `tokens/index.ts` (`palette(theme)`, `agent`, `hue`, `space`, `row`, `radius`, `text`).
- The phone scale is built from tokens: list rows `row.listPhone` (48), controls `row.controlPhone` (36).
- Icons come from `lucide-react-native`, mapped to the same names as the sprite ids (without `i-`). Add a mapping
  when a screen needs a new icon.
- Fonts: Geist ships as woff2 only. Web builds load it; iOS and Android cannot read woff2, so native falls back to
  the system face until ttf files are added to `assets/fonts`.
- The same components and props as the API; `PhoneShell` is `Screen` on native.
- Scripts: `npm start` (Expo), `npm run web`, `npm run check` (`tsc --noEmit`).

## Adding to a platform

1. Change the token (`tokens/tokens.json` and `web/css/tokens.css`) or the CSS layer first.
2. Add or update the row in `component-api.md`.
3. Update every example that shows it, with the same props.
4. Run `npm run check` and `npm run build` in each example you touched, and the ASCII check from `AGENTS.md`.
