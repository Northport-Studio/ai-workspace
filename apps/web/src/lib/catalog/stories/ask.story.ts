import { defineStory } from "../story.ts";
import AskPanelStory from "./AskPanelStory.svelte";

export default [
	defineStory({
		component: "AskPanel",
		title: "AskPanel",
		section: "objects",
		note: "the Ask panel (W39, ⌘J): Looking at chips from the page, the question and answer, Open in Chat",
		render: AskPanelStory,
		frame: { width: 420, height: 600 },
		argTypes: { answered: { control: "boolean" } },
		args: { part: "panel", answered: true },
		presets: { Answered: {}, Empty: { answered: false } },
	}),
	defineStory({ component: "LookingAtRow", title: "LookingAtRow", section: "objects", note: "what Ask is looking at: drop a chip, put it back", render: AskPanelStory, frame: { width: 420, height: 120 }, argTypes: {}, args: { part: "row" }, presets: { Chips: {} } }),
];
