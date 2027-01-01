import { defineStory } from "../story.ts";
import ItemsConvoStory from "./ItemsConvoStory.svelte";

export default [
	defineStory({
		component: "ItemConversation",
		title: "Item conversation and work",
		section: "app",
		note: "wave 8 on the item page (F51, W10, W12, W16, W19): the composer with attachments, the item conversation with the agent's live turn, the Plan tab waiting for approval, the next step bar held by a blocking item, Screens and Raw",
		render: ItemsConvoStory,
		argTypes: {
			view: { control: "select", options: ["conversation", "composer", "plan", "next-step", "screens", "raw", "canvas", "references"], label: "View" },
			phone: { control: "boolean", label: "Phone" },
			exampleOpen: { control: "boolean", label: "Example open" },
		},
		args: { view: "conversation", phone: false, exampleOpen: false },
		presets: {
			Conversation: {},
			"Composer with attachments": { view: "composer" },
			"Plan tab": { view: "plan" },
			"Next step and PR": { view: "next-step" },
			Screens: { view: "screens" },
			Raw: { view: "raw" },
			Canvas: { view: "canvas" },
			"Conversation on a phone": { phone: true },
			"References, models and examples": { view: "references" },
			"Research example opened here": { view: "references", exampleOpen: true },
		},
	}),
];
