import { defineStory } from "../story.ts";
import FlowEditorStory from "./FlowEditorStory.svelte";

export default [
	defineStory({
		component: "FlowEditor",
		title: "FlowEditor",
		section: "data",
		note: "the flow editor (A58): an automation's steps as Pane's step pipeline with + between them, its triggers, inputs and button, the selected part's fields beside it, problems FlowBundle finds, and the bundle's files",
		render: FlowEditorStory,
		frame: { width: 820, height: 820 },
		argTypes: { state: { control: "select", options: ["step", "triggers", "problem", "new", "files"] } },
		args: { state: "step" },
		presets: { Step: {}, Triggers: { state: "triggers" }, Problem: { state: "problem" }, New: { state: "new" }, Files: { state: "files" } },
	}),
];
