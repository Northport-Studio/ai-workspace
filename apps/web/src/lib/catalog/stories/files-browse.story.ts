import { defineStory } from "../story.ts";
import FilesBrowseStory from "./FilesBrowseStory.svelte";

const section = "collections";

export default [
	defineStory({
		component: "FilesGrid",
		title: "FilesGrid",
		section,
		note: "a folder as tiles (⌘2): images show their thumbnail, bundles their kind; drag onto a folder to move, F2 renames",
		render: FilesBrowseStory,
		frame: { width: 780 },
		argTypes: { renaming: { control: "boolean", label: "Renaming" } },
		args: { kind: "FilesGrid", renaming: false },
		presets: { Grid: {}, Renaming: { renaming: true } },
	}),
	defineStory({
		component: "FilesColumns",
		title: "FilesColumns",
		section,
		note: "the folders above as columns (⌘3), the open one last, then the picked file's preview",
		render: FilesBrowseStory,
		frame: { width: 820, height: 520 },
		argTypes: {},
		args: { kind: "FilesColumns" },
	}),
	defineStory({
		component: "NewMenu",
		title: "NewMenu",
		section,
		note: "New: the Yard objects (saved in .yard), then a folder or an upload into the open folder",
		render: FilesBrowseStory,
		frame: { width: 420, height: 420 },
		argTypes: {},
		args: { kind: "NewMenu" },
	}),
	defineStory({
		component: "FileInspector",
		title: "FileInspector",
		section,
		note: "the selected entry: preview, actions, properties, the machines with a copy, the last versions with Restore",
		render: FilesBrowseStory,
		frame: { width: 360 },
		argTypes: { state: { control: "select", options: ["doc", "image", "confirm", "outdated", "none", "mod view", "desktop", "web keep", "insert"] } },
		args: { kind: "FileInspector", state: "doc" },
		presets: { Doc: {}, Image: { state: "image" }, "Insert into a doc": { state: "insert" }, "Restore confirm": { state: "confirm" }, "Old runner": { state: "outdated" }, Nothing: { state: "none" }, "A mod's file view": { state: "mod view" }, "Desktop: Keep and Show in Finder": { state: "desktop" }, "Web: Keep downloaded on a machine": { state: "web keep" } },
	}),
	defineStory({
		component: "DocHistory",
		title: "DocHistory",
		section,
		note: "all of a doc's versions, commits and snapshots, newest first; the one picked is read, and can be put back",
		render: FilesBrowseStory,
		frame: { width: 820, height: 560 },
		argTypes: { state: { control: "select", options: ["open", "confirm", "list", "loading", "outdated"] } },
		args: { kind: "DocHistory", state: "open" },
		presets: { Open: {}, "Restore confirm": { state: "confirm" }, List: { state: "list" }, Loading: { state: "loading" }, "Old runner": { state: "outdated" } },
	}),
];
