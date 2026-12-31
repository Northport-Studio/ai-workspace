import { defineStory } from "../story.ts";
import FilesViewsStory from "./FilesViewsStory.svelte";

const section = "collections";
const states = { control: "select" as const, options: ["filled", "loading", "empty"] };

export default [
	defineStory({
		component: "FilesTable",
		title: "FilesTable",
		section,
		note: "one folder of a project: plain folders first, bundles open as their object; Hidden files (⇧⌘.) shows dotfiles and .yard",
		render: FilesViewsStory,
		frame: { width: 800 },
		argTypes: {
			hidden: { control: "boolean", label: "Hidden files" },
			state: states,
			sync: { control: "boolean", label: "Sync column and filter" },
			syncState: { control: "select", label: "Sync filter", options: ["any", "kept", "synced", "ondemand"] },
		},
		args: { kind: "FilesTable", hidden: false, state: "filled", sync: false, syncState: "any" },
		presets: { Folder: {}, "Hidden shown": { hidden: true }, Loading: { state: "loading" }, Empty: { state: "empty" }, "Sync column": { sync: true }, "Sync: Kept": { sync: true, syncState: "kept" } },
	}),
	defineStory({
		component: "FilesPage",
		title: "FilesPage",
		section,
		note: "the Files app: its column of folders, History and Trash beside the folder",
		render: FilesViewsStory,
		frame: { width: 820, height: 560 },
		argTypes: { hidden: { control: "boolean", label: "Hidden files" }, state: states, phone: { control: "boolean", label: "Phone (A15)" } },
		args: { kind: "FilesPage", hidden: false, state: "filled", phone: false },
		presets: { Folder: {}, "Hidden shown": { hidden: true }, Phone: { phone: true } },
	}),
	defineStory({
		component: "TrashView",
		title: "TrashView",
		section,
		note: "a project's trash: restore to where it was, or delete forever; more than 20 asks for the count typed",
		render: FilesViewsStory,
		frame: { width: 800 },
		argTypes: { state: states, typed: { control: "boolean", label: "Typed confirm" } },
		args: { kind: "TrashView", state: "filled", typed: false },
		presets: { Trash: {}, Empty: { state: "empty" }, "Empty Trash confirm": { typed: true } },
	}),
	defineStory({
		component: "HistoryView",
		title: "HistoryView",
		section,
		note: "a project's commits, each with its run; open one for its files and diff, revert it or restore the project to it",
		render: FilesViewsStory,
		frame: { width: 800 },
		argTypes: { state: { control: "select", options: ["filled", "open", "loading", "empty"] } },
		args: { kind: "HistoryView", state: "open" },
		presets: { Open: {}, List: { state: "filled" }, Empty: { state: "empty" } },
	}),
];
