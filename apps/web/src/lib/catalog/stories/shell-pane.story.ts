import { defineStory, type Story } from "../story.ts";
import PaneShellPartsStory from "./PaneShellPartsStory.svelte";

/** Pane's AppShell (F36), HoverPreview and Backlinks (F48): the parts the app's shell and object chips are drawn on. */
export default [
	defineStory({
		component: "AppShell",
		title: "AppShell",
		section: "layout",
		render: PaneShellPartsStory,
		note: "the desktop frame's grid: rail, sidebar (folded: gone), main, the agent panel, the status bar, and a title bar on the desktop app; the app's Shell draws its own parts into it",
		argTypes: {
			side: { control: "boolean", label: "Sidebar" },
			agent: { control: "boolean", label: "Agent panel" },
			titlebar: { control: "boolean", label: "Title bar" },
			status: { control: "boolean", label: "Status bar" },
		},
		args: { kind: "AppShell", side: true, agent: false, titlebar: false, status: true },
		presets: { Default: {}, "With the agent panel": { agent: true }, "Sidebar folded": { side: false }, "Desktop app": { titlebar: true, agent: true } },
	}),
	defineStory({
		component: "HoverPreview",
		title: "HoverPreview",
		section: "objects",
		render: PaneShellPartsStory,
		note: "the card a chip or link opens on hover or focus: kind and project, title, what is known, its facts; Open and Copy link when there is something to open; missing and no access say so",
		argTypes: {
			preview: { control: "select", options: ["ok", "picture", "missing", "no-access", "loading", "archived"], label: "State" },
			actions: { control: "boolean", label: "Open and Copy link" },
		},
		args: { kind: "HoverPreview", preview: "ok", actions: true },
		presets: { Item: {}, "With a picture": { preview: "picture" }, Archived: { preview: "archived" }, Missing: { preview: "missing" }, "No access": { preview: "no-access" }, Loading: { preview: "loading" }, "As a tooltip": { actions: false } },
	}),
	defineStory({
		component: "Backlinks",
		title: "Backlinks",
		section: "objects",
		render: PaneShellPartsStory,
		note: "what links to an object, by kind: each row its title, how it links and the line it links from; the head folds the list",
		argTypes: {
			list: { control: "select", options: ["grouped", "loading", "failed", "empty"], label: "List" },
			folded: { control: "boolean", label: "Folded" },
		},
		args: { kind: "Backlinks", list: "grouped", folded: false },
		presets: { "By kind": {}, Folded: { folded: true }, Loading: { list: "loading" }, "Could not load": { list: "failed" }, "Nothing links here": { list: "empty" } },
	}),
] satisfies Story[];
