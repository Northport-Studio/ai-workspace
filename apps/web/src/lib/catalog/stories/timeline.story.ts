import { defineStory, type Story } from "../story.ts";
import TimelineStory from "./TimelineStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "Timeline",
		title: "Timeline",
		section: "data",
		note: "lanes of ranges and events on a time axis; arrows move between items, Enter selects, + and - zoom about the focus, 0 fits every item; the live line marks now",
		render: TimelineStory,
		argTypes: { live: { control: "boolean", label: "Live line" } },
		args: { live: true },
		presets: { Default: {}, "No live line": { live: false } },
	}),
];

export default stories;
