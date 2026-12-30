import { defineStory } from "../story.ts";
import ModsFoldStory from "./ModsFoldStory.svelte";

export default [
	defineStory({
		component: "ModsPage",
		title: "ModsPage",
		section: "app",
		note: "the Mods page after the folds (O35): the mods that stay, then Part of Yard now, each folded mod with the app it went to and no switch; selecting one says where it is",
		render: ModsFoldStory,
		frame: { height: 900 },
		argTypes: { selected: { control: "select", options: ["", "tickets", "hosting", "checklist"] } },
		args: { kind: "ModsPage", selected: "" },
		presets: { List: {}, "A folded mod": { selected: "tickets" }, "A mod that stays": { selected: "checklist" } },
	}),
	defineStory({
		component: "ChecklistView",
		title: "ChecklistView",
		section: "app",
		note: "the checklist mod's view (O39) as an item tab, the sidebar section or a doc block draw it: done of all, a progress bar, the open items with Mark done, and Add",
		render: ModsFoldStory,
		argTypes: { state: { control: "select", options: ["ready", "empty"] } },
		args: { kind: "ChecklistView", state: "ready" },
		presets: { Ready: {}, Empty: { state: "empty" } },
	}),
];
