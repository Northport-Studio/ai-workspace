import { defineStory } from "../story.ts";
import ModDetailStory from "./ModDetailStory.svelte";

const section = "app";
const tabs = ["overview", "setup", "how", "rules", "settings", "data", "keys", "webhooks", "runs", "manifest"];

export default [
	defineStory({
		component: "ModDetail",
		title: "ModDetail",
		section,
		note: "the mod page (O32): its header, the ten tabs, a draft with its diff and Approve, sealed keys, runs as rows, mod.json read-only",
		render: ModDetailStory,
		frame: { height: 900 },
		argTypes: { page: { control: "select", options: tabs }, state: { control: "select", options: ["ready", "loading"] } },
		args: { kind: "ModDetail", page: "overview", state: "ready" },
		presets: {
			Overview: {},
			Setup: { page: "setup" },
			"How it works": { page: "how" },
			Rules: { page: "rules" },
			Settings: { page: "settings" },
			Data: { page: "data" },
			Keys: { page: "keys" },
			Webhooks: { page: "webhooks" },
			Runs: { page: "runs" },
			"mod.json": { page: "manifest" },
			Loading: { state: "loading" },
		},
	}),
	defineStory({
		component: "PublishPage",
		title: "PublishPage",
		section,
		note: "Publish a mod (O32): the GitHub target, who can install it, the version, and the checks before it goes out",
		render: ModDetailStory,
		frame: { height: 900 },
		argTypes: { state: { control: "select", options: ["ready", "loading"] } },
		args: { kind: "PublishPage", state: "ready" },
		presets: { Ready: {}, Loading: { state: "loading" } },
	}),
];
