import { defineStory } from "../story.ts";
import AutomationsHealthStory from "./AutomationsHealthStory.svelte";

const section = "data";
const states = { control: "select" as const, options: ["mixed", "all up"] };

export default [
	defineStory({
		component: "ChecksView",
		title: "ChecksView",
		section,
		note: "health checks: flows with a health block; old flows show until cut-over, marked with their source",
		render: AutomationsHealthStory,
		frame: { width: 760 },
		argTypes: { state: states, empty: { control: "boolean", label: "Empty" } },
		args: { kind: "ChecksView", state: "mixed", empty: false },
		presets: { Mixed: {}, "All up": { state: "all up" }, Empty: { empty: true } },
	}),
	defineStory({
		component: "HeartbeatsView",
		title: "HeartbeatsView",
		section,
		note: "heartbeats: a job pings its URL; a missed ping turns it late, then missed",
		render: AutomationsHealthStory,
		frame: { width: 760 },
		argTypes: { state: states, empty: { control: "boolean", label: "Empty" } },
		args: { kind: "HeartbeatsView", state: "mixed", empty: false },
		presets: { Mixed: {}, "All up": { state: "all up" }, Empty: { empty: true } },
	}),
	defineStory({
		component: "HealthSummary",
		title: "HealthSummary",
		section,
		note: "what a status page made of the checks shows: the worst status and a message when one is not up",
		render: AutomationsHealthStory,
		frame: { width: 760 },
		argTypes: { state: states },
		args: { kind: "HealthSummary", state: "mixed" },
		presets: { Down: {}, "All up": { state: "all up" } },
	}),
];
