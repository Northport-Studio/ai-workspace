import { defineStory } from "../story.ts";
import AgentWorkStory from "./AgentWorkStory.svelte";

export default [
	defineStory({
		component: "AgentWork",
		title: "AgentWork",
		section: "data",
		note: "agent work on objects (A32, A59, A60): what agents are making in an app (BeingMade), the secrets an automation still needs, a doc's Start work (plan or prototype), the test-run banner that posts only to you, the automation draft composer and an agent's diff chips with Keep changes",
		render: AgentWorkStory,
		frame: { width: 900, height: 900 },
		argTypes: { problems: { control: "boolean" } },
		args: { problems: false },
		presets: { Changes: {}, "Invalid flow": { problems: true } },
	}),
];
