// navigation: Pane navigation components (F plan section 5.3), on the .p-* classes of @yard/pane.
// `TabBar` is Pane's Tabs: the name `Tabs` belongs to resource/Tabs.svelte, the app's tab strip.
export { default as AppRail, type RailItem } from "./navigation/AppRail.svelte";
export { default as Breadcrumbs, type Crumb } from "./navigation/Breadcrumbs.svelte";
export { default as DocTabs, type DocTab } from "./navigation/DocTabs.svelte";
export { default as SidebarGroup } from "./navigation/SidebarGroup.svelte";
export { default as SidebarItem } from "./navigation/SidebarItem.svelte";
export { default as StatusBar } from "./navigation/StatusBar.svelte";
export { default as StatusItem } from "./navigation/StatusItem.svelte";
export { default as TabBar, type TabBarItem } from "./navigation/TabBar.svelte";
export { default as TopBar } from "./navigation/TopBar.svelte";
export { docTabAction, tabIndexFor, type DocTabAction, type KeyLike } from "./navigation/keys.ts";
