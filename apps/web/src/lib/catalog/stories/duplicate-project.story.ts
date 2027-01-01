import { defineStory } from "../story.ts";
import DuplicateProjectStory from "./DuplicateProjectStory.svelte";

export default defineStory({
	component: "DuplicateProjectDialog",
	title: "DuplicateProjectDialog",
	section: "app",
	note: "Duplicate project (W10): a name, an optional key (the source's is taken), Copy open items, and what the copy takes over; from the ⋯ menu of project home and of a project card",
	render: DuplicateProjectStory,
	frame: { height: 620 },
	argTypes: {
		items: { control: "boolean", label: "Copy open items" },
		key: { control: "text", label: "Key" },
	},
	args: { items: false, key: "" },
	presets: { Default: {}, "With items": { items: true, key: "FERRY2" }, "Key taken": { key: "FERRY" } },
});
