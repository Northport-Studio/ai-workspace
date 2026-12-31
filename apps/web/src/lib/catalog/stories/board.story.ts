import { defineStory } from "../story.ts";
import BoardStory from "./BoardStory.svelte";

const section = "app";

export default [
	defineStory({
		component: "BoardCard",
		title: "BoardCard",
		section,
		note: "a card on a board: its kind, title, latest screenshot, report.md and its buttons; dragging it to another column does the same as a button",
		render: BoardStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Decision", "Urgent", "Plan", "Ready", "Working", "Done", "No account"], label: "Card" }, readOnly: { control: "boolean" } },
		args: { kind: "card", sample: "Plan", readOnly: false },
		presets: { Decision: { sample: "Decision" }, Urgent: { sample: "Urgent" }, Plan: { sample: "Plan" }, Ready: { sample: "Ready" }, Working: { sample: "Working" }, Done: { sample: "Done" }, "No account": { sample: "No account" } },
	}),
];
