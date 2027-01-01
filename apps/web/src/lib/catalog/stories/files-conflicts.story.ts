import { defineStory } from "../story.ts";
import ConflictsViewStory from "./ConflictsViewStory.svelte";

export default [
	defineStory({
		component: "ConflictsView",
		title: "ConflictsView",
		section: "collections",
		note: "Files › Conflicts (~conflicts): a project's open conflicts, newest first; a row opens the three-way view at ~conflicts?id=, where the old /conflicts?id= lands",
		render: ConflictsViewStory,
		frame: { width: 800 },
		argTypes: { state: { control: "select", options: ["filled", "loading", "empty", "error"] } },
		args: { state: "filled" },
		presets: { Conflicts: {}, Empty: { state: "empty" }, Error: { state: "error" } },
	}),
];
