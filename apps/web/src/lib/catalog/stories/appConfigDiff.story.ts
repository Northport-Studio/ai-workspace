import { defineStory } from "../story.ts";
import AppConfigDiffStory from "./AppConfigDiffStory.svelte";

export default [
	defineStory({
		component: "AppConfigDiff",
		title: "AppConfigDiff",
		section: "apps",
		note: "app changes an agent proposed, on a goal's Apps tab: A for a new app, M for a changed one, the fields as + / − lines against the config that applies now, the secrets it needs by name, and Apply / Reject",
		render: AppConfigDiffStory,
		surface: "paper",
		argTypes: { sample: { control: "select", options: ["Proposed", "Changed", "Applying"], label: "State" }, readOnly: { control: "boolean" } },
		args: { sample: "Proposed", readOnly: false },
		presets: { Proposed: {}, Changed: { sample: "Changed" }, Applying: { sample: "Applying" }, "Viewer's": { readOnly: true } },
	}),
];
