import { defineStory } from "../story.ts";
import MyFeaturesStory from "./MyFeaturesStory.svelte";

export default [
	defineStory({
		component: "MyFeaturesSection",
		title: "You → Features",
		section: "settings",
		note: "the features you hide for yourself in this org (Hide for me, moved here from Appearance; the same per-person switch), and a way to your Mods",
		render: MyFeaturesStory,
		argTypes: { noOrg: { control: "boolean", label: "No org" } },
		args: { noOrg: false },
		presets: { Default: {}, "No org": { noOrg: true } },
	}),
];
