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
		a: "Yes. Install the runner on any Linux machine with Docker. It dials out to Yard, so it needs no open port. Yard itself, the web app and the API, is hosted by us.",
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
		a: "No. Yard is closed source and hosted. The runner, which holds your files and runs the agents, can run on your own machines.",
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
		q: "What does early access mean?",
		a: "Everything on this page works today. Yard changes quickly while we let more teams in, so expect rough edges and new features every week; feedback from inside the app goes straight to the people building it.",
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

/** The pricing page (`/pricing`). Plans and prices come from the API (`GET /v1/plans`, Admin → Plans), sizes from sizing.ts: nothing here names a price. */
export const PRICING = {
	title: "Pricing: join and read for free, one license to edit everywhere",
	description: "Yard runs on your own servers. Anyone can join any organization and read everything for free, and you always edit what you own. A license lets you edit in every organization you are in, and an organization can pay for its people's licenses, or license everyone at once with Enterprise.",
	lead: "Join any organization and read everything for free; the organizations you own and the workspaces you create are always yours to edit. A license is per person, not per organization: with one you edit in every organization you are in.",
	/** Under the plan table. */
	tableNote: "A license is yours in every organization you are in, whoever pays for it. Enterprise licenses every member of one organization, people from outside it excepted.",
	/** What the plans promise, one line each under the table. */
	promises: [
		{ title: "One license, every organization", body: "Your license goes with you: buy it once and edit in every organization you are a member of. People without one read everything and get alerts, free." },
		{ title: "An organization can pay for you", body: "An organization's owner can pay for licenses for its people, from Settings → Billing. A license an organization pays for works in your other organizations too." },
		{ title: "Enterprise for the whole team", body: "From 10 seats, at a lower price per seat: every member of the organization can edit and use hosted domains, without anyone buying a license. It covers the organization's own members, not people from outside it." },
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
	hosting: {
		heading: "Hosting is separate",
		body: "The plans never include servers, and your own runners, agents and monitors are never counted. Yard's hosted runners are not offered yet; when they are, they will be billed separately, outside these plans.",
		coming: "Bring your own server: DigitalOcean and Hetzner setup coming. Connect a provider's API key and Yard creates a server of the right size for your plan and installs itself on it. You pay your provider directly.",
	},
	faq: [
		{ q: "What can I do without a license?", a: "Join any organization and read everything: workspaces, sheets, monitors and status pages, with alerts. You edit the organizations you own and the workspaces you create, for free, for as long as you use Yard." },
		{ q: "Who needs a license?", a: "Everyone who edits in an organization they don't own, and everyone who opens apps on hosted domains (.yrd.sh). Owners edit their own organization without one." },
		{ q: "What does Enterprise cost?", a: "A price per seat, from 10 seats, lower than a single license. It licenses every member of the organization; people from outside it still need their own." },
		{ q: "Can I switch between monthly and yearly?", a: "Yes, when you buy, monthly or yearly with two months free. A license you cancel lasts until the end of the period you paid for." },
		{ q: "Do monitors stop if a payment fails?", a: "No. Stripe retries a failed payment and you keep full access meanwhile. Even if a license ends, monitors keep running and alerting: an outage is never hidden because of billing." },
	],
};
