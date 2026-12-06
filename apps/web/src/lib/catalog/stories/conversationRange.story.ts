import { defineStory } from "../story.ts";
import ConversationRangeStory from "./ConversationRangeStory.svelte";

export default [
	defineStory({
		component: "ConversationRange",
		title: "ConversationRange",
		section: "app",
		note: "a conversation dropped on a composer: which of its messages go in (the last 50, today's, from one on, picked ones, one thread, between two days), with how many that is; Enter or Add adds it, Escape or Cancel takes it back out",
		render: ConversationRangeStory,
		frame: { width: 560 },
		argTypes: { choice: { control: "select", options: ["recent", "today", "from", "selected", "thread", "dates"], label: "Choice" }, loading: { control: "boolean", label: "Reading" }, editing: { control: "boolean", label: "Reopened from its chip" } },
		args: { choice: "recent", loading: false, editing: false },
		presets: { Recent: {}, Selected: { choice: "selected" }, Thread: { choice: "thread" }, Dates: { choice: "dates" }, Reading: { loading: true } },
	}),
];
