import { defineStory } from "../story.ts";
import AppPageStory from "./AppPageStory.svelte";

const section = "data";

export default [
	defineStory({
		component: "AppPage",
		title: "AppPage",
		section,
		note: "a hosted app's own page (A71): Deploy and Move… in its header, then Overview, Logs, Config (app.yaml), Ports and Data tabs; on a phone the tabs scroll",
		render: AppPageStory,
		frame: { width: 820, height: 760 },
		argTypes: {
			tab: { control: "select", options: ["overview", "logs", "config", "ports", "data"] },
			state: { control: "select", options: ["live", "crashing", "edited", "deploying"] },
			phone: { control: "boolean" },
		},
		args: { kind: "AppPage", tab: "overview", state: "live", phone: false },
		presets: {
			Overview: {},
			Logs: { tab: "logs" },
			Config: { tab: "config" },
			"Config edited": { tab: "config", state: "edited" },
			Ports: { tab: "ports" },
			Data: { tab: "data" },
			Crashing: { state: "crashing" },
			Deploying: { state: "deploying" },
			Phone: { phone: true },
		},
	}),
	defineStory({
		component: "AppsPhone",
		title: "AppsPhone",
		section,
		note: "the Apps page on a phone (A73): one column of rows; the picked app's panel opens in a bottom sheet with Open page",
		render: AppPageStory,
		frame: { width: 340, height: 760 },
		argTypes: { sheet: { control: "boolean" } },
		args: { kind: "AppsPhone", sheet: true },
		presets: { Sheet: {}, List: { sheet: false } },
	}),
];
