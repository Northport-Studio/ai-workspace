# Pane - Svelte example

Svelte 5 (runes, snippets) + Vite 8 + TypeScript. Plain Vite with `@sveltejs/vite-plugin-svelte`, no SvelteKit. Uses `pane.css` and the icon sprite through the package exports (`@yard/pane/pane.css`, `@yard/pane/icons.svg?url`). It does not load `pane.js`: all state lives in Svelte.

The example is not a workspace of the repo and the package is not installed: `vite.config.ts` turns every export in `../../package.json` into a resolve alias (and `tsconfig.json` maps `@yard/pane/tokens`), so the imports point at the files in this repo. There is no lockfile: the old `package-lock.json` was stale and has been deleted; `npm install` writes a fresh one.

## Run

```
cd examples/svelte
npm install
npm run dev          # dev server
npm run check        # svelte-check, must report 0 errors and 0 warnings
npm run build        # static build in dist/
npm run preview      # serve dist/
npm test             # vitest + @testing-library/svelte in jsdom (src/**/*.spec.ts)
npm run test:smoke   # bun test (src/**/*.test.ts)
```

## Tests

- `src/lib/components/smoke.test.ts` runs under `bun test`. It compiles every component with `svelte/compiler` (`generate: 'server'`, no warnings allowed) and server-renders Button, Dialog (closed and open), Icon, AgentMark and Badge with `svelte/server`. It needs only `svelte` (and `bun`), no browser.
- `src/lib/components/components.spec.ts` runs under vitest (`vitest.config.ts`, jsdom). It covers click handling, class and rest forwarding, AgentMark colours and the Dialog focus trap (focus moves in, Tab and Shift+Tab cycle, Escape closes, focus returns to the opener).
- `bunfig.toml` keeps `bun test` away from the `*.spec.ts` files; `tsconfig.json` leaves both test files out of `svelte-check`.

Pages use hash routes: `#gallery`, `#inbox`, `#board`, `#settings`. Add `?dark` (for example `#gallery?dark`) to start in the dark theme. The rail links to every page.

## Conventions

- One `.svelte` file per component in `docs/component-api.md`. Props keep the contract names; callbacks are lower case: `onpress`, `onchange`, `onselect`.
- Only runes, `{#snippet}` / `{@render}` and `onclick`-style attributes. No `export let`, `on:`, slots or event dispatchers. Classes use `class={[...]}`, not `class:` directives.
- Menus open on click, close on an outside click or Escape, and move with the arrow keys. Lists, tables and trees move the selection with the arrow keys.
- Pages are built only from these components. Moving a board card by hand changes its status and nothing else; Start work picks the agent and account.
- Every component takes `class` (merged into its root's class array) and forwards the remaining attributes (`...rest`, typed with the `svelte/elements` attributes of the root element through `Rest<A, K>` in `types.ts`) onto its root element. Props a component owns win over forwarded ones. TreeBranch is internal and has no single root.
- Every `$state` declaration (components, app pieces, pages, stores) carries a `// ui-state:` comment saying what UI state it holds. `grep -rn 'ui-state:' src` lists them all.
- AgentMark is data driven: `{ label, bg, fg, icon? }` (the `AgentMark` type of `@yard/pane/tokens`), set as `--ag-bg` / `--ag-fg` on `.p-avatar.agent`. Callers pass `{...agentMark(key)}` from `types.ts`, which also sets the title.
- Dialog moves focus into itself on open (`[autofocus]`, else the first focusable control in the body, else the panel), keeps Tab and Shift+Tab inside, closes on Escape and gives focus back to the element that had it.

## Files

```
index.html                    entry
vite.config.ts                base './', fs.allow on the repo root, @yard/pane/* aliases
vitest.config.ts              jsdom, *.spec.ts
bunfig.toml                   bun test ignores *.spec.ts
svelte.config.js              vitePreprocess
src/main.ts                   imports pane.css, app.css, mounts App
src/App.svelte                picks the page from the hash, hosts the toasts
src/app.css                   page layout only (grids, widths)
src/lib/
  types.ts                    shared types, Rest<>, agent names and marks, object icons
  icons.ts                    sprite and Yard mark urls (?url imports)
  data.ts                     sample org, projects, people, accounts, inbox, issues
  toast.svelte.ts             toast store
  theme.svelte.ts             light / dark (data-theme on html)
  list-context.ts             arrow-key selection shared by List, Table, Tree
  accounts.ts                 accounts -> menu items for ModelPicker, StartWork
  components/                 one file per component, index.ts exports all
    actions                   Icon, Button, SplitButton, Segmented, Toolbar, ToolbarButton, Menu
    inputs                    TextField, Select, Checkbox, Switch, SearchField
    collections               List, ListRow, Table, Tree (+ TreeBranch), GroupHead
    navigation                Tabs, SidebarItem, SidebarGroup, Breadcrumbs
    feedback                  Badge, Count, StatusDot, Avatar, AgentMark, Alert, Toast,
                              ToastHost, Dialog, ConfirmDelete, EmptyState, Spinner,
                              Skeleton, Progress, Tooltip
    objects and agents        Card, ObjectChip, BundleName, ProjectTag, AskButton,
                              ModelPicker, StartWork, RunCard
    layout                    AppShell, TopBar, StatusBar, StatusItem, YardMark, PhoneShell
  app/                        pieces shared by the pages
    route.svelte.ts           hash route and ?dark
    PageShell.svelte          AppShell with rail, status bar and the Ask panel
    AppRail.svelte            rail links to the four pages
    OrgHead.svelte            org switcher at the top of the sidebar
    AskPanel.svelte           right Ask panel
    Composer.svelte           message box with model picker
    ThemeToggle.svelte        light / dark button
src/pages/
  Gallery.svelte              every component, variants, states, dark switch
  Inbox.svelte                message list with solid selection, reading pane, Ask
  Board.svelte                Planned / Working / Review / Done, drag by hand, Start work
  Settings.svelte             org settings, agent accounts per model, default model
```
