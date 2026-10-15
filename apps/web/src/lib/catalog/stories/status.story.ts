import { defineStory } from "../story.ts";
import StatusStory from "./StatusStory.svelte";

const section = "status";
const states = ["operational", "degraded", "down", "maintenance", "unknown"];

export default [
	defineStory({
		component: "StatusBanner",
		title: "StatusBanner",
		section,
		note: "the sentence at the top of a public status page: the worst component, as a word with its tone",
		render: StatusStory,
		argTypes: { state: { control: "select", options: states } },
		args: { kind: "StatusBanner", state: "operational" },
		presets: Object.fromEntries(states.map((s) => [s, { state: s }])),
	}),
	defineStory({
		component: "StatusComponentRow",
		title: "StatusComponentRow",
		section,
		note: "a component with its state and 90 days of checks; days before the run retention have no data",
		render: StatusStory,
		argTypes: { state: { control: "select", options: states } },
		args: { kind: "StatusComponentRow", state: "operational" },
		presets: Object.fromEntries(states.map((s) => [s, { state: s }])),
	}),
	defineStory({
		component: "IncidentCard",
		title: "IncidentCard",
		section,
		note: "an open incident with its latest update and a link; on the incident's page every update shows",
		render: StatusStory,
		argTypes: {
			incidentStatus: { control: "select", options: ["investigating", "identified", "monitoring", "resolved"] },
			impact: { control: "select", options: ["minor", "major", "critical"] },
			allUpdates: { control: "boolean", label: "All updates" },
		},
		args: { kind: "IncidentCard", incidentStatus: "identified", impact: "major", allUpdates: false },
		presets: { Open: {}, Resolved: { incidentStatus: "resolved", impact: "minor" }, "All updates": { allUpdates: true } },
	}),
	defineStory({
		component: "MaintenanceCard",
		title: "MaintenanceCard",
		section,
		note: "a maintenance window in progress, scheduled, or completed",
		render: StatusStory,
		argTypes: { maintenance: { control: "select", options: ["in progress", "scheduled", "completed"] } },
		args: { kind: "MaintenanceCard", maintenance: "in progress" },
		presets: { "In progress": {}, Scheduled: { maintenance: "scheduled" }, Completed: { maintenance: "completed" } },
	}),
];
