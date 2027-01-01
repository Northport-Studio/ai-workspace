import { defineStory, type Story } from "../story.ts";
import CodeAppStory from "./CodeAppStory.svelte";

// W8: the Code app's depth (plan A19–A22).
const section = "code";

const stories: Story[] = [
	defineStory({
		component: "SuggestionBar",
		title: "SuggestionBar (Code app)",
		section,
		note: "an agent's inline suggestion over the editor (A19): the lines it removes struck, the ones it adds after; Accept (⌥⏎), Reject (⌥⌫), Ask about this, ⌥[ / ⌥] walk the file's open ones",
		render: CodeAppStory,
		argTypes: { phone: { control: "boolean", label: "Phone" } },
		args: { kind: "SuggestionBar", phone: false },
		presets: { Default: {}, Phone: { phone: true } },
	}),
	defineStory({
		component: "CodeBottomPanel",
		title: "CodeBottomPanel (Code app)",
		section,
		note: "the Code app's bottom panel (A20–A22): Problems from the editor and the project's test runs with the agent's run fixing them; the worktree's terminal on its machine; Git comparing the branch with main, Push and Open PR",
		render: CodeAppStory,
		argTypes: { panel: { control: "select", options: ["problems", "terminal", "git"], label: "Tab" }, pr: { control: "boolean", label: "PR open" }, makeItemOpen: { control: "boolean", label: "Make item open" }, phone: { control: "boolean", label: "Phone" } },
		args: { kind: "CodeBottomPanel", panel: "problems", pr: false, makeItemOpen: false, phone: false },
		presets: { Problems: {}, Terminal: { panel: "terminal" }, "Git compare": { panel: "git" }, "Git with PR": { panel: "git", pr: true }, "Make item from the PR": { panel: "git", pr: true, makeItemOpen: true } },
	}),
];

export default stories;
