import { defineStory } from "../story.ts";
import ProjectHomeStory from "./ProjectHomeStory.svelte";

export default defineStory({
	component: "ProjectHome",
	title: "ProjectHome",
	section: "app",
	note: "the project home (O7): storage strip, prototypes, items with the cycle, docs, worktrees with #m-tree and #m-branch-new, apps, automations (from org), activity; #m-run and the Playtest flow (O53)",
	render: ProjectHomeStory,
	frame: { height: 900 },
	argTypes: {
		state: { control: "select", options: ["ready", "empty", "offline", "running", "loading", "error"] },
		playtest: { control: "select", options: ["none", "live", "stopped", "none-yet"] },
	},
	args: { state: "ready", playtest: "none" },
	presets: {
		Ready: {},
		Empty: { state: "empty" },
		"Machine offline": { state: "offline" },
		"Running locally": { state: "running" },
		Loading: { state: "loading" },
		Error: { state: "error" },
		"Playtest link": { playtest: "live" },
		"Playtest, stopped": { playtest: "stopped" },
		"Playtest, nothing yet": { playtest: "none-yet" },
	},
});
