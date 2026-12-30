/**
 * The words and links of the public site: the nav, the Product mega menu, Resources, the phone menu, the footer and
 * the home page. Pricing has its own data (pricing.ts); the legal facts are in legal.ts.
 */
import type { IconName, NavLink } from "@yard/shared/ui";
import { LEGAL } from "./legal.ts";

export const SITE = {
	name: "Yard",
	url: "https://useyard.app",
	title: "Yard: every project, linked, with agents that run where you do",
	description: "Items, docs, chat, files, prototypes and runs in one place, linked to each other. Agents work across all of it, on your Mac, a remote box or in the browser.",
	/** 1200 × 630, shown when a link to the site is shared. */
	image: "https://useyard.app/og.png",
};

/** One entry of a site menu: the mega menu's rows, Resources, the phone sheet. */
export interface SiteMenuItem {
	label: string;
	href: string;
	icon: IconName;
	/** The second line in the mega menu. */
	note?: string;
	/** A small value at the end of the row (a version, a state). */
	meta?: string;
	/** Pane's object colour for the icon (`o-issue`, `o-doc`, …). */
	tone?: string;
}

export interface SiteMenuColumn {
	heading: string;
	items: SiteMenuItem[];
}

/** The Product mega menu: Apps, Platform, Made for. */
export const PRODUCT_MENU: SiteMenuColumn[] = [
	{
		heading: "Apps, all linked to each other",
		items: [
			{ label: "Items", href: "/docs/features/tickets", icon: "circle-dot", tone: "o-issue", note: "Work agents do and you steer, linked to everything" },
			{ label: "Docs", href: "/docs/features/notes", icon: "file-text", tone: "o-doc", note: "Specs and briefs that stay in step with the work" },
			{ label: "Chat", href: "/docs/features/chat", icon: "message-square", tone: "o-message", note: "Threads with people and agents in one place" },
			{ label: "Files", href: "/docs/features/files", icon: "file-image", tone: "o-file", note: "Storage with previews, versions and comments" },
			{ label: "Prototypes", href: "/docs/features/prototypes", icon: "frame", tone: "o-prototype", note: "Clickable builds people can comment on" },
			{ label: "Runs", href: "/docs/features/agents", icon: "activity", tone: "o-run", note: "Every agent run, step by step, with its output" },
			{ label: "Tests", href: "/docs/features/test-progress", icon: "flask-conical", tone: "o-test", note: "Results linked to the item they cover" },
		],
	},
	{
		heading: "Platform",
		items: [
			{ label: "Agents", href: "/docs/features/agents", icon: "bot", note: "Work in every app and show each step" },
			{ label: "Linked objects", href: "/docs/features/entities", icon: "link", note: "One chip for every thing, drag it anywhere" },
			{ label: "Run anywhere", href: "/docs/computers/what-a-computer-is", icon: "server", note: "Your Mac, a remote box or the web" },
			{ label: "CLI and API", href: "/docs/reference/cli", icon: "square-terminal", note: "yard run, webhooks and the public API" },
			{ label: "Storage", href: "/docs/features/storage", icon: "hard-drive", note: "Every project is a folder you own" },
		],
	},
	{
		heading: "Made for",
		items: [
			{ label: "Solo builders", href: "/pricing#solo", icon: "user", note: "Free, local, every app. Bring your own model keys." },
			{ label: "Teams", href: "/pricing#studio", icon: "users", note: "One shared org, a project per product, remote boxes" },
			{ label: "Client work", href: "/pricing#agency", icon: "briefcase", note: "Share a prototype, collect feedback as comments" },
			{ label: "Stories", href: "/docs/examples", icon: "book-open", note: "How people build with Yard" },
		],
	},
];

/** The Resources menu. `meta` of Changelog and Status is filled in by the header. */
export const RESOURCES_MENU: SiteMenuItem[] = [
	{ label: "Docs", href: "/docs", icon: "book-open" },
	{ label: "API", href: "/docs/api", icon: "code-xml" },
	{ label: "Changelog", href: "/#whats-new", icon: "newspaper" },
	{ label: "Status", href: "/status/yard", icon: "activity" },
	{ label: "Roadmap", href: "/docs/what-is-yard", icon: "map" },
	{ label: "Legal", href: "/legal/privacy", icon: "lock" },
];

/** The plain links of the bar, after Product and Resources. */
export const NAV_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Pricing", href: "/pricing" },
	{ label: "Changelog", href: "/#whats-new" },
	{ label: "Studio", href: "/docs/features/studio" },
];

export const DOWNLOAD = { label: "Download", href: "/download" };
export const SIGN_IN = { label: "Sign in", href: "/signin" };
export const SIGN_UP = { label: "Get started", href: "/signup" };

/** The footer's four columns. */
export const FOOTER_COLUMNS: { heading: string; links: NavLink[] }[] = [
	{ heading: "Apps", links: (PRODUCT_MENU[0]?.items ?? []).slice(0, 6).map(({ label, href }) => ({ label, href })) },
	{ heading: "Platform", links: (PRODUCT_MENU[1]?.items ?? []).map(({ label, href }) => ({ label, href })) },
	{
		heading: "Resources",
		links: [
			{ label: "Docs", href: "/docs" },
			{ label: "Changelog", href: "/#whats-new" },
			{ label: "Pricing", href: "/pricing" },
			{ label: "Download", href: "/download" },
			{ label: "Status", href: "/status/yard" },
		],
	},
	{
		heading: "Company",
		links: [
			{ label: "Contact", href: `mailto:${LEGAL.supportEmail}` },
			{ label: "Privacy", href: "/privacy" },
			{ label: "Terms", href: "/terms" },
			{ label: "Sign in", href: "/signin" },
		],
	},
];

/** The footer's links in one row: the docs pass theirs (Website in place of Docs). */
export const FOOTER_LINKS: NavLink[] = [
	{ label: "Docs", href: "/docs" },
	{ label: "Pricing", href: "/pricing" },
	{ label: "Download", href: "/download" },
	{ label: "Privacy", href: "/privacy" },
	{ label: "Terms", href: "/terms" },
	{ label: "Sign in", href: "/signin" },
];
export const DOCS_FOOTER_LINKS: NavLink[] = [{ label: "Website", href: "/" }, ...FOOTER_LINKS.filter((link) => link.href !== "/docs")];

/** The home page (`/`). */
export const HOME = {
	hero: {
		before: "Every project, linked.",
		soft: "Agents that run where you do.",
		lead: "Items, docs, chat, files, prototypes and runs live in one place and link to each other. Agents work across all of it, on your Mac, on a remote box or in the browser.",
		note: [
			{ icon: "circle-check" as IconName, text: "Free for solo work" },
			{ icon: "laptop" as IconName, text: "macOS, Windows and Linux" },
			{ icon: "lock" as IconName, text: "Your files stay on your machine" },
		],
		shot: { name: "everything", alt: "A Yard workspace: its projects, chat and agents side by side" },
	},
	logos: {
		label: "Works with the tools you already use",
		names: ["Claude Code", "Codex", "Cursor", "GitHub", "Docker", "Linear"],
	},
	linked: {
		index: "01 · Linked objects",
		title: "Everything is a thing",
		soft: "you can link, drag and talk about.",
		body: "An item, a doc paragraph, a test, a chat message and a prototype screen are all objects with a chip. Mention one, drop it on another, and both sides know.",
		features: [
			{
				kicker: { icon: "link" as IconName, text: "Links both ways" },
				title: "Drop a file on a prototype. The item sees it too.",
				body: "Chips work the same in every app. Drag one onto a card, a row or a comment to attach it. Hover one to preview it without leaving what you are doing.",
				points: [
					{ b: "Type # anywhere", text: "to link an item, doc, run or person" },
					{ b: "Backlinks", text: "on every object show where it is used" },
					{ b: "Broken links", text: "stay visible when a target is deleted" },
				],
				more: { label: "How linking works", href: "/docs/features/entities" },
				shot: { name: "spec", alt: "A spec in Yard with linked items" },
			},
			{
				kicker: { icon: "bot" as IconName, text: "Agents in every app" },
				title: "Ask the agent from wherever you are.",
				body: "Claude Code, Codex and Cursor work in your projects with your code, docs and tools as context. Every run is a card with its steps, its output and what it changed.",
				points: [
					{ b: "Your own subscriptions", text: "no model markup, no extra keys" },
					{ b: "Every step shown", text: "with the files it edited and the commands it ran" },
					{ b: "You approve", text: "before anything is pushed or merged" },
				],
				more: { label: "How agents work", href: "/docs/features/agents" },
				shot: { name: "report", alt: "An agent's report with the changes it made" },
			},
		],
	},
	local: {
		index: "02 · Local and remote",
		title: "Start on your laptop.",
		soft: "Finish on a box with 32 cores.",
		body: "The same projects run on your own computer, on your remote machines or in the browser. Yard always shows where a run is happening.",
		tiles: [
			{
				kicker: { icon: "server" as IconName, text: "Run location" },
				title: "Pick a machine per run, or for a whole project",
				body: "Runs, tests and builds go where you point them. Your editor and files stay local.",
				shot: { name: "computers", alt: "The computers connected to a Yard workspace" },
			},
			{
				kicker: { icon: "frame" as IconName, text: "Prototypes" },
				title: "Share a clickable build, get feedback as comments",
				body: "Agents build prototypes from items and docs. People click through and comment, and every comment links back.",
				shot: { name: "board", alt: "A Yard board with a prototype and its comments" },
			},
		],
		minis: [
			{ icon: "command" as IconName, title: "Keyboard first", body: "⌘K opens any object, command or run. Every menu works with arrows." },
			{ icon: "hard-drive" as IconName, title: "Folders you own", body: "Every project is a folder on your disk. Nothing waits on a server." },
			{ icon: "message-square" as IconName, title: "Comments on anything", body: "Threads on items, doc lines, files, test runs and prototypes." },
			{ icon: "square-terminal" as IconName, title: "CLI and API", body: "yard run from any shell, webhooks and an API for the rest." },
		],
	},
	whatsNew: {
		index: "03 · What's new",
		title: "Shipped in the open,",
		soft: "release by release.",
		subscribe: { label: "Subscribe", href: "/status/yard" },
	},
	cta: {
		title: "Bring your items, docs and agents into one yard.",
		body: "Free for solo work. Studio adds remote boxes and a shared org for €14 per person.",
	},
};
