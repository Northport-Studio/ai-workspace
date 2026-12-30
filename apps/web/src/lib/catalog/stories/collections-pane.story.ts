import { GroupHead } from "@yard/shared/ui";
import { defineStory } from "../story.ts";
import CollBulkBarStory from "./CollBulkBarStory.svelte";
import CollListStory from "./CollListStory.svelte";
import CollRowStory from "./CollRowStory.svelte";
import CollTableStory from "./CollTableStory.svelte";
import CollTreeStory from "./CollTreeStory.svelte";

const section = "collections";
const tints = ["issue", "doc", "file", "message", "prototype", "person", "run", "test", "canvas", "flow", "app", "photo"];

export default [
	defineStory({
		component: "List",
		title: "List",
		section,
		note: "a listbox of rows: arrows, Home/End, Shift+arrows for a range, Mod+A, Space toggles, Escape clears; the bulk bar shows while several are chosen",
		render: CollListStory,
		frame: { width: 480 },
		argTypes: { multi: { control: "boolean", label: "Several at once" }, checks: { control: "boolean", label: "Checkboxes" }, groups: { control: "boolean", label: "Group heads" }, lined: { control: "boolean" }, focused: { control: "boolean", label: "Has focus" } },
		args: { multi: true, checks: false, groups: true, lined: false, focused: false },
		presets: { Plain: {}, Checkboxes: { checks: true }, Focused: { focused: true }, Single: { multi: false, groups: false } },
	}),
	defineStory({
		component: "Row",
		title: "Row",
		section,
		note: "one row of a list: icon tinted by what it is, a title, an optional second line and quiet meta at the end",
		render: CollRowStory,
		frame: { width: 480 },
		argTypes: {
			title: { control: "text" },
			sub: { control: "text", label: "Second line" },
			meta: { control: "text" },
			icon: { control: "icon" },
			tint: { control: "select", options: tints },
			selected: { control: "boolean" },
			focused: { control: "boolean", label: "List has focus" },
			checks: { control: "boolean", label: "Checkbox" },
			unread: { control: "boolean" },
			danger: { control: "boolean" },
			disabled: { control: "boolean" },
			hover: { control: "boolean", label: "Show hover" },
		},
		args: { title: "Login loops after token refresh", sub: "YARD-212 · Mira", meta: "2h", icon: "circle-dot", tint: "issue", selected: false, focused: false, checks: false, unread: false, danger: false, disabled: false, hover: false },
		presets: { Plain: {}, Selected: { selected: true }, "Selected, focused": { selected: true, focused: true }, Hover: { hover: true }, "One line": { sub: "" }, Checked: { checks: true, selected: true }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "GroupHead",
		title: "GroupHead",
		section,
		note: "the quiet heading over a group of rows, with its count",
		render: GroupHead,
		frame: { width: 480 },
		argTypes: { label: { control: "text" }, count: { control: "number" } },
		args: { label: "Today", count: 4 },
		presets: { Plain: {}, Long: { label: "Earlier this month", count: 128 } },
	}),
	defineStory({
		component: "Table",
		title: "Table",
		section,
		note: "columns that sort from their head; the same selection keys as List, and an optional checkbox column with select-all",
		render: CollTableStory,
		frame: { width: 560 },
		argTypes: { multi: { control: "boolean", label: "Several at once" }, checkable: { control: "boolean", label: "Checkboxes" }, zebra: { control: "boolean" }, lined: { control: "boolean" }, focused: { control: "boolean", label: "Has focus" } },
		args: { multi: true, checkable: false, zebra: false, lined: false, focused: false },
		presets: { Plain: {}, Checkboxes: { checkable: true }, Zebra: { zebra: true }, Lined: { lined: true }, Focused: { focused: true } },
	}),
	defineStory({
		component: "Tree",
		title: "Tree",
		section,
		note: "folders and files: Right opens or steps in, Left closes or steps out, Up/Down move, Enter toggles a folder",
		render: CollTreeStory,
		frame: { width: 320 },
		argTypes: { rounded: { control: "boolean", label: "Rounded rows" }, focused: { control: "boolean", label: "Has focus" } },
		args: { rounded: false, focused: false },
		presets: { Plain: {}, Sidebar: { rounded: true }, Focused: { focused: true } },
	}),
	defineStory({
		component: "TreeBranch",
		title: "TreeBranch",
		section,
		note: "one level of a Tree with its open children; Tree draws one per level, so use Tree unless you lay out the tree yourself",
		render: CollTreeStory,
		frame: { width: 320 },
		argTypes: { level: { control: "range", min: 0, max: 3, step: 1, label: "Depth" } },
		args: { branch: true, level: 1 },
		presets: { Nested: {}, Top: { level: 0 } },
	}),
	defineStory({
		component: "BulkBar",
		title: "BulkBar",
		section,
		note: "what can be done to the chosen rows: inline above a list, or floating at the bottom of the view; Left/Right move between actions, Escape clears",
		render: CollBulkBarStory,
		frame: { width: 560 },
		argTypes: { count: { control: "range", min: 0, max: 12, step: 1 }, placement: { control: "select", options: ["inline", "float"] }, danger: { control: "boolean", label: "Delete action" }, busy: { control: "boolean", label: "Actions disabled" } },
		args: { count: 3, placement: "inline", danger: true, busy: false },
		presets: { Inline: {}, Float: { placement: "float" }, One: { count: 1 }, Busy: { busy: true } },
	}),
];
