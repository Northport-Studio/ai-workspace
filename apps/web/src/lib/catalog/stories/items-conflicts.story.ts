import { defineStory } from "../story.ts";
import ItemsConflictsStory from "./ItemsConflictsStory.svelte";

/* W15: Items › Conflicts (`items?view=conflicts`), the open conflicts across the scope's items. */
export default [
	defineStory({
		component: "ItemsConflictsView",
		title: "ItemsConflictsView",
		section: "collections",
		note: "Items › Conflicts (W15): the open conflicts across the scope's items, newest first; a row names its file and its item and opens the item's Changes tab, Files opens it in the three-way view; on a phone each row stacks in three lines",
		render: ItemsConflictsStory,
		frame: { width: 1100 },
		argTypes: {
			state: { control: "select", options: ["filled", "loading", "empty", "error"] },
			titled: { control: "boolean", label: "All projects" },
			phone: { control: "boolean", label: "Phone" },
		},
		args: { state: "filled", titled: false, phone: false },
		presets: { Conflicts: {}, "All projects": { titled: true }, Empty: { state: "empty" }, Error: { state: "error" } },
	}),
	defineStory({
		component: "ItemsConflictsPhone",
		title: "ItemsConflictsPhone",
		section: "collections",
		note: "Items › Conflicts on a phone (W15): the file and when on the first line, the item on the second, who and where from on the third; rows are at least 44px",
		render: ItemsConflictsStory,
		frame: { width: 390, height: 700 },
		argTypes: { state: { control: "select", options: ["filled", "empty"] } },
		args: { state: "filled", titled: true, phone: true },
		presets: { Phone: {}, Empty: { state: "empty" } },
	}),
];
