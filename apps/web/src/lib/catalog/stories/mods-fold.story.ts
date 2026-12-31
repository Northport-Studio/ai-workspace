import { defineStory } from "../story.ts";
import ModsFoldStory from "./ModsFoldStory.svelte";

export default [
	defineStory({
		component: "ModsPage",
		title: "ModsPage",
		section: "app",
		note: "the Mods page (D5): add-ons only, From Yard then Added, with Make a mod with AI; with none, it says what a mod is",
		render: ModsFoldStory,
		frame: { height: 900 },
		argTypes: { selected: { control: "select", options: ["", "studio", "payouts", "none"] } },
		args: { kind: "ModsPage", selected: "" },
		presets: { List: {}, "An add-on": { selected: "studio" }, "No mods yet": { selected: "none" } },
	}),
	defineStory({
		component: "ChecklistView",
		title: "ChecklistView",
		section: "app",
		note: "the core checklist's view (O39) as an item tab, the sidebar section or a doc block draw it: done of all, a progress bar, the open items with Mark done, and Add",
		render: ModsFoldStory,
		argTypes: { state: { control: "select", options: ["ready", "empty"] } },
		args: { kind: "ChecklistView", state: "ready" },
		presets: { Ready: {}, Empty: { state: "empty" } },
	}),
];
