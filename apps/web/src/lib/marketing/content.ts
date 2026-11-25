/** Copy for the public pages. Plain data so the pages stay markup. */
import type { NavLink } from "@yard/shared/ui";

/** Where the public site lives: used for canonical links, social cards and the sitemap, never for API calls. */
export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard: a shared workspace where your team plans a change and a coding agent builds it",
	description:
		"A shared workspace where your team plans a change and a coding agent builds it in its own container. Gather what it needs, agree on a plan, and review and push the branch as yourself.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

/** The header's links. Pricing is in the footer. */
export const NAV_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Security", href: "/#security" },
];

/** The one call to action. Yard is in early access: an admin lets each new account in. */
export const ACCESS_CTA = { label: "Join early access", navLabel: "Join early access", href: "/signup" };

export const HERO = {
	headline: "Plan a change together. A coding agent builds it in its own container.",
	lead: "Give Claude Code, Codex or Cursor the docs, files and code it needs, agree on what done means, then review the branch and push it as yourself.",
	secondary: { label: "Read the docs", href: "/docs" },
	note: "We let teams in a few at a time.",
	/** The hero screenshot of Home, from `bun run capture -- --marketing` (light and dark). */
	shot: { name: "board", alt: "A Yard workspace on Home: one composer, and the projects and goals that need you" },
};

/** The walkthrough video slot. Not rendered until there is a video (`url` empty). */
export const DEMO_VIDEO = {
	url: "",
	poster: "",
	/** A WebVTT file of captions for a `<video>` file. */
	captions: "",
	caption: "Yard from a sentence to a pull request, in one take",
};

/** How it works: four steps, one row each on one sheet, what it is on the left and how on the right. */
export const HOW: { heading: string; steps: { title: string; body: string }[] } = {
	heading: "How it works",
	steps: [
		{
			title: "Collect the context",
			body: "Say what needs doing on Home and drag in what you are reading: docs, screenshots, files, a repository at the lines that matter, other projects. The agent gets its own copy.",
		},
		{
			title: "Agree on the plan",
			body: "Turn on a spec, or ask for one from a doc. The agent drafts the goal and what done means, and asks you when something is missing.",
		},
		{
			title: "It builds in its own container",
			body: "Claude Code, Codex or Cursor works on its own branch, in a container on your runner. Its questions come to you; its changes are a diff you review line by line.",
		},
		{
			title: "You review, push and keep watch",
			body: "Push the branch as yourself; the agent never pushes. Monitors then watch what you shipped, and Investigate asks an agent why one fails.",
		},
	],
};

/** Security: six facts, one sentence and a doc link each. */
export const TRUST = {
	heading: "Security",
	lead: "Each of these is how Yard works today, and the docs show how.",
	items: [
		{
			title: "Your code stays on your runner",
			body: "Every agent runs in a container on a runner, never on your laptop or on Yard's API.",
			link: { label: "How agents run", href: "/docs/features/agents" },
		},
		{
			title: "People push, as themselves",
			body: "Branches and pull requests go out through each person's own GitHub account.",
			link: { label: "Repositories and git", href: "/docs/features/repositories-and-git" },
		},
		{
			title: "Your own agent accounts",
			body: "Each person signs in with their own Claude Code, Codex or Cursor account, sealed at rest.",
			link: { label: "Agents and accounts", href: "/docs/features/agents" },
		},
		{
			title: "Your own machines, if you like",
			body: "The runner installs on a server, cloud VM or GPU desktop and dials out, so it needs no open port.",
			link: { label: "Install a runner", href: "/docs/install/runner" },
		},
		{
			title: "Everything is git",
			body: "Docs, sheets, plans and uploads are files with history, backed up to your own bucket.",
			link: { label: "History and storage", href: "/docs/features/history" },
		},
		{
			title: "You choose who is in",
			body: "People join by invitation, and each person's role decides what they can see and change.",
			link: { label: "Members and access", href: "/docs/features/sharing-and-roles" },
		},
	],
};

export const FAQ_HEADING = "Questions";

/** Every question has its answer. The first is open when the page loads. */
export const FAQ = [
	{
		q: "How is this different from Cursor, Claude Code or Devin?",
		a: "Yard is a shared workspace, not an editor. The team gathers context, plans and reviews in one place, and the agent you already use builds each change in its own container on your runner.",
	},
	{
		q: "Where does my code run and where is it stored?",
		a: "On a runner: a machine you register (a server, a cloud VM, or a desktop with a GPU) or one of ours. Every workspace is its own POSIX user and every project its own container. Files are also backed up to a bucket you choose on Cloudflare R2, Amazon S3 or Google Cloud Storage.",
	},
	{
		q: "Can I run it on my own hardware?",
		a: "Yes. Install the runner on any machine with Docker and connect it to the hosted Yard: it dials out, so it needs no open port. Or run all of Yard yourself: the same yard executable also serves the API and the web app.",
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
		q: "Is Yard open source?",
		a: "Yard is source-available: the code is public and free to use, change and self-host for personal use and small businesses. Larger companies need a commercial license.",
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
	heading: "Hand your next change to an agent, with the context it needs.",
	lead: "Tell us about your team and we will set up a workspace with you.",
};

/** The footer's links on the public pages. */
export const FOOTER_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Pricing", href: "/pricing" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];

/** The docs' footer: the way back to the website in place of Docs. */
export const DOCS_FOOTER_LINKS: NavLink[] = [{ label: "Website", href: "/" }, ...FOOTER_LINKS.filter((link) => link.href !== "/docs")];

/** Where the source and its license are. */
export const SOURCE = {
	repo: "https://github.com/Northport-Studio/ai-workspace",
	licensing: "https://github.com/Northport-Studio/ai-workspace/blob/main/LICENSING.md",
};

/** The pricing page (`/pricing`): Yard is free, source-available beta software. Sizes come from sizing.ts. */
export const PRICING = {
	title: "Pricing: Yard is free, source-available software",
	description: "Yard is free for personal use, freelancers and small companies, hosted or on your own machines. Larger companies contact us for a commercial license. It is beta software, provided as is.",
	lead: "Yard is source-available beta software. Use it for free on our hosted instance or run all of it yourself: there are no plans, seats or limits. Companies with 100 or more people, or 1 million USD revenue or more, need a commercial license.",
	/** Who uses it for free, and who writes to us. */
	promises: [
		{ title: "Free for you", body: "Personal projects, learning and research: use every feature, hosted or self-hosted, for free." },
		{ title: "Free for small businesses", body: "Freelancers, contractors and companies with fewer than 100 people and less than 1 million USD revenue a year use Yard for free, client work included." },
		{ title: "Larger companies", body: "Write to legal@useyard.app for a commercial license before your company uses Yard, hosted or on its own machines." },
	],
	features: [
		{ title: "Projects and agents", body: "Specs, plans and agents that write the code, on your own connected agent accounts." },
		{ title: "Resources", body: "Docs, uploads, repositories and sheets that any project can take along." },
		{ title: "Flows", body: "Multi-step API checks with environments, assertions and captures, run on your runner." },
		{ title: "Cron monitors", body: "A ping URL per job; late, failed and slow runs alert you." },
		{ title: "Insights", body: "Ask your database a question in words and get a chart. Queries run read-only on your runner." },
		{ title: "Status pages and incidents", body: "Public pages, subscriber emails and postmortems drafted from the evidence by your own agent." },
	],
	server: {
		heading: "What your server needs",
		body: "Every agent working at the same time needs about 1 CPU and 2 GB of memory, on top of the runner itself. A laptop, a home server or any Linux server with Docker works.",
	},
	selfHost: {
		heading: "Run it yourself",
		body: "One yard executable holds the runner, the API and the web app. Run the whole of Yard on your own machine, or keep using the hosted Yard and only bring your runner.",
	},
	faq: [
		{ q: "Is Yard really free?", a: "Yes, for personal use, for freelancers and for companies under 100 people and 1 million USD revenue a year. There are no plans or seats: everyone with an editing role can edit." },
		{ q: "Who needs a commercial license?", a: "A company with 100 or more people (employees and contractors), or 1 million USD or more revenue in the prior year, counted together with the companies it controls or is controlled by. Write to legal@useyard.app." },
		{ q: "Which license is it?", a: "Two standard licenses, your choice: PolyForm Noncommercial 1.0.0 and PolyForm Small Business 1.0.0. The source is public; LICENSING.md in the repository explains them in plain words." },
		{ q: "Is there a warranty?", a: "No. Yard is beta software, provided as is, without warranty, and without liability as far as the law allows. Review what agents do and keep backups of what matters." },
	],
};
