/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard: a yard for every agent you pay for",
	description:
		"Claude Code, Codex and Cursor do the work in your projects, with your code, docs and tools as context, on computers you own. Mods add the tools your team uses. You review and approve.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

/** The header's links (Sign in and Get started are the bar's own). */
export const NAV_LINKS: NavLink[] = [
	{ label: "Tour", href: "/#tour" },
	{ label: "Docs", href: "/docs" },
	{ label: "Pricing", href: "/pricing" },
];

/** The one call to action. Sign-up may be in early access: the sign-up page then says so. */
export const ACCESS_CTA = { label: "Get started", navLabel: "Get started", href: "/signup" };

export const HERO = {
	/** The headline; `mark` is the word set on the accent. */
	before: "A",
	mark: "yard",
	after: "for every agent you pay for.",
	headline: "A yard for every agent you pay for.",
	lead: "Claude Code, Codex and Cursor do the work in your projects, with your code, docs and tools as context, on computers you own. Mods add the tools your team uses. You review and approve.",
	secondary: { label: "Read the docs", href: "/docs" },
	note: "Free during the beta · Mac, Windows, Linux and any browser · bring your own subscriptions",
	/** The hero screenshot: a project with its chat, from `bun run capture -- --marketing` (light and dark). */
	shot: { name: "report", alt: "A Yard project: its chat on the left, and the agent's report with the changes to push on the right" },
};

/** The hero's "Right now" card: an example of a workspace's projects, each in a state Yard shows. */
export const LIVE = {
	label: "Right now",
	meta: "2 computers · 3 agents",
	rows: [
		{ title: "Bulk select for assets", detail: "Claude Code · working on the Mac mini", tone: "ok" as const, time: "12m" },
		{ title: "Invoice export", detail: "Asks you: which date format?", tone: "warn" as const, action: "Answer" },
		{ title: "PROJ-142 Rename buckets", detail: "From Jira · the spec waits for you", tone: "warn" as const, action: "Review spec" },
		{ title: "Fix flaky upload test", detail: "Codex · ready to review", tone: "ok" as const, action: "Review" },
	],
};

/** Under the hero: a quiet line to Yard for desktop's downloads (in the docs; no account needed to download). */
export const DESKTOP = {
	lead: "Run it on your own computer:",
	link: { label: "Yard for desktop", href: "/docs/install/desktop#download" },
	tail: "for Mac, Windows and Linux.",
};

/** The walkthrough video slot. Not rendered until there is a video (`url` empty). */
export const DEMO_VIDEO = {
	url: "",
	poster: "",
	/** A WebVTT file of captions for a `<video>` file. */
	captions: "",
	caption: "Yard from a sentence to a pull request, in one take",
};

/** How it works: three steps, one row each on one sheet, what it is on the left and how on the right. */
export const HOW: { heading: string; steps: { title: string; body: string }[] } = {
	heading: "How it works",
	steps: [
		{
			title: "Start a project",
			body: "Say what needs doing, or start from a Jira issue, a repository or an empty folder. Turn on a spec and the agent first writes down the goal and what done means.",
		},
		{
			title: "An agent does the work on your computer",
			body: "Claude Code, Codex or Cursor works in the project's own box on the computer you picked. Its questions come to you, on Home and in the project.",
		},
		{
			title: "You review and approve",
			body: "Its changes are a diff you read line by line; its drafts wait for your yes. You push the branch as yourself: the agent never pushes.",
		},
	],
};

/** The tour: one stop each, what it is on the left with its keys and commands, a screenshot of it on the right. */
export const TOUR: { heading: string; lead: string; stops: { place: string; title: string; body: string; keys: { k: string; what: string }[]; shot: { name: string; alt: string } }[] } = {
	heading: "Take the tour.",
	lead: "Three places you will live in. Each has a button for when you start and a shortcut or a command for later.",
	stops: [
		{
			place: "Context",
			title: "Drag anything in. It reads what you gave it.",
			body: "Docs, charts, files, repositories, Jira issues and other projects are in one place, Everything. Drag them onto a chat or a project and the agent gets them as context, and nothing you did not give it.",
			keys: [
				{ k: "drag", what: "onto a chat, a project or the context box" },
				{ k: "⌘K", what: "search everything, then attach" },
				{ k: "yard context add", what: "the same, from the project's terminal" },
			],
			shot: { name: "everything", alt: "Everything: the workspace's docs, files and repositories in one list" },
		},
		{
			place: "Mods",
			title: "The tools you use, inside Yard.",
			body: "Jira issues become projects and come along as context. Yard's own features are mods you turn on or off. For a tool with no mod yet, an agent reads its API docs and writes one as a draft for you to approve; or add one from a git repository, and publish your own.",
			keys: [
				{ k: "Mods", what: "turn a mod on for you, a project or the workspace" },
				{ k: "yard mod draft", what: "an agent's mod, waiting for your yes" },
				{ k: "yard mod add", what: "a mod from a git repository" },
			],
			shot: { name: "mods", alt: "Mods: the workspace's mods, Jira and Yard's own features, each with its switch" },
		},
		{
			place: "Agents and computers",
			title: "Several agents, on machines you own.",
			body: "Give each agent a spec, tags and the tasks it gets first; they call each other when a job is theirs. They run on your laptop through Yard Desktop (Mac, Windows, Linux) or on a server you add with one command. It dials out, so nothing needs opening.",
			keys: [
				{ k: "yard agent call", what: "hand a task to another agent" },
				{ k: "yard connect", what: "add this computer" },
			],
			shot: { name: "computers", alt: "Computers: the workspace's computers, online, with what runs on each" },
		},
	],
};

/** Every button is also a command: the same action in the app and in a project's terminal (agents use these too). */
export const COMMANDS = {
	heading: "Every button is also a command.",
	lead: "Agents use the same commands you do, from the project's terminal.",
	rows: [
		{ ui: "Drag Brand voice onto the chat", key: "drag", cmd: "yard context add", args: "docs/brand-voice.md" },
		{ ui: "Ask the reviewer agent", key: "—", cmd: "yard agent call", args: "reviewer --task review.md" },
		{ ui: "Write a mod for Linear", key: "—", cmd: "yard mod draft", args: "linear ./linear --summary \"Issues as projects\"" },
		{ ui: "Message another chat", key: "—", cmd: "yard chat message", args: "project:landing-page --file note.md" },
		{ ui: "Add this computer", key: "—", cmd: "yard connect", args: "" },
	],
};

/** Security and self-hosting: facts, one sentence and a doc link each. */
export const TRUST = {
	heading: "Your code, machines and accounts.",
	lead: "Each of these is how Yard works today, and the docs show how.",
	items: [
		{
			title: "Each project in its own box",
			body: "Agents work in a container on the computer you pick, never loose on your laptop and never on Yard's servers.",
			link: { label: "How agents run", href: "/docs/features/agents" },
		},
		{
			title: "You push, not the agent",
			body: "Branches and pull requests go out through your own GitHub account, after you have read the change.",
			link: { label: "Repositories and git", href: "/docs/features/repositories-and-git" },
		},
		{
			title: "Your subscriptions, your keys",
			body: "Yard runs the agents you already pay for, signed in as you. Sign-ins and keys are sealed for your computers.",
			link: { label: "Agents and accounts", href: "/docs/features/agents" },
		},
		{
			title: "Host all of it yourself",
			body: "The same yard executable that connects a computer also serves the API and the web app.",
			link: { label: "Your own Yard server", href: "/docs/install/desktop#server" },
		},
	],
};

/** A line on pricing before the questions. */
export const PRICING_TEASER = { heading: "Free during the beta.", body: "No plans, seats or limits while Yard is in beta. You bring your own agent subscriptions.", link: { label: "Pricing", href: "/pricing" } };

export const FAQ_HEADING = "Questions";

/** Every question has its answer. The first is open when the page loads. */
export const FAQ = [
	{
		q: "How is this different from Cursor, Claude Code or Devin?",
		a: "Yard is a shared workspace, not an editor. The team gathers context, plans and reviews in one place, mods bring in the tools you use, and the agents you already pay for do each piece of work in its own box on your computer.",
	},
	{
		q: "Where does my code run and where is it stored?",
		a: "On a computer: a machine you register (a server, a cloud VM, or a desktop with a GPU) or one of ours. Every workspace is its own POSIX user and every project its own container. Files are also backed up to a bucket you choose on Cloudflare R2, Amazon S3 or Google Cloud Storage.",
	},
	{
		q: "Can I run it on my own hardware?",
		a: "Yes. Connect any machine with Docker to the hosted Yard as a computer: it dials out, so it needs no open port. Or run all of Yard yourself: the same yard executable also serves the API and the web app.",
	},
	{
		q: "Which agents and models can I use?",
		a: "Claude Code, Codex and Cursor, each signed in with the person's own account, with the models that account allows.",
	},
	{
		q: "What happens when the agent is missing context?",
		a: "It asks. The question comes to you on Home and in the project, and the agent waits until someone answers.",
	},
	{
		q: "Do I need to be an engineer to use it?",
		a: "No. Anyone can write a doc, plan a change and review a prototype; an engineer reviews and pushes the code.",
	},

	{
		q: "How does Yard work with GitHub?",
		a: "Install the Yard GitHub App on your organization and connect your own GitHub account. Agents never push: you push branches, open and merge pull requests from Yard, and they are made as you.",
	},
	{
		q: "How do I get access?",
		a: "Join early access with your email. We let new accounts in a few at a time and email you when you're in. Teammates invited to an existing organization get in straight away.",
	},
	{
		q: "What does beta mean?",
		a: "Everything on this page works today, but Yard changes quickly: expect rough edges and new features every week. It is provided as is, without warranty. Feedback from inside the app goes straight to the people building it.",
	},
];

export const CLOSING = {
	heading: "What should we build?",
	lead: "Get started sets up your workspace, your tools, a computer and an AI account, and ends on your first project.",
};

/** The footer's links on the public pages. */
export const FOOTER_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Pricing", href: "/pricing" },
	{ label: "Download", href: "/docs/install/desktop#download" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];

/** The docs' footer: the way back to the website in place of Docs. */
export const DOCS_FOOTER_LINKS: NavLink[] = [{ label: "Website", href: "/" }, ...FOOTER_LINKS.filter((link) => link.href !== "/docs")];

/** The pricing page (`/pricing`): Yard is free during the beta. Sizes come from sizing.ts. */
export const PRICING = {
	title: "Pricing: Yard is free during the beta",
	description: "Yard is free during the beta: no plans, seats or limits. It is beta software, provided as is.",
	lead: "Yard is beta software and free while it is: there are no plans, seats or limits.",
	features: [
		{ title: "Projects and agents", body: "Specs, plans and agents that write the code, on your own connected agent accounts." },
		{ title: "Resources", body: "Docs, uploads, repositories and sheets that any project can take along." },
		{ title: "Flows", body: "Multi-step API checks with environments, assertions and captures, run on your computer." },
		{ title: "Cron monitors", body: "A ping URL per job; late, failed and slow runs alert you." },
		{ title: "Insights", body: "Ask your database a question in words and get a chart. Queries run read-only on your computer." },
		{ title: "Status pages and incidents", body: "Public pages, subscriber emails and postmortems drafted from the evidence by your own agent." },
	],
	server: {
		heading: "What your server needs",
		body: "Every agent working at the same time needs about 1 CPU and 2 GB of memory, on top of what Yard itself uses. A laptop, a home server or any Linux server with Docker works.",
	},
	selfHost: {
		heading: "Run it yourself",
		body: "One yard executable connects your computer and also serves the API and the web app. Run the whole of Yard on your own machine, or keep using the hosted Yard and only bring your computer.",
	},
	faq: [
		{ q: "Is Yard really free?", a: "Yes, during the beta. There are no plans or seats: everyone with an editing role can edit." },
		{ q: "Is there a warranty?", a: "No. Yard is beta software, provided as is, without warranty, and without liability as far as the law allows. Review what agents do and keep backups of what matters." },
	],
};
