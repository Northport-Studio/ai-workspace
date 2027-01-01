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
			docPicker: { control: "boolean", label: "Insert into a doc open" },
		},
		args: { view: "overview", phone: false, runTab: "steps", docPicker: false },
		presets: { Overview: {}, "Run page": { view: "detail" }, "Run page, artifacts": { view: "detail", runTab: "artifacts" }, "Run page, insert into a doc": { view: "detail", docPicker: true }, Running: { view: "running" }, "Run page on a phone": { view: "detail", phone: true } },
	}),
];
