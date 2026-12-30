import { defineStory } from "../story.ts";
import HostedAppsStory from "./HostedAppsStory.svelte";

const section = "data";

export default [
	defineStory({
		component: "AppsList",
		title: "AppsList",
		section,
		note: "hosted apps: address, status, the runner it runs on, 14 days of uptime and what happens to its saves",
		render: HostedAppsStory,
		frame: { width: 800 },
		argTypes: { state: { control: "select", options: ["mixed", "loading", "empty"] } },
		args: { kind: "AppsList", state: "mixed" },
		presets: { Mixed: {}, Loading: { state: "loading" }, Empty: { state: "empty" } },
	}),
	defineStory({
		component: "RunnerTiles",
		title: "RunnerTiles",
		section,
		note: "the org's runners over the apps list: CPU, or disk once nearly full; an offline one offers Wake",
		render: HostedAppsStory,
		frame: { width: 800 },
		argTypes: { state: { control: "select", options: ["mixed", "picked"] } },
		args: { kind: "RunnerTiles", state: "mixed" },
		presets: { Runners: {}, Picked: { state: "picked" } },
	}),
	defineStory({
		component: "DeployPanel",
		title: "DeployPanel",
		section,
		note: "Deploy demo: where it runs (offline runners not pickable), its subdomain and whether it is free, access, saves, then the steps",
		render: HostedAppsStory,
		frame: { width: 420, height: 900 },
		argTypes: {
			state: { control: "select", options: ["free", "taken"] },
			step: { control: "select", options: ["none", "running", "done", "failed"] },
			access: { control: "select", options: ["link", "org", "password"] },
		},
		args: { kind: "DeployPanel", state: "free", step: "running", access: "link" },
		presets: { Deploying: {}, Form: { step: "none" }, Taken: { state: "taken", step: "none" }, Done: { step: "done" }, Failed: { step: "failed" }, Password: { step: "none", access: "password" } },
	}),
];
