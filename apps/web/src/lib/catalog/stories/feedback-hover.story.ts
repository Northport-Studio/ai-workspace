import { defineStory } from "../story.ts";
import FeedbackHoverStory from "./FeedbackHoverStory.svelte";

export default [
	defineStory({
		component: "FeedbackHover",
		title: "FeedbackHover",
		section: "app",
		note: "the Feedback mod's sidebar peek (its `nav.hover` view): new and open feedback in tabs, each row its title, tags and state; nothing new",
		render: FeedbackHoverStory,
		argTypes: { state: { control: "select", options: ["loaded", "empty"] } },
		args: { state: "loaded" },
		presets: { Loaded: {}, Empty: { state: "empty" } },
	}),
];
