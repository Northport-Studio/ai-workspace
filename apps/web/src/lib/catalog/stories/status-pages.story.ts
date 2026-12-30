import { defineStory } from "../story.ts";
import PublicStatusStory from "./PublicStatusStory.svelte";
import StatusPagesStory from "./StatusPagesStory.svelte";
import VaultNamesStory from "./VaultNamesStory.svelte";

const section = "data";
const states = (options: string[]) => ({ state: { control: "select" as const, options } });

export default [
	defineStory({
		component: "StatusPagesList",
		title: "StatusPagesList",
		section,
		note: "the project's status pages on Automations → Status (A63): published or draft, open incidents, and a new page",
		render: StatusPagesStory,
		frame: { width: 360 },
		argTypes: states(["down", "loading"]),
		args: { kind: "StatusPagesList", state: "down" },
		presets: { Pages: {}, Loading: { state: "loading" } },
	}),
	defineStory({
		component: "StatusPageEditor",
		title: "StatusPageEditor",
		section,
		note: "one status page (A63): its overall health and message, components from automations' health blocks and heartbeats, maintenance and subscribers",
		render: StatusPagesStory,
		frame: { width: 760 },
		argTypes: states(["down", "all up", "picking"]),
		args: { kind: "StatusPageEditor", state: "down" },
		presets: { Down: {}, "All up": { state: "all up" }, Picking: { state: "picking" } },
	}),
	defineStory({
		component: "StatusIncidentTimeline",
		title: "IncidentTimeline (status page)",
		section,
		note: "an incident on a status page (A63): what it affects, a new update, \"Draft update\" with the agent's draft (Accept / Edit / Discard), and its timeline newest first",
		render: StatusPagesStory,
		frame: { width: 640 },
		argTypes: states(["down", "all up", "drafting", "drafted", "editing"]),
		args: { kind: "StatusIncidentTimeline", state: "down" },
		presets: { Open: {}, Resolved: { state: "all up" }, Drafting: { state: "drafting" }, Drafted: { state: "drafted" }, Editing: { state: "editing" } },
	}),
	defineStory({
		component: "PublicStatusView",
		title: "PublicStatusView",
		section,
		note: "the public status page (/status/<slug>, no sign-in; w8): the page's mark and title, the overall state, open incidents and maintenance, components with 90 days of uptime bars (30 when narrow), the past 7 days and the subscribe form",
		render: PublicStatusStory,
		frame: { width: 800 },
		argTypes: { state: { control: "select", options: ["degraded", "operational", "quiet"] }, width: { control: "number", min: 320, max: 800, step: 10 } },
		args: { kind: "PublicStatusView", state: "degraded", width: 760 },
		presets: { Degraded: {}, "All up": { state: "operational" }, Phone: { width: 390 } },
	}),
	defineStory({
		component: "StatusPostmortemEditor",
		title: "PostmortemEditor (status page)",
		section,
		note: "a resolved incident's postmortem (A63): its sections, action items, save and publish",
		render: StatusPagesStory,
		frame: { width: 640 },
		argTypes: states(["draft", "published"]),
		args: { kind: "StatusPostmortemEditor", state: "draft" },
		presets: { Draft: {}, Published: { state: "published" } },
	}),
	defineStory({
		component: "LoginsCard",
		title: "LoginsCard",
		section,
		note: "the login vault in Settings → Secrets (A65): each site's sign-in, when it expires and what uses it; sessions stay sealed",
		render: VaultNamesStory,
		frame: { width: 720 },
		argTypes: states(["list", "form", "empty"]),
		args: { kind: "LoginsCard", state: "list" },
		presets: { Logins: {}, "New login": { state: "form" }, Empty: { state: "empty" } },
	}),
	defineStory({
		component: "SecretsCard",
		title: "SecretsCard",
		section,
		note: "named secrets in Settings → Secrets (A65): flows use the name, the value is sealed and never shown",
		render: VaultNamesStory,
		frame: { width: 720 },
		argTypes: states(["list", "form", "member", "empty"]),
		args: { kind: "SecretsCard", state: "list" },
		presets: { Secrets: {}, "New secret": { state: "form" }, Member: { state: "member" }, Empty: { state: "empty" } },
	}),
];
