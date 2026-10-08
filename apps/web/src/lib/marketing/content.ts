/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard · Plan on a shared canvas, coding agents build it in isolated containers",
	description:
		"Collect a task's context with your team on a shared canvas and turn it into a spec. Claude Code, Codex or Cursor implements it in its own container, and you review the diff and push the pull request as yourself.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

/** Each link scrolls to a section of the home page with that id. */
export const NAV_LINKS: NavLink[] = [
	{ label: "Demo", href: "/#demo" },
	{ label: "How it works", href: "/#how" },
	{ label: "Security", href: "/#security" },
	{ label: "FAQ", href: "/#faq" },
	{ label: "Docs", href: "/docs" },
];

/** The call to action everywhere on the page. Yard is in early access: an admin lets each new account in. */
export const ACCESS_CTA = { label: "Request early access →", navLabel: "Early access", href: "/signup" };

export const HERO = {
	headline: "Plan it together. Agents build it in isolated containers.",
	lead: "Collect a task's context with your team on one canvas. Yard turns it into a spec, a coding agent implements it in its own container, and you review the diff and push the pull request as yourself.",
	secondary: { label: "Watch the demo", href: "#demo" },
	note: "Early access: we let teams in a few at a time.",
};

/**
 * The walkthrough video, the centre of the page. Empty `url`: the product scene stands in, with `placeholder` over
 * it. A file (`.mp4`, `.webm`) plays in a `<video>`; a YouTube, Vimeo or Loom link is embedded.
 */
export const DEMO_VIDEO = {
	url: "",
	poster: "",
	/** A WebVTT file of captions for a `<video>` file. */
	captions: "",
	caption: "Yard from canvas to pull request, in one take",
	placeholder: "Demo video coming soon",
	/** Under the frame while there is no video: what the scene behind the placeholder shows. */
	sceneLabel: "A Yard workspace: a shared canvas with notes, an image, a file, a link, a repository and a project, with teammates' cursors",
};

/** What the video walks through, in its order: the four steps under the frame. */
export const HOW = {
	heading: "From scattered context to a pull request",
	lead: "The video follows one task through Yard, in four steps.",
	steps: [
		{
			title: "Collect the context together",
			body: "Notes, screenshots, files, links and GitHub repositories with the exact lines pinned, on one canvas the whole team edits in real time.",
		},
		{
			title: "Select it and press Create spec",
			body: "An agent reads the selected blocks and drafts spec.md: goal, plan and acceptance criteria. When something is missing, it asks instead of guessing.",
		},
		{
			title: "Refine it, then press Work →",
			body: "Edit the spec together. The agent implements it across git worktrees in its own container, runs your app and takes screenshots of what it built.",
		},
		{
			title: "Review and push as yourself",
			body: "Read the diff and ask for changes in the chat. Then you push the branch and open the pull request with your own GitHub account. The agent never pushes.",
		},
	],
};

/** Why: what a coding agent gets today, next to what it gets in Yard. */
export const PROBLEM = {
	heading: "Coding agents get a prompt. Your team has the context.",
	today: {
		label: "Today",
		lines: [
			"The context lives in tickets, docs, screenshots, design links and last week's chat thread.",
			"The agent gets the paragraph you typed into a terminal.",
			"It runs on your laptop, with your shell and your credentials.",
		],
	},
	yard: {
		label: "With Yard",
		lines: [
			"The context sits on one canvas, with the exact lines of code pinned.",
			"The agent gets a spec your team agreed on, and asks when something is missing.",
			"It runs in its own container on a runner, and never pushes.",
		],
	},
};

export const TRUST = {
	heading: "Built so you can let agents near your code",
	lead: "Each of these is how Yard works today, and the docs show how.",
	items: [
		{
			title: "Agents run only in containers",
			body: "Every agent runs inside a container on a runner: never on your laptop, never on Yard's API.",
			link: { label: "How agents run", href: "/docs/features/agents" },
		},
		{
			title: "Agents never push",
			body: "People push branches and open, review and merge pull requests, as themselves, with their own GitHub account connected through the Yard GitHub App.",
			link: { label: "Repositories and git", href: "/docs/features/repositories-and-git" },
		},
		{
			title: "Your own agent accounts",
			body: "Each person signs in with their own Claude Code, Codex or Cursor account. Sign-ins are sealed at rest and passed to the runner per call.",
			link: { label: "Agents", href: "/docs/features/agents" },
		},
		{
			title: "Our runners or your own",
			body: "Run workspaces on our machines, or install the runner on your own server, cloud VM or GPU desktop. It dials out to Yard, so it needs no inbound port.",
			link: { label: "Install a runner", href: "/docs/install/runner" },
		},
		{
			title: "Everything is git",
			body: "Canvas, specs and uploads are files with history, backed up to your own Cloudflare R2, Amazon S3 or Google Cloud Storage bucket. Revert anything.",
			link: { label: "History and storage", href: "/docs/features/history" },
		},
		{
			title: "Isolated per workspace and task",
			body: "One POSIX user per workspace, one container per project. A container runs as that workspace's user with every capability dropped.",
			link: null,
		},
	],
};

export const FAQ_HEADING = "Questions";

export const FAQ = [
	{
		q: "How is this different from Cursor, Claude Code or Devin?",
		a: "Claude Code, Codex and Cursor are the agents, and Yard runs them with your own account. What Yard adds is everything around the agent: a canvas where the team collects the context, a spec everyone can edit before any code is written, and an isolated container per task with its own worktrees, running app and screenshots. Devin is an agent with its own environment; with Yard you keep the agent you already use and choose where it runs.",
	},
	{
		q: "Where does my code run and where is it stored?",
		a: "On a runner: a machine you register (a server, a cloud VM, or a desktop with a GPU) or one of ours. Every workspace is its own POSIX user and every project its own container. Files are also backed up to a bucket you choose on Cloudflare R2, Amazon S3 or Google Cloud Storage.",
	},
	{
		q: "Can I run it on my own hardware?",
		a: "The runner, yes. Install it on a Linux server, a cloud VM, or a Mac or Windows machine with Docker, and your workspaces, repositories and agents run there. Yard itself, the web app and the API, is hosted by us.",
	},
	{
		q: "Is Yard open source?",
		a: "No. Yard is closed source and hosted. The runner, which holds your files and runs the agents, can run on your own machines.",
	},
	{
		q: "How does Yard work with GitHub?",
		a: "Install the Yard GitHub App on your organization and connect your own GitHub account. Agents never push: you push branches, open and merge pull requests from Yard, and they are made as you.",
	},
	{
		q: "Which agents and models can I use?",
		a: "Claude Code (Fable, Opus, Sonnet, Haiku), Codex (GPT-5 Codex, GPT-5) and Cursor (Auto), each with your own account. Admins set a default per organization or workspace, and anyone can pick another model for a message.",
	},
	{
		q: "What happens when the agent is missing context?",
		a: "It asks. Questions show up in the project's chat as a short form, the project is marked as needing input, and the person who started the work is notified.",
	},
	{
		q: "Do I need to be an engineer to use it?",
		a: "No. Most of a canvas is notes, images, files and links, and designers, product people and leads work on the same board as engineers, in real time. Repositories and agents are there for the people who need them.",
	},
	{
		q: "How do I get access?",
		a: "Request early access with your email. We let new accounts in a few at a time and email you when you're in. Teammates invited to an existing organization get in straight away.",
	},
	{
		q: "What does early access mean?",
		a: "Everything on this page works today. Yard changes quickly while we let more teams in, so expect rough edges and new features every week; feedback from inside the app goes straight to the people building it.",
	},
];

export const CLOSING = {
	heading: "Hand your next task to an agent, with the context it needs.",
	lead: "Yard is in early access. Request it now and we'll email you when you're in.",
};

export const FOOTER_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];
