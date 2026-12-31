import { defineStory } from "../story.ts";
import AgentsSettingsStory from "./AgentsSettingsStory.svelte";

export default [
	defineStory({
		component: "AskBeforeField",
		title: "Ask before (workspace)",
		section: "app",
		note: "workspace settings → Agents: Who builds, Who reviews, Accounts and Ask before (Merging to main is offered back once removed); changes save as they are made",
		render: AgentsSettingsStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Default", "Custom", "Empty"], label: "Items" }, disabled: { control: "boolean" } },
		args: { kind: "AskBefore", sample: "Default", disabled: false },
		presets: { Default: {}, Custom: { sample: "Custom" }, "Merging removed": { sample: "Empty" }, Viewer: { disabled: true } },
	}),
];
