import { defineStory } from "../story.ts";
import GoalBlockStory from "./GoalBlockStory.svelte";

export default defineStory({
	component: "GoalBlock",
	title: "GoalBlock",
	section: "canvas",
	note: "a goal on the board (Add → Goal, or `yard-canvas goal <gol_…>`): its status, autonomy and stage, the criteria bar (met green, the running stage's open ones blue), the stage strip, the question it waits on, and Pause/Resume, Preview (the running stage's project) and Open the goal",
	render: GoalBlockStory,
	surface: "canvas",
	argTypes: {
		state: { control: "select", options: ["needs-you", "working", "paused", "met", "loading", "gone"], label: "State" },
		autonomy: { control: "select", options: ["ask", "autopilot"] },
		question: { control: "boolean", label: "Open question" },
		preview: { control: "boolean", label: "Stage running (Preview)" },
		canEdit: { control: "boolean", label: "Can edit" },
		busy: { control: "boolean" },
	},
	args: { state: "needs-you", autonomy: "ask", question: true, preview: true, canEdit: true, busy: false },
	presets: {
		"Needs you": {},
		Working: { state: "working", question: false, autonomy: "autopilot" },
		Paused: { state: "paused", question: false },
		"Goal met": { state: "met", question: false, preview: false },
		Viewer: { canEdit: false },
		Loading: { state: "loading" },
		Gone: { state: "gone" },
	},
});
