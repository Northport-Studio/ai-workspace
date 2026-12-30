import { defineStory, type Story } from "../story.ts";
import MenusGapStory from "./MenusGapStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "Palette",
		title: "Palette",
		section: "menus",
		note: "type to filter; arrows move, Enter runs, Ctrl/Cmd+Enter opens in a new tab; Tab on an empty query picks a scope and Backspace drops it; Escape closes",
		render: MenusGapStory,
		argTypes: { scoped: { control: "boolean", label: "Commands scope" }, loading: { control: "boolean" }, empty: { control: "boolean", label: "No results" } },
		args: { kind: "Palette", scoped: false, loading: false, empty: false },
		presets: { Default: {}, Scoped: { scoped: true }, Loading: { loading: true }, Empty: { empty: true } },
	}),
	defineStory({
		component: "MenuBar",
		title: "MenuBar",
		section: "menus",
		note: "the desktop menu bar; F10 or Alt focuses it, Left/Right move between menus, Down opens one, Escape closes",
		render: MenusGapStory,
		argTypes: {},
		args: { kind: "MenuBar" },
	}),
	defineStory({
		component: "DatePicker",
		title: "DatePicker",
		section: "inputs",
		note: "type a date (\"tomorrow\", \"in 3 days\", 2026-01-05) or pick one; arrows move a day, Up/Down a week, PageUp/PageDown a month; presets on the right",
		render: MenusGapStory,
		argTypes: { mode: { control: "select", options: ["single", "range"] }, inline: { control: "boolean", label: "Calendar in place" } },
		args: { kind: "DatePicker", mode: "single", inline: true },
		presets: { Single: {}, Range: { mode: "range" }, Field: { inline: false } },
	}),
];

export default stories;
