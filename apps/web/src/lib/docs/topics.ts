/**
 * The docs by goal: the hub's cards and the sidebar's groups. Every page of `docs/public` is in exactly one topic
 * (`docs.ts` stops the build otherwise), so every page is linked from the hub.
 */
import type { IconName } from "@yard/shared/ui";

export interface DocTopic {
	id: string;
	label: string;
	icon: IconName;
	/** One line under the label on the hub. */
	blurb: string;
	/** The pages in reading order; the hub shows the first few. */
	slugs: readonly string[];
	/** Pages whose slug starts with this are in the topic too, after `slugs` (the error codes). */
	prefix?: string;
	/** The hub's "Look something up" row instead of "Explore by what you want to do". */
	lookup?: boolean;
}

export const TOPICS: readonly DocTopic[] = [
	{
		id: "start",
		label: "Get started",
		icon: "home",
		blurb: "What Yard is, setting up your organization and your first project.",
		slugs: ["what-is-yard", "getting-started", "tutorials/first-project", "tutorials/canvas-basics", "tutorials/pointing-agents", "examples", "tips"],
	},
	{
		id: "projects",
		label: "Projects and agents",
		icon: "message-square",
		blurb: "Projects and their chat, agents and their tasks, reviewing and pushing.",
		slugs: [
			"features/projects-and-specs",
			"projects/project-home",
			"projects/templates",
			"projects/grants",
			"features/chat",
			"features/agents",
			"features/items",
			"features/runs",
			"features/local-models",
			"projects/agents-calling-agents",
			"projects/another-computer",
			"features/start-from-a-selection",
			"features/repositories-and-git",
			"features/code",
			"features/history",
			"features/terminals",
			"features/ports",
		],
	},
	{
		id: "context",
		label: "Context",
		icon: "layers",
		blurb: "Give an agent docs, charts, files and other projects, and nothing else.",
		slugs: ["context/drag-in", "context/charts", "context/what-the-ai-gets", "features/groups-and-contexts", "features/link-blocks"],
	},
	{
		id: "finding",
		label: "Finding things",
		icon: "search",
		blurb: "Everything in one list, ⌘K from anywhere, files and your inbox.",
		slugs: ["features/everything", "features/search", "features/files", "features/inbox"],
	},
	{
		id: "mods",
		label: "Mods",
		icon: "puzzle",
		blurb: "Add-ons and integrations anyone can make. Use one by Yard, add one from GitHub, have AI make one, and publish your own.",
		slugs: [
			"mods/mods",
			"mods/by-yard",
			"features/entities",
			"mods/make-with-ai",
			"mods/drafts",
			"mods/config-files",
			"mods/setup",
			"mods/personal-data",
			"mods/report-broken",
			"mods/from-github",
			"mods/publish",
			"mods/reference",
			"mods/views",
			"mods/examples/pulse",
		],
	},
	{
		id: "plans",
		label: "Docs and plans",
		icon: "file-text",
		blurb: "Write together, plan the work and prototype it.",
		slugs: ["features/canvas", "features/docs", "features/research", "features/notes", "features/plan", "features/prototypes", "features/studio", "features/calendar", "features/comments", "features/photos"],
	},
	{
		id: "ship",
		label: "After you ship",
		icon: "activity",
		blurb: "Automations, status pages, feedback and asking why something broke.",
		slugs: [
			"features/automations",
			"features/actions",
			"features/monitors",
			"features/status-pages",
			"features/investigations",
			"features/stats",
			"features/feedback",
			"features/feedback-inbox",
			"features/test-baselines",
			"features/test-progress",
			"features/integrations",
		],
	},
	{
		id: "computers",
		label: "Computers",
		icon: "monitor",
		blurb: "Where agents run: Yard Desktop on your own machine, or a server.",
		slugs: ["computers/what-a-computer-is", "computers/machines", "computers/another-computer", "computers/remote-box", "features/run-locally", "install/desktop", "install/phone", "install/runner", "computers/hosting", "features/apps", "install/cli"],
	},
	{
		id: "self-hosting",
		label: "Self-hosting",
		icon: "server",
		blurb: "Run all of Yard yourself, behind the proxy you already have.",
		slugs: ["computers/server", "install/behind-proxy", "install/behind-caddy", "install/behind-nginx", "install/behind-traefik", "install/behind-manual", "install/coolify"],
	},
	{
		id: "team",
		label: "Team and account",
		icon: "users",
		blurb: "Invite people, roles, your preferences, keys and storage.",
		slugs: ["features/sharing-and-roles", "features/account-preferences", "features/features", "features/api-keys", "features/storage"],
	},
	{
		id: "reference",
		label: "Reference",
		icon: "code",
		blurb: "The yard CLI, mod.json, the view schema, the API and shortcuts.",
		slugs: ["reference/cli", "reference/yard-toml", "mods/reference", "mods/views", "api", "reference/hotkeys"],
		lookup: true,
	},
	{
		id: "fix",
		label: "Fix a problem",
		icon: "triangle-alert",
		blurb: "Each YRD-… error code, what it means and what to do, step by step.",
		slugs: [],
		prefix: "troubleshooting/",
		lookup: true,
	},
];

/** The hub's first row: the jobs people come to the docs for most. */
export const POPULAR_TASKS: readonly { label: string; slug: string; hash?: string }[] = [
	{ label: "Start a project from a task", slug: "features/projects-and-specs" },
	{ label: "Add a mod from GitHub", slug: "mods/from-github" },
	{ label: "Connect this computer", slug: "install/desktop" },
	{ label: "Host an app for your team", slug: "computers/hosting" },
];

/** The hub's three ways in, before the topics. */
export const START_CARDS: readonly { kicker: string; title: string; text: string; slug: string; cta: string }[] = [
	{ kicker: "A few minutes", title: "Get started", text: "Set up your organization: your tools, a computer, an AI account and your first project.", slug: "getting-started", cta: "Start here" },
	{ kicker: "Tutorial", title: "Your first project", text: "Ask for a small change, read the plan, check the result and push the branch.", slug: "tutorials/first-project", cta: "Follow along" },
	{ kicker: "Download", title: "Yard on your computer", text: "Yard Desktop for Mac, Windows and Linux. Agents work on your own machine.", slug: "install/desktop", cta: "Download" },
];

/** Which topic each page is in, and where in it; `null` for a page in none (the build stops on it). */
export function topicOf(slug: string): DocTopic | null {
	return TOPICS.find((topic) => topic.slugs.includes(slug)) ?? TOPICS.find((topic) => topic.prefix && slug.startsWith(topic.prefix)) ?? null;
}
