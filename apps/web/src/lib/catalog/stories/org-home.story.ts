import { defineStory } from "../story.ts";
import NewProjectStory from "./NewProjectStory.svelte";
import OrgHomeStory from "./OrgHomeStory.svelte";

export default [
	defineStory({
		component: "OrgHome",
		title: "OrgHome",
		section: "app",
		note: "the org home (O3) at /[org]/all: project cards (drag to reorder, ⋯ → Duplicate or Archive with Undo), #m-new, the Archived fold, shared tiles, agents, next runs, machines, the home.card slot (O34) and activity; first-run, guest and phone",
		render: OrgHomeStory,
		frame: { height: 900 },
		argTypes: { state: { control: "select", options: ["ready", "empty", "guest", "loading", "error"] }, phone: { control: "boolean" }, modCard: { control: "boolean" } },
		args: { state: "ready", phone: false, modCard: false },
		presets: {
			Ready: {},
			"With a mod card": { modCard: true },
			"First run": { state: "empty" },
			Guest: { state: "guest" },
			Phone: { phone: true },
			Loading: { state: "loading" },
			Error: { state: "error" },
		},
	}),
	defineStory({
		component: "NewProjectDialog",
		title: "NewProjectDialog",
		section: "app",
		note: "New project (O5): name and key (a taken key offers the free one), template, parts, repos with branches, what it may use (machines, agent accounts, secrets) and the summary; ⌘↵ creates; a phone gets the sheet in steps",
		render: NewProjectStory,
		frame: { height: 820 },
		argTypes: {
			state: { control: "select", options: ["blank", "template", "taken", "offline"] },
			phone: { control: "boolean" },
			step: { control: "select", options: ["basics", "parts", "repos", "grants", "review"] },
		},
		args: { state: "template", phone: false, step: "basics" },
		presets: {
			"From a template": {},
			Blank: { state: "blank" },
			"Key taken": { state: "taken" },
			"No machine online": { state: "offline" },
			"Phone · basics": { phone: true },
			"Phone · repos": { phone: true, step: "repos" },
			"Phone · access": { phone: true, step: "grants" },
			"Phone · review": { phone: true, step: "review" },
		},
	}),
];
