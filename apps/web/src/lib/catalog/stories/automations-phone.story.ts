import { defineStory } from "../story.ts";
import AutomationsPhoneStory from "./AutomationsPhoneStory.svelte";

/* A66: Automations on a phone (390 px): the list, the picked one in a bottom sheet, and a run's page. */
export default [
	defineStory({
		component: "AutomationsPhone",
		title: "AutomationsPhone",
		section: "data",
		note: "Automations on a phone (A66): the list in one column; a picked automation opens in a bottom sheet, its runs linking to their page",
		render: AutomationsPhoneStory,
		frame: { width: 390, height: 844 },
		argTypes: { view: { control: "select", options: ["list", "sheet"] } },
		args: { view: "list" },
		presets: { List: {}, Sheet: { view: "sheet" } },
	}),
	defineStory({
		component: "RunDetail",
		title: "RunDetail",
		section: "data",
		note: "one automation run (A66): its status, trigger and time; Approve for a run that waits and Stop for a live one; each step's outcome, how long it took and its error, and the steps not reached",
		render: AutomationsPhoneStory,
		frame: { width: 390, height: 844 },
		argTypes: { state: { control: "select", options: ["waiting", "passed", "failed"] } },
		args: { view: "run", state: "waiting" },
		presets: { Waiting: {}, Passed: { state: "passed" }, Failed: { state: "failed" } },
	}),
];
