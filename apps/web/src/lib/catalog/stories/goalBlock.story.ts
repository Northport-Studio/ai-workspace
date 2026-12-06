import { defineStory } from "../story.ts";
import GoalBlockStory from "./GoalBlockStory.svelte";

export default defineStory({
	component: "GoalBlock",
	title: "GoalBlock",
	section: "canvas",
	note: "a goal block left on a canvas from before Goals were removed: \"Goal (removed)\" with the sentence it last knew, and the block's menu",
	render: GoalBlockStory,
	surface: "canvas",
	argTypes: {
		canEdit: { control: "boolean", label: "Can edit" },
	},
	args: { canEdit: true },
	presets: {
		Editor: {},
		Viewer: { canEdit: false },
	},
});
