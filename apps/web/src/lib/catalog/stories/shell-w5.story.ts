import { defineStory, type Story } from "../story.ts";
import GlobalPaletteStory from "./GlobalPaletteStory.svelte";
import LiveChipStory from "./LiveChipStory.svelte";
import PaneAreaStory from "./PaneAreaStory.svelte";

/** The shell's commands, panes, bottom panel and object chip (F40, F42, F43, F48): the app's own, on Pane's parts. */
export default [
	defineStory({
		component: "GlobalPalette",
		title: "GlobalPalette",
		section: "menus",
		render: GlobalPaletteStory,
		note: "the app's palette (Mod+K): search everything, or a mode by its prefix — > commands, @ people, # items — and Mod+P projects, Mod+O files (Pane's FileFinder)",
		argTypes: {
			mode: { control: "select", options: ["search", "commands", "projects", "files", "people", "items"], label: "Mode" },
			query: { control: "text", label: "Typed" },
		},
		args: { kind: "GlobalPalette", mode: "search", query: "" },
		presets: {
			Search: { query: "shed" },
			Commands: { mode: "commands" },
			Projects: { mode: "projects" },
			Files: { mode: "files", query: "" },
			"People (@)": { mode: "people" },
			"Items (#)": { mode: "items" },
			"Search, nothing typed": {},
		},
	}),
	defineStory({
		component: "ShortcutsSheet",
		title: "ShortcutsSheet",
		section: "menus",
		render: GlobalPaletteStory,
		note: "the ? sheet: every key that does something on this page, made from the command registry; a sequence reads G then I",
		argTypes: {},
		args: { kind: "ShortcutsSheet" },
	}),
	defineStory({
		component: "PaneArea",
		title: "PaneArea",
		section: "layout",
		render: PaneAreaStory,
		note: "the shell's main area: split right or down (up to four panes), tabs dragged between panes or to an edge, pinned tabs first, zoom per pane (Mod+= Mod+- Mod+0)",
		argTypes: {
			layout: { control: "select", options: ["one", "two", "three"], label: "Panes" },
			pinned: { control: "boolean", label: "A pinned tab" },
			zoom: { control: "boolean", label: "Zoomed" },
		},
		args: { kind: "PaneArea", layout: "two", pinned: false, zoom: false },
		presets: { "Two panes": {}, "One pane": { layout: "one" }, "Three panes": { layout: "three" }, "Pinned and zoomed": { pinned: true, zoom: true } },
	}),
	defineStory({
		component: "BottomHost",
		title: "BottomHost",
		section: "layout",
		render: PaneAreaStory,
		note: "the bottom panel (Ctrl+`): Terminal, Output (by channel) and Problems; the terminal is the page's when it has a workspace session",
		argTypes: { panel: { control: "select", options: ["terminal", "output", "problems"], label: "Tab" } },
		args: { kind: "BottomHost", panel: "output" },
		presets: { Output: {}, Problems: { panel: "problems" }, "No terminal": { panel: "terminal" } },
	}),
	defineStory({
		component: "AppObjectChip",
		title: "AppObjectChip",
		section: "objects",
		render: LiveChipStory,
		note: "ObjectChip on the app's resolve cache (ids looked up 100 at a time, once each): hover or focus opens a preview; another project's object shows that project; a mod's entity adds its mods' entity.hover views (Studio's clip card)",
		argTypes: {
			state: { control: "select", options: ["ok", "missing", "no-access", "archived", "loading", "xproj", "studio"], label: "State" },
			open: { control: "boolean", label: "Preview open" },
			inline: { control: "boolean", label: "In text" },
		},
		args: { kind: "AppObjectChip", state: "ok", open: false, inline: false },
		presets: {
			Ok: {},
			Missing: { state: "missing" },
			"No access": { state: "no-access" },
			Archived: { state: "archived" },
			Loading: { state: "loading" },
			"Another project": { state: "xproj" },
			Hover: { open: true },
			"Hover, missing": { state: "missing", open: true },
			"Hover, a Studio clip": { state: "studio", open: true },
			"In text": { inline: true },
		},
	}),
	defineStory({
		component: "AppBacklinks",
		title: "AppBacklinks",
		section: "objects",
		render: LiveChipStory,
		note: "Backlinks on the app's resolve cache: what links to an object, by kind, each as a live chip with how it links and the quoted line",
		argTypes: {},
		args: { kind: "Backlinks" },
	}),
] satisfies Story[];
