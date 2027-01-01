import { defineStory } from "../story.ts";
import MiscFiles from "./MiscFiles.svelte";

const section = "files";

export default [
	defineStory({
		component: "FileTree",
		title: "FileTree",
		section,
		note: "hover a row: + adds it to the canvas, ⋯ opens its menu; a dot marks a file that is on the canvas; the dark tree takes several rows (⌘/Ctrl-click, Shift-click, Delete, Escape)",
		render: MiscFiles,
		surface: "deep",
		argTypes: {
			tone: { control: "select", options: ["paper", "dark"] },
			folderOpen: { control: "boolean", label: "Folder open" },
			browseOnly: { control: "boolean", label: "Browse only" },
		},
		args: { kind: "FileTree", tone: "paper", folderOpen: true, browseOnly: false },
		presets: { Paper: {}, Dark: { tone: "dark" }, "Browse only": { browseOnly: true }, Folded: { folderOpen: false } },
	}),
	defineStory({
		component: "FileFinder",
		title: "FileFinder",
		section,
		note: "field: type a part of a file's name and the matches drop down by where they are (arrow keys, Enter, Mod+Enter to the side, Escape); palette: the same hits as Go to file",
		render: MiscFiles,
		surface: "deep",
		argTypes: { finder: { control: "select", options: ["field", "palette"], label: "Variant" }, query: { control: "text" } },
		args: { kind: "FileFinder", finder: "field", query: "read" },
		presets: { Field: {}, Palette: { finder: "palette" }, Empty: { query: "" } },
	}),
];
