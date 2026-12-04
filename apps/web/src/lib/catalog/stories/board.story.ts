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
	defineStory({
		component: "BoardColumn",
		title: "BoardColumn",
		section,
		note: "a column of a board: its name as a status (icon and word) and its count; For you adds the review cap; a card dragged here says where it lands",
		render: BoardStory,
		surface: "deep",
		argTypes: { accent: { control: "boolean", label: "For you" }, empty: { control: "boolean", label: "No cards" } },
		args: { kind: "column", accent: true, empty: false },
		presets: { "For you": {}, Other: { accent: false }, Empty: { accent: false, empty: true } },
	}),
	defineStory({
		component: "ReportPanel",
		title: "ReportPanel",
		section,
		note: "a card's work beside the board: report.md, screenshots and checks, Changes and Chat, during the work too",
		render: BoardStory,
		surface: "deep",
		argTypes: { reportState: { control: "select", options: ["read", "loading", "none", "error"], label: "Report" } },
		args: { kind: "panel", reportState: "read" },
		presets: { Read: {}, Loading: { reportState: "loading" }, "No report": { reportState: "none" }, Error: { reportState: "error" } },
		frame: { height: 620 },
	}),
	defineStory({
		component: "PlanChangeCard",
		title: "PlanChangeCard",
		section,
		note: "an agent changed the plan from a note in the chat: + added, − removed, → changed, why it was applied, and Undo",
		render: BoardStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Applied", "Undone"], label: "State" } },
		args: { kind: "plan-change", sample: "Applied" },
		presets: { Applied: {}, Undone: { sample: "Undone" } },
	}),
];
