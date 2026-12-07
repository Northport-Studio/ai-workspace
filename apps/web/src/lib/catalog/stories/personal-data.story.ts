import { defineStory } from "../story.ts";
import PersonalDataPopoverStory from "./PersonalDataPopoverStory.svelte";

export default [
	defineStory({
		component: "PersonalDataPopover",
		title: "PersonalDataPopover",
		section: "app",
		note: "a dropped thing's personal-data chip in the composer: which fields are hidden, Ask each time / This chat / Never (Never is kept per member), Not a guarantee and Report a leak",
		render: PersonalDataPopoverStory,
		argTypes: { choice: { control: "select", options: ["ask", "chat", "never"], label: "Choice" }, draft: { control: "boolean", label: "Chat not sent yet" }, open: { control: "action", target: "open" } },
		args: { choice: "ask", draft: false, open: true },
		presets: { "Ask each time": {}, "This chat": { choice: "chat" }, Never: { choice: "never" }, "New chat": { draft: true } },
	}),
];
