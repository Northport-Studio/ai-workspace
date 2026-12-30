import { defineStory } from "../story.ts";
import NavAppRailStory from "./NavAppRailStory.svelte";
import NavBreadcrumbsStory from "./NavBreadcrumbsStory.svelte";
import NavDocTabsStory from "./NavDocTabsStory.svelte";
import NavSidebarStory from "./NavSidebarStory.svelte";
import NavStatusBarStory from "./NavStatusBarStory.svelte";
import NavTabBarStory from "./NavTabBarStory.svelte";
import NavTopBarStory from "./NavTopBarStory.svelte";

/** Pane's navigation components (`.p-tabs`, `.p-crumbs`, `.p-nav`, `.p-doctabs`, `.p-statusbar`, `.p-main-head`, `.p-rail`). */
export default [
	defineStory({
		component: "TabBar",
		title: "TabBar",
		section: "navigation",
		note: "Pane's Tabs: a tablist with one Tab stop; the arrows, Home and End move the choice and skip disabled tabs",
		render: NavTabBarStory,
		argTypes: { counts: { control: "boolean", label: "Counts" }, disabled: { control: "boolean", label: "Settings disabled" } },
		args: { counts: true, disabled: false },
		presets: { Counts: {}, Plain: { counts: false }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "Breadcrumbs",
		title: "Breadcrumbs",
		section: "navigation",
		note: "where a page sits: links up to the last crumb, which is the page (aria-current); the first may carry a project hue",
		render: NavBreadcrumbsStory,
		argTypes: { depth: { control: "range", min: 1, max: 4, step: 1, label: "Depth" }, hue: { control: "boolean", label: "Project hue" }, long: { control: "boolean", label: "Long names" } },
		args: { depth: 4, hue: true, long: false },
		presets: { Deep: {}, Short: { depth: 2 }, "No hue": { hue: false }, "Long names, phone width": { long: true } },
	}),
	defineStory({
		component: "SidebarGroup",
		title: "SidebarGroup",
		section: "navigation",
		note: "a labelled list of places in the sidebar (`.p-side-label` over `.p-nav`)",
		render: NavSidebarStory,
		argTypes: { label: { control: "text", label: "Label" }, counts: { control: "boolean", label: "Counts" }, hover: { control: "boolean", label: "Show hover" } },
		args: { label: "Projects", counts: true, hover: false },
	}),
	defineStory({
		component: "SidebarItem",
		title: "SidebarItem",
		section: "navigation",
		note: "one place in the sidebar: icon or project dot, label, count; the current one says so (aria-current); `sub` indents it",
		render: NavSidebarStory,
		argTypes: { label: { control: "text", label: "Group label" }, counts: { control: "boolean", label: "Counts" }, hover: { control: "boolean", label: "Show hover" } },
		args: { label: "Projects", counts: true, hover: true },
		presets: { Hover: {}, "No counts": { counts: false, hover: false } },
	}),
	defineStory({
		component: "DocTabs",
		title: "DocTabs",
		section: "navigation",
		note: "open documents above an editor: Ctrl+Tab and Ctrl+Shift+Tab switch, Delete closes the focused tab, Mod+Shift+P pins; the close and pin buttons are for the pointer",
		render: NavDocTabsStory,
		frame: { width: 640 },
		argTypes: { closable: { control: "boolean", label: "Closable" }, agent: { control: "boolean", label: "Agent at work" } },
		args: { closable: true, agent: true },
		presets: { Default: {}, "Not closable": { closable: false }, "No agent": { agent: false } },
	}),
	defineStory({
		component: "StatusBar",
		title: "StatusBar",
		section: "navigation",
		note: "the strip at the foot of the window: items on the left, the rest on the right",
		render: NavStatusBarStory,
		frame: { width: 640 },
		argTypes: { tone: { control: "select", options: ["ok", "warn", "err"], label: "Tone" }, problems: { control: "text", label: "Problems" } },
		args: { tone: "warn", problems: "2 problems" },
		presets: { Warn: {}, Ok: { tone: "ok", problems: "No problems" }, Error: { tone: "err", problems: "Build failed" } },
	}),
	defineStory({
		component: "StatusItem",
		title: "StatusItem",
		section: "navigation",
		note: "one item of the status bar: icon and words, a tone, a button when it does something",
		render: NavStatusBarStory,
		frame: { width: 640 },
		argTypes: { tone: { control: "select", options: ["ok", "warn", "err"], label: "Tone" }, problems: { control: "text", label: "Label" } },
		args: { tone: "err", problems: "Build failed" },
	}),
	defineStory({
		component: "TopBar",
		title: "TopBar",
		section: "navigation",
		note: "the head of the main column: a title or breadcrumbs, then the page's actions",
		render: NavTopBarStory,
		frame: { width: 640 },
		argTypes: { mode: { control: "select", options: ["title", "crumbs"], label: "Lead" }, title: { control: "text", label: "Title" } },
		args: { mode: "crumbs", title: "Issues" },
		presets: { Crumbs: {}, Title: { mode: "title" } },
	}),
	defineStory({
		component: "AppRail",
		title: "AppRail",
		section: "navigation",
		note: "the narrow column of apps at the window's edge: the mark, icon buttons with tooltips and counts, settings at the foot",
		render: NavAppRailStory,
		argTypes: { dense: { control: "boolean", label: "Dense" }, counts: { control: "boolean", label: "Counts" } },
		args: { dense: false, counts: true },
		presets: { Default: {}, Dense: { dense: true }, Quiet: { counts: false } },
	}),
];
