import { defineStory } from "../story.ts";
import GoalStory from "./GoalStory.svelte";

const section = "app";

export default [
	defineStory({
		component: "GoalAlwaysAsk",
		title: "GoalAlwaysAsk",
		section,
		note: "the work composer's Goal mode: what the goal's agent always asks about, also on autopilot; chips are removable, the spend limit's amount is edited in place, + Add types a custom one",
		render: GoalStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Default", "Custom", "Empty"], label: "Items" }, disabled: { control: "boolean" } },
		args: { kind: "GoalAlwaysAsk", sample: "Default", disabled: false },
		presets: { Default: {}, Custom: { sample: "Custom" }, Empty: { sample: "Empty" }, Disabled: { disabled: true } },
	}),
	defineStory({
		component: "GoalAutonomy",
		title: "GoalAutonomy",
		section,
		note: "Goal mode, at the right of the modes: Ask me before deciding (every open decision waits) or Autopilot (decides and writes each assumption down); the menu gives each a one-line hint",
		render: GoalStory,
		surface: "deep",
		argTypes: { autonomy: { control: "select", options: ["ask", "autopilot"] }, disabled: { control: "boolean" } },
		args: { kind: "GoalAutonomy", autonomy: "ask", disabled: false },
		presets: { Ask: {}, Autopilot: { autonomy: "autopilot" } },
		frame: { height: 260 },
	}),
	defineStory({
		component: "GoalSteps",
		title: "GoalSteps",
		section,
		note: "What happens next, under Home's composer in Goal mode: Decisions, Design, Stages, Until met",
		render: GoalStory,
		surface: "deep",
		argTypes: {},
		args: { kind: "GoalSteps" },
	}),
	defineStory({
		component: "PlanChangeCard",
		title: "PlanChangeCard",
		section,
		note: "a goal's agent changed the plan from a note in the chat: + added, − removed, → changed, why it was applied, and Undo; under its message in the goal's chat and in the goal's Activity",
		render: GoalStory,
		surface: "deep",
		argTypes: { sample: { control: "select", options: ["Applied", "Undone"], label: "State" } },
		args: { kind: "PlanChangeCard", sample: "Applied" },
		presets: { Applied: {}, Undone: { sample: "Undone" } },
	}),
];
