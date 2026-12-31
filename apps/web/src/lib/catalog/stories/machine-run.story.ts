import { defineStory } from "../story.ts";
import MachineRunStory from "./MachineRunStory.svelte";

export default [
	defineStory({
		component: "MachineRunSettings",
		title: "Machine run settings",
		section: "settings",
		note: "Settings → Machines → a machine: Hosting (opens its dialog), Agents at once, Direct address with its status, and Rotate token… (asks first, then shows the new token once)",
		render: MachineRunStory,
		surface: "deep",
		argTypes: { hosting: { control: "boolean", label: "Hosting on" }, direct: { control: "select", options: ["ok", "unverified", "unreachable", "none"], label: "Direct address" } },
		args: { kind: "Settings", hosting: true, direct: "ok" },
		presets: { Default: {}, "Hosting off": { hosting: false }, Unreachable: { direct: "unreachable" }, "No direct address": { direct: "none", hosting: false } },
	}),
	defineStory({
		component: "HostingDialog",
		title: "Hosting dialog",
		section: "settings",
		note: "a machine's hosting: serve apps, its domain and DNS records, TLS, most apps at once, a free subdomain and how the edge reaches it, whether it takes workspaces",
		render: MachineRunStory,
		argTypes: {},
		args: { kind: "Hosting" },
	}),
	defineStory({
		component: "RotatedTokenDialog",
		title: "New machine token",
		section: "settings",
		note: "after Rotate token…: the new token, shown once; an offline machine gets the command to connect it again",
		render: MachineRunStory,
		argTypes: { delivered: { control: "boolean", label: "Machine was online" } },
		args: { kind: "Rotated", delivered: true },
		presets: { Online: {}, Offline: { delivered: false } },
	}),
];
