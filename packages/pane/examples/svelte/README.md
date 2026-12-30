# Pane - Svelte example

Svelte 5 (runes, snippets) + Vite + TypeScript. Plain Vite with `@sveltejs/vite-plugin-svelte`, no SvelteKit. Uses `web/pane.css` and the icon sprite as they are. It does not load `pane.js`: all state lives in Svelte.

## Run

```
cd examples/svelte
npm install
npm run dev       # dev server
npm run check     # svelte-check, must report 0 errors and 0 warnings
npm run build     # static build in dist/
npm run preview   # serve dist/
```

Pages use hash routes: `#gallery`, `#inbox`, `#board`, `#settings`. Add `?dark` (for example `#gallery?dark`) to start in the dark theme. The rail links to every page.

## Conventions

- One `.svelte` file per component in `docs/component-api.md`. Props keep the contract names; callbacks are lower case: `onpress`, `onchange`, `onselect`.
- Only runes, `{#snippet}` / `{@render}` and `onclick`-style attributes. No `export let`, `on:`, slots or event dispatchers. Classes use `class={[...]}`, not `class:` directives.
- Menus open on click, close on an outside click or Escape, and move with the arrow keys. Lists, tables and trees move the selection with the arrow keys.
- Pages are built only from these components. Moving a board card by hand changes its status and nothing else; Start work picks the agent and account.

## Files

```
index.html                    entry
vite.config.ts                base './', fs.allow on the repo root for pane.css
svelte.config.js              vitePreprocess
src/main.ts                   imports pane.css, app.css, mounts App
src/App.svelte                picks the page from the hash, hosts the toasts
src/app.css                   page layout only (grids, widths)
src/lib/
  types.ts                    shared types, agent names, object icons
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
