import { defineStory } from "../story.ts";
import InsightsStory from "./InsightsStory.svelte";

export default [
	defineStory({
		component: "InsightsPage",
		title: "InsightsPage",
		section: "app",
		note: "the Insights mod's page (O37): its header with Field access and Add source, the stats as cards by their width, and the sources in a card under them",
		render: InsightsStory,
		frame: { height: 900 },
		argTypes: { state: { control: "select", options: ["loaded", "no-stat", "no-source", "loading"] }, edit: { control: "boolean" } },
		args: { state: "loaded", edit: true },
		presets: {
			Loaded: {},
			"No stat": { state: "no-stat" },
			Empty: { state: "no-source" },
			Loading: { state: "loading" },
			Viewer: { edit: false },
		},
	}),
];
