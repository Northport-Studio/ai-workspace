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

/** The header's links. */
export const NAV_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Security", href: "/#security" },
	{ label: "Pricing", href: "/pricing" },
];

/** The one call to action. Yard is in early access: an admin lets each new account in. */
export const ACCESS_CTA = { label: "Join early access", navLabel: "Join early access", href: "/signup" };

export const HERO = {
	headline: "A shared workspace where your team plans a change and a coding agent builds it in its own container.",
	lead: "Put the notes, screenshots and code that describe a change in one workspace, agree on a spec, and review the agent's branch before you push it as yourself. Keep an eye on what you ship with monitors, status pages, prototypes and hosted apps.",
	secondary: { label: "Read the docs", href: "/docs" },
	note: "Early access: we let teams in a few at a time.",
	/** The hero screenshot, from `bun run capture -- --marketing` (light and dark). */
	shot: { name: "board", alt: "A Yard workspace open on Home: a side nav with Files, Monitors, Insights, Apps and Feedback above the lists of docs, prototypes, work and repositories, a box asking what you want to work on with Ask, Work, Prototype and Investigate, and the workspace agent's chat in a column on the right." },
};

/** The walkthrough video slot. Not rendered until there is a video (`url` empty). */
export const DEMO_VIDEO = {
	url: "",
	poster: "",
	/** A WebVTT file of captions for a `<video>` file. */
	captions: "",
	caption: "Yard from board to pull request, in one take",
};

/** A step's screenshot, from `bun run capture -- --marketing` (light and dark), as `Shot` draws it. */
export interface HowShot {
	name: string;
	alt: string;
}

/** How it works: four steps, one row each on one sheet; a step with a `shot` shows that picture of the product under it. */
export const HOW: { heading: string; steps: { title: string; body: string; shot?: HowShot }[] } = {
	heading: "How it works",
	steps: [
		{
			title: "Collect the context",
			body: "Notes, screenshots, files, links and repositories with the exact lines that matter, in docs your team edits together in real time, with the agent's chats beside them. Or say what you want on Home and choose Ask, Work, Prototype or Investigate.",
		},
		{
			title: "Write the spec",
			body: "Start work with Create a spec first on, or ask for a spec from a doc. The agent drafts spec.md with a goal, a plan and acceptance criteria, and asks when something is missing. Edit it together until it says what you want.",
			shot: { name: "spec", alt: "A project's spec to review: its goal, the context it used and its acceptance criteria in an editor, Start work at the bottom, and the project agent's chat beside it." },
		},
		{
			title: "The agent works in its own container",
			body: "Start work and the agent implements the spec on its own branch, in a container on your runner. You follow its plan and the criteria it meets, and when it is done its report says what changed and what it checked. The project's web app, API or database can run as a hosted app you open from Yard.",
			shot: { name: "report", alt: "A finished project's page: the steps Spec, Work, Review and Merged, the agent's report with its summary, what changed, the checks and notes for the reviewer, and the project agent's chat beside it." },
		},
		{
			title: "You review and push",
			body: "Read the diff, ask for changes in the chat, then push the branch and open the pull request with your own GitHub account. The agent never pushes. Afterwards, flows, cron monitors, status pages and incidents watch what you shipped, and prototypes let you mock the next change on your product's own pages before you spec it.",
			shot: { name: "git", alt: "A project's Git tab: the worktree's branch with Push and Fetch, its commits in a list, and the diff of every change since the base branch." },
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
		a: "Claude Code (Fable, Opus, Sonnet, Haiku), Codex (the models its CLI offers your account) and Cursor (Auto), each with your own account. Organization admins set a default per organization or workspace, and anyone can pick another model for a message.",
	},
	{
		q: "What happens when the agent is missing context?",
		a: "It asks. Questions show up in the project's chat as a short form, the project is marked as needing input, and the person who started the work is notified.",
	},
	{
		q: "Do I need to be an engineer to use it?",
		a: "No. Most of a workspace is notes, images, files and links, and designers, product people and leads work in the same workspace as engineers, in real time. Repositories and agents are there for the people who need them.",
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
	{ label: "Pricing", href: "/pricing" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];

/** The pricing page (`/pricing`). Plans and prices come from packages/shared/src/plans.ts, sizes from sizing.ts. */
export const PRICING = {
	title: "Pricing: Yard is free for one person, with every feature",
	description: "Yard runs on your own servers, so working alone is free with every feature. A team pays one flat price for the whole organization, never per seat, and people who only read are free on every team plan.",
	lead: "Yard runs on your own servers, so working alone is free, with every feature, for as long as you use it. When you work as a team you pay one flat price for the whole organization, never per seat.",
	/** What the plans promise, one line each under the table. */
	promises: [
		{ title: "One price for the whole team, not per seat", body: "A flat price per organization. Moving between plans applies at once, charged or credited for the rest of the period." },
		{ title: "Read-only members are free on every team plan", body: "Viewers see workspaces, canvases, monitors and status pages and get alerts, as many as you like, from Team 2 up. Only people who can edit count. Solo is for one person and has no viewers." },
	],
	features: [
		{ title: "Projects and agents", body: "Specs, plans and agents that write the code, on your own connected agent accounts." },
		{ title: "Board", body: "Notes, files, repositories and monitors on one shared canvas." },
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
		body: "The plans never include servers. Bring your own, or run on Yard's hosted runners, a separate service billed on its own.",
		coming: "Bring your own server: DigitalOcean and Hetzner setup coming. Connect a provider's API key and Yard creates a server of the right size for your plan and installs itself on it. You pay your provider directly.",
	},
	faq: [
		{ q: "Why is Solo free?", a: "Your agents and monitors run on your hardware, and you bring your own agent accounts. We don't pay for your usage, so we don't charge for it. We charge for working together." },
		{ q: "What happens if my team grows past its plan?", a: "Inviting another person who can edit asks for the next plan; on a team plan viewers can always join. Nobody is removed and nothing is deleted: an organization with more editors than its plan includes stays readable for everyone, and its owner keeps full access until a plan fits." },
		{ q: "Can I switch between monthly and yearly?", a: "Yes, any time, in Settings → Billing. A change applies at once and Stripe charges or credits the difference. Yearly is ten months' price for twelve." },
		{ q: "Do monitors stop if a payment fails?", a: "No. Stripe retries a failed payment and you keep full access meanwhile. Even if a subscription ends, monitors keep running and alerting: an outage is never hidden because of billing." },
	],
};
