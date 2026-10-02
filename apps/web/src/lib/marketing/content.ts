/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard · AI workspace for planning software and shipping it with agents",
	description:
		"Yard is a shared canvas where teams collect context, turn it into a spec, and have AI coding agents implement it in isolated containers across git worktrees, ending in pull requests you review.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

export const NAV_LINKS: NavLink[] = [
	{ label: "Product", href: "/#product" },
	{ label: "How it works", href: "/#how" },
	{ label: "FAQ", href: "/#faq" },
	{ label: "Docs", href: "https://useyard.app/docs" },
];

export const HERO = {
	pill: "AI WORKSPACES FOR SHIPPING SOFTWARE",
	headline: "Plan on a canvas. Agree on a spec. Agents ship it.",
	lead: "Collect notes, sketches, links and repos on a shared canvas. Select what matters and Yard starts a project in its own container: an agent writes a spec, works across your repos in fresh worktrees and ends with pull requests you review.",
};

export const HOW = {
	eyebrow: "HOW IT WORKS",
	heading: "One workspace, one spec, from idea to merged PR.",
	steps: [
		{
			eyebrow: "01 · CANVAS",
			title: "Collect context",
			body: "Notes, images, links and repos you can highlight down to the line, side by side on one shared canvas.",
		},
		{
			eyebrow: "02 · SPEC",
			title: "Agree on the work",
			body: "Select the blocks that matter and choose Create spec. Edit spec.md together until it says what you mean.",
		},
		{
			eyebrow: "03 · WORK",
			title: "A project per task",
			body: "Each task gets its own worktrees, agent, chat and terminal. Watch the plan as it runs and stop it any time.",
		},
		{
			eyebrow: "04 · REVIEW",
			title: "Pull requests",
			body: "Review the diffs, push the branches, open and merge the pull requests, then delete the project.",
		},
	],
};

export const FEATURES = [
	{
		title: "Everything is git",
		body: "Canvas, specs and uploads are files with history. Revert anything.",
	},
	{
		title: "Your runners, your storage",
		body: "Run on our machines or register your own server or GPU desktop. Files sync to your R2, S3 or GCS bucket.",
	},
	{
		title: "Your agents",
		body: "Sign in to Claude Code, Codex or Cursor once. They run only inside containers.",
	},
];

export const FAQ = [
	{
		q: "What is Yard?",
		a: "Yard is an AI workspace for software teams. You collect notes, sketches, links and repositories on a shared canvas, select what matters, and Yard opens a project in an isolated container, where an AI coding agent drafts a spec, implements it across git worktrees, and leaves pull requests for you to review.",
	},
	{
		q: "Which AI coding agents does Yard work with?",
		a: "Claude Code, Codex and Cursor. Each person signs in with their own agent account, and agents run only inside containers on a runner, never on your laptop and never on Yard's API.",
	},
	{
		q: "Where does my code run and where is it stored?",
		a: "On a runner: a machine you register (a server, a cloud VM, or a desktop with a GPU) or one of ours. Every workspace is its own POSIX user and every task its own container. Files are also backed up to a bucket you choose on Cloudflare R2, Amazon S3 or Google Cloud Storage.",
	},
	{
		q: "How does Yard work with GitHub?",
		a: "Install the Yard GitHub App on your organization and connect your own GitHub account. Agents never push: you push branches, open and merge pull requests from Yard, and they are made as you.",
	},
	{
		q: "Can my team work on the same canvas at once?",
		a: "Yes. Canvases, notes and specs are edited together in real time, with cursors and presence. Everything is also plain files under git, so you can see history and revert.",
	},
	{
		q: "What happens when the agent is missing context?",
		a: "It asks. Questions show up in the task's chat as a short form, the task is marked as needing input, and the person who started the work is notified.",
	},
];

export const FOOTER_LINKS: NavLink[] = [
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];
