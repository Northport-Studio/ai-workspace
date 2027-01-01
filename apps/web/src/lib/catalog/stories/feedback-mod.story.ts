import { defineStory } from "../story.ts";
import FeedbackModStory from "./FeedbackModStory.svelte";

export default [
	defineStory({
		component: "FeedbackModPage",
		title: "FeedbackModPage",
		section: "app",
		note: "the Feedback mod's page (O37): source tabs, the state filter, entries in a lined card with Make and More, the selection bar, and Settings",
		render: FeedbackModStory,
		frame: { height: 900 },
		argTypes: { state: { control: "select", options: ["loaded", "selected", "empty", "loading"] }, edit: { control: "boolean" } },
		args: { state: "loaded", edit: true },
		presets: {
			Loaded: {},
			Selected: { state: "selected" },
			Empty: { state: "empty" },
			Loading: { state: "loading" },
			Viewer: { edit: false },
		},
	}),
];
