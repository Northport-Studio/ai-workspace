import { defineStory } from "../story.ts";
import ActionSheetStory from "./ActionSheetStory.svelte";

export default [
	defineStory({
		component: "ActionSheet",
		title: "ActionSheet",
		section: "app",
		note: "what holding a thing on a touch screen opens: Copy first, then Copy link, Add to context of…, Use in a project…, Open beside, Comment, Share to…; a \"…\" row opens a list of places with Back",
		render: ActionSheetStory,
		argTypes: {
			title: { control: "text" },
			level: { control: "select", options: ["actions", "places"], label: "List" },
			share: { control: "boolean", label: "Share offered" },
		},
		args: { title: "Launch plan", level: "actions", share: true },
		presets: { Actions: {}, "Use in a project": { level: "places" }, "No share": { share: false } },
	}),
];
