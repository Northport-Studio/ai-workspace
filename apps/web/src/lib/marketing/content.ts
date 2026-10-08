/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard: a shared workspace where your team plans a change and a coding agent builds it",
	description:
		"A shared workspace where your team plans a change and a coding agent builds it in its own container. Collect the context on a board, agree on a spec, and review and push the branch as yourself.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

/** The header's links. No Pricing link until there is pricing. */
export const NAV_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Security", href: "/#security" },
];

/** The one call to action. Yard is in early access: an admin lets each new account in. */
export const ACCESS_CTA = { label: "Join early access", navLabel: "Join early access", href: "/signup" };

export const HERO = {
	headline: "A shared workspace where your team plans a change and a coding agent builds it in its own container.",
	lead: "Put the notes, screenshots and code that describe a change on one board, agree on a spec, and review the agent's branch before you push it as yourself.",
	secondary: { label: "Read the docs", href: "/docs" },
	note: "Early access: we let teams in a few at a time.",
	/** The hero screenshot, from `bun run capture -- --marketing` (light and dark). */
	shot: { name: "board", alt: "The Yard board: notes, a screenshot, a repository and a code excerpt on a shared board, with the selection bar offering Write spec, and the workspace agent's chat floating at the bottom right." },
};

/** The walkthrough video slot. Not rendered until there is a video (`url` empty). */
export const DEMO_VIDEO = {
	url: "",
	poster: "",
	/** A WebVTT file of captions for a `<video>` file. */
	captions: "",
	caption: "Yard from board to pull request, in one take",
};

/** How it works: four short sections, each beside a real screenshot of that step. */
export const HOW = {
	heading: "How it works",
	steps: [
		{
			title: "Collect the context on the board",
			body: "Notes, screenshots, files, links and repositories with the exact lines that matter, on one board your team edits together in real time.",
			shot: { name: "board", alt: "Blocks on the board, two of them selected, and the selection bar saying 2 blocks selected." },
		},
		{
			title: "Write the spec",
			body: "Select the blocks and choose Write spec. The agent drafts spec.md with a goal, a plan and acceptance criteria, and asks when something is missing. Edit it together until it says what you want.",
			shot: { name: "spec", alt: "A project's Spec tab: spec.md in the block editor, with the project header and its Start work button." },
		},
		{
			title: "The agent works in its own container",
			body: "Start work and the agent implements the spec on its own branch, in a container on your runner. The Progress tab shows its plan, the criteria it has met and the checks it ran.",
			shot: { name: "progress", alt: "A project's Progress tab: the plan's phases and steps beside the acceptance criteria and the last check." },
		},
		{
			title: "You review and push",
			body: "Read the diff, ask for changes in the chat, then push the branch and open the pull request with your own GitHub account. The agent never pushes.",
			shot: { name: "git", alt: "A project's Git tab: the worktree's changed files and diff, with Push branch." },
		},
	],
};

export const TRUST = {
	heading: "Security",
	lead: "Each of these is how Yard works today, and the docs show how.",
	items: [
		{
			title: "Where your code runs",
			body: "Every agent runs inside a container on a runner: never on your laptop, never on Yard's API.",
			link: { label: "How agents run", href: "/docs/features/agents" },
		},
		{
			title: "Who pushes",
			body: "People push branches and open, review and merge pull requests, as themselves, with their own GitHub account connected through the Yard GitHub App.",
			link: { label: "Repositories and git", href: "/docs/features/repositories-and-git" },
		},
		{
			title: "Whose agent accounts",
			body: "Each person signs in with their own Claude Code, Codex or Cursor account. Sign-ins are sealed at rest and passed to the runner per call.",
			link: { label: "Agents", href: "/docs/features/agents" },
		},
		{
			title: "Your own runner",
			body: "Run workspaces on our machines, or install the runner on your own server, cloud VM or GPU desktop. It dials out to Yard, so it needs no inbound port.",
			link: { label: "Install a runner", href: "/docs/install/runner" },
		},
		{
			title: "Everything is git",
			body: "Boards, specs and uploads are files with history, backed up to your own Cloudflare R2, Amazon S3 or Google Cloud Storage bucket. Revert anything.",
			link: { label: "History and storage", href: "/docs/features/history" },
		},
	],
};

export const FAQ_HEADING = "Questions";

export const FAQ = [
	{
		q: "How is this different from Cursor, Claude Code or Devin?",
		a: "Claude Code, Codex and Cursor are the agents, and Yard runs them with your own account. What Yard adds is everything around the agent: a board where the team collects the context, a spec everyone can edit before any code is written, and an isolated container per task with its own worktrees, running app and screenshots. Devin is an agent with its own environment; with Yard you keep the agent you already use and choose where it runs.",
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
		a: "No. Most of a board is notes, images, files and links, and designers, product people and leads work on the same board as engineers, in real time. Repositories and agents are there for the people who need them.",
	},
	{
		q: "How do I get access?",
		a: "Join early access with your email. We let new accounts in a few at a time and email you when you're in. Teammates invited to an existing organization get in straight away.",
	},
	{
		q: "What does early access mean?",
		a: "Everything on this page works today. Yard changes quickly while we let more teams in, so expect rough edges and new features every week; feedback from inside the app goes straight to the people building it.",
	},
];

export const CLOSING = {
	heading: "Hand your next task to an agent, with the context it needs.",
	lead: "Yard is in early access. Join now and we'll email you when you're in.",
};

export const FOOTER_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];
