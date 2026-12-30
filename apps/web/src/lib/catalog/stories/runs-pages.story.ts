import { defineStory } from "../story.ts";
import RunsPagesStory from "./RunsPagesStory.svelte";

export default [
	defineStory({
		component: "RunsPages",
		title: "Runs pages",
		section: "app",
		note: "wave 9 (W42, W43, W44): the overview with a failed run's diagnosis, its fixes and Summarise this week; a run's page with its steps, moves and log; Runs › Running with every project's servers and apps",
		render: RunsPagesStory,
		argTypes: {
			view: { control: "select", options: ["overview", "detail", "running"], label: "View" },
			phone: { control: "boolean", label: "Phone" },
			runTab: { control: "select", options: ["steps", "log", "artifacts"], label: "Run page tab" },
		},
		args: { view: "overview", phone: false, runTab: "steps" },
		presets: { Overview: {}, "Run page": { view: "detail" }, "Run page, artifacts": { view: "detail", runTab: "artifacts" }, Running: { view: "running" }, "Run page on a phone": { view: "detail", phone: true } },
	}),
];
