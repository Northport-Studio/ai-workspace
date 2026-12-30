import { defineStory, type Story } from "../story.ts";
import KanbanStory from "./KanbanStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "Kanban",
		title: "Kanban",
		section: "data",
		note: "drag a card, or Space to lift, arrows to move, Space to drop, Escape to cancel; a column over its WIP limit is marked full; a column collapses to a strip",
		render: KanbanStory,
		argTypes: { wip: { control: "boolean", label: "WIP limits" }, collapsed: { control: "boolean", label: "Done collapsed" } },
		args: { wip: true, collapsed: false },
		presets: { Default: {}, "No limits": { wip: false }, Collapsed: { collapsed: true } },
	}),
];

export default stories;
