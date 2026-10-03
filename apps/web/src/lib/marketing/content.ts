/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard · A shared canvas for your team, with coding agents built in",
	description:
		"Yard is a shared workspace where engineers, designers and the rest of the team keep notes, images, files, links and repositories on one canvas, plan together in real time, and hand work to coding agents that run in their own containers.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

export const NAV_LINKS: NavLink[] = [
	{ label: "Product", href: "/#product" },
	{ label: "Workspace", href: "/#canvas" },
	{ label: "Teams", href: "/#teams" },
	{ label: "FAQ", href: "/#faq" },
	{ label: "Docs", href: "/docs" },
];

export const HERO = {
	headline: "A shared canvas for everyone working on the product",
	lead: "Paste a screenshot, drop in a PDF, write up a decision, link the doc you keep pointing people to, add the repository. Engineers, designers and whoever decides what gets built work on the same board at the same time. When a piece of it is ready to build, a coding agent can pick it up from there, with the same context everyone else is looking at.",
};

export const CANVAS = {
	eyebrow: "THE WORKSPACE",
	heading: "Put everything about the work in one place",
	items: [
		{
			eyebrow: "NOTES",
			title: "Notes and specs",
			body: "Write in blocks with headings, lists and checklists. Several people can edit the same note at once.",
		},
		{
			eyebrow: "FILES",
			title: "Images and files",
			body: "Paste a screenshot or drag in a PDF, a mockup or a spreadsheet. It sits on the canvas next to everything it relates to.",
		},
		{
			eyebrow: "LINKS",
			title: "Links with previews",
			body: "Paste a URL and it shows the page's title, description and image, so people can tell what it is without opening it.",
		},
		{
			eyebrow: "CODE",
			title: "Repositories",
			body: "Bring in a GitHub repository, browse it, and pin the files or lines a conversation is about.",
		},
		{
			eyebrow: "AGENTS",
			title: "Work handed to agents",
			body: "Select the blocks that describe a task and start a project. A coding agent gets that context, works in its own container and leaves pull requests to review.",
		},
	],
};

export const TEAMS = {
	heading: "Who works on it",
	groups: [
		{
			title: "Engineering",
			body: "Keep the repository next to the discussion about it, pin the lines in question, and hand well-described tasks to an agent. You review and push the result as you.",
		},
		{
			title: "Design and content",
			body: "Drop in mockups, references and copy drafts where engineers will actually see them, and comment on the work as it takes shape.",
		},
		{
			title: "Leads and management",
			body: "See what is being planned and what is in progress without asking for a status update. The canvas and its history show how a decision was reached.",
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
		a: "A shared workspace for a product team. Each workspace is a canvas where people put notes, images, files, links and repositories, and edit them together in real time. Coding agents are part of it: select what describes a task and an agent works on it in its own container, ending with pull requests for someone to review.",
	},
	{
		q: "Do I need to be an engineer to use it?",
		a: "No. Most of what happens on a canvas is notes, images, files and links. Repositories and agents are there for the people who need them, and everyone else can work on the same board without touching them.",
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
	{ label: "Docs", href: "/docs" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];
