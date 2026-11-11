import { defineStory } from "../story.ts";
import AgentsSettingsStory from "./AgentsSettingsStory.svelte";

export default [
	defineStory({
		component: "ReviewerStatus",
		title: "ReviewerStatus",
		section: "container",
		note: "the workspace's reviewer (Who reviews) on a project's diff, in the Changes tab's toolbar: reviewing, the line comments it left, or why it could not review; nothing waits on it",
		render: AgentsSettingsStory,
		argTypes: { review: { control: "select", options: ["reviewing", "done", "none", "failed"], label: "Review" } },
		args: { kind: "ReviewerStatus", review: "reviewing" },
		presets: { Reviewing: {}, Comments: { review: "done" }, "No comments": { review: "none" }, Failed: { review: "failed" } },
	}),
	defineStory({
		component: "GoalAlwaysAsk",
		title: "Ask before (workspace)",
		section: "app",
		note: "workspace settings → Agents: Who builds, Who reviews, Accounts and Ask before, the same list as a goal's Always asks without its box (Merging to main is offered back once removed); changes save as they are made",
		render: AgentsSettingsStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Default", "Custom", "Empty"], label: "Items" }, disabled: { control: "boolean" } },
		args: { kind: "AskBefore", sample: "Default", disabled: false },
		presets: { Default: {}, Custom: { sample: "Custom" }, "Merging removed": { sample: "Empty" }, Viewer: { disabled: true } },
	}),
];
