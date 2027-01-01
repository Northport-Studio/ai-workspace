import { defineStory } from "../story.ts";
import ModEditorStory from "./ModEditorStory.svelte";

export default [
	defineStory({
		component: "ModEditor",
		title: "ModEditor",
		section: "app",
		note: "make a mod with AI (O33): the chat on the shared composer, the files tree and Monaco, the preview, the bus log as a bottom panel and the drafts toolbar; a phone gets a disabled Open on a larger screen",
		render: ModEditorStory,
		frame: { height: 700 },
		argTypes: { state: { control: "select", options: ["ready", "loading"] }, edited: { control: "boolean" }, phone: { control: "boolean" }, empty: { control: "boolean" } },
		args: { state: "ready", edited: false, phone: false, empty: false },
		presets: {
			"A draft to review": {},
			"Edited by you": { edited: true },
			"New chat": { empty: true },
			Phone: { phone: true },
			Loading: { state: "loading" },
		},
	}),
];
