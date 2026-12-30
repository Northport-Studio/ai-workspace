# Pane - React example

React 18 + Vite + TypeScript. Uses `web/pane.css` and the icon sprite as they are. It does not load `pane.js`: all state lives in React.

## Run

```
cd examples/react
npm install
npm run dev       # dev server
npm run check     # tsc --noEmit
npm run build     # static build in dist/
npm run preview   # serve dist/
```

Pages use hash routes: `#gallery`, `#inbox`, `#board`, `#settings`. Add `?dark` (for example `#gallery?dark`) to start in the dark theme, and use `#gallery/<section>` to jump to a gallery section.

## Files

```
index.html               entry
vite.config.ts           base './', fs.allow on the repo root for pane.css
src/main.tsx             imports pane.css, app.css, App
src/App.tsx              hash router, theme, toast provider
src/app.css              page layout only (grids, widths)
src/data.ts              sample org, projects, people, accounts, inbox, issues
src/components/
  types.ts               shared types, agent names, cx()
  actions.tsx            Icon, Button, SplitButton, Segmented, Toolbar
  menus.tsx              Menu, MenuPopup, StaticMenu
  inputs.tsx             TextField, Select, Checkbox, Switch, SearchField
  collections.tsx        List, ListRow, GroupHead, Table, Tree
  navigation.tsx         Tabs, SidebarNav, SidebarItem, SideLabel, Breadcrumbs
  feedback.tsx           Badge, Count, Avatar, AgentMark, Alert, Toast, Dialog,
                         ConfirmDelete, EmptyState, Spinner, Skeleton, Progress, Tooltip
  objects.tsx            Card, ProjectTag, ObjectChip, BundleName, AskButton,
                         StartWork, ModelPicker, RunCard, Message, Composer
  layout.tsx             AppShell, Rail, Sidebar, TopBar, Main, StatusBar,
                         AskPanel, PhoneShell
  index.ts               re-exports
src/pages/
  frame.tsx              shared rail, sidebar and status bar
  Gallery.tsx            every component and state, dark toggle
  Inbox.tsx              message list, reading pane, Ask panel
  Board.tsx              kanban; a hand drag only changes status
  Settings.tsx           agent accounts per model, default marked, ModelPicker
```

## Behavior

- Menus open on click and close on outside click or Escape. Arrow keys move through menus, lists, tables and trees.
- Lists show a solid selection when focused and a soft one otherwise.
- Board: dragging a card changes only its status and shows "Moved by hand - no agent starts". Start work on a planned card picks an account and moves it to Working.
